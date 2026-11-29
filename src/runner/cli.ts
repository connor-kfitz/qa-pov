import "dotenv/config";

import path from "node:path";

import { mkdir, readFile, rm } from "node:fs/promises";
import { parseArgs } from "node:util";
import { and, eq, inArray } from "drizzle-orm";
import { db, schema } from "@/db";
import { upsertApp } from "@/db/apps";
import { loadAppConfig } from "@/lib/app-config";
import { claudeSteps, defaultFeatureParent, defaultStepModels, findEnvironment, gateSteps, gatesLabel, modelChoices, parseGates, runSteps, secretEnvNames, stepLabel, testScopeLabel } from "@/lib/helpers";
import { snapshotDir } from "@/lib/run-files";
import { acquireRunLock, launchNextQueuedRun, releaseRunLock, requeueRun } from "@/lib/run-queue";
import { getSecrets } from "@/lib/secrets";
import { killChildren } from "@/runner/children";
import { plan } from "@/runner/plan";
import { EnvProblemError, prepare, restoreSnapshot } from "@/runner/prepare";
import { repair } from "@/runner/repair";
import { runTests } from "@/runner/run";
import { save } from "@/runner/save";
import { prepareSmoke } from "@/runner/smoke";
import { write } from "@/runner/write";
import type { RunContext } from "@/types/runner.types";
import type { Depth, GateStep, ModelChoice, Run, RunStatus, Scenario, StepModels, TestScope } from "@/types/shared.types";

const { values } = parseArgs({
  options: {
    run: { type: "string" },
    app: { type: "string" },
    scenario: { type: "string", default: "feature" },
    depth: { type: "string", default: "base" },
    tests: { type: "string", default: "both" },
    max: { type: "string" },
    feature: { type: "string" },
    env: { type: "string" },
    url: { type: "string" },
    criteria: { type: "string" },
    from: { type: "string" },
    "plan-model": { type: "string" },
    "write-model": { type: "string" },
    "repair-model": { type: "string" },
    "pause-before": { type: "string" }
  }
});

const cancelCheckMs = 2000;

async function main() {
  const from = values.from as RunStatus | undefined;
  if (from && !runSteps.some((step) => step === from)) throw new Error(`--from must be one of ${runSteps.join(", ")}`);

  const lock = await acquireRunLock();
  const runId = values.run ? await queueExisting(values.run, from, lock !== null) : await createRun();

  if (!lock) {
    console.log(`Another run is in progress. Run ${runId} is queued and starts when it finishes.`);
    return;
  }

  let finishing: Promise<void> | null = null;
  const finish = () =>
    (finishing ??= (async () => {
      await rm(snapshotDir(runId), { recursive: true, force: true });
      await releaseRunLock(lock);
      const next = await launchNextQueuedRun();
      if (next) console.log(`Launched queued run ${next}`);
    })());

  try {
    const claimed = await claimRun(runId);
    if (claimed) await execute(claimed.run, claimed.from, finish);
  } catch (err) {
    await failIfUnfinished(runId, err);
    throw err;
  } finally {
    await finish();
  }
}

async function createRun() {
  if (!values.app) throw new Error("--app is required");
  const scenario = values.scenario as Scenario;
  const depth = values.depth as Depth;
  const testScope = values.tests as TestScope;
  if (!schema.scenarioEnum.enumValues.includes(scenario)) throw new Error("--scenario must be codebase, feature or smoke");
  if (!schema.depthEnum.enumValues.includes(depth)) throw new Error("--depth must be base or base_edge");
  if (!schema.testScopeEnum.enumValues.includes(testScope)) throw new Error("--tests must be both, ui or api");
  if (scenario === "feature" && !values.feature) throw new Error("--feature <branch|PR|range> is required for a feature run");

  const models = parseModelFlags();
  const app = await loadAppConfig(values.app);
  const environment = values.env ?? (scenario === "feature" ? defaultFeatureParent(app) : app.mainBranch);
  if (!findEnvironment(app, environment)) throw new Error(`--env must be one of ${app.environments.map((env) => env.branch).join(", ")}`);
  const appRow = await upsertApp(app);

  const [run] = await db
    .insert(schema.runs)
    .values({
      appId: appRow.id,
      scenario,
      depth,
      testScope,
      maxTests: values.max ? Number(values.max) : null,
      models: scenario === "smoke" ? {} : models,
      pauseBefore: scenario === "smoke" ? [] : parsePauseFlag(app.pauseBefore ?? []),
      environment,
      featureRef: scenario === "feature" ? values.feature! : null,
      targetUrl: scenario === "feature" ? (values.url ?? null) : null,
      criteriaInput: scenario === "feature" ? (values.criteria?.trim() || null) : null
    })
    .returning();
  return run.id;
}

function parseModelFlags() {
  const flags: Record<(typeof claudeSteps)[number], string | undefined> = { planning: values["plan-model"], writing: values["write-model"], repairing: values["repair-model"] }
  const models: StepModels = { ...defaultStepModels }
  for (const step of claudeSteps) {
    const flag = flags[step];
    if (flag === undefined) continue;
    if (flag === "default") delete models[step];
    else if (modelChoices.some((choice) => choice === flag)) models[step] = flag as ModelChoice;
    else throw new Error(`Model flags take ${modelChoices.join(", ")} or default`);
  }
  return models;
}

function parsePauseFlag(projectDefault: GateStep[]) {
  const flag = values["pause-before"];
  if (flag === undefined) return projectDefault;
  if (flag === "none") return [];
  const names = flag.split(",").map((name) => name.trim());
  const gates = parseGates(names);
  if (gates.length !== names.length) throw new Error(`--pause-before takes a comma-separated list of ${gateSteps.join(", ")}, or none`);
  return gates;
}

async function queueExisting(id: string, requestedFrom: RunStatus | undefined, holdsLock: boolean) {
  const [run] = await db.select().from(schema.runs).where(eq(schema.runs.id, id));
  if (!run) throw new Error(`Run ${id} not found`);
  const from = requestedFrom ?? (run.status === "paused" ? (run.retryFrom ?? undefined) : undefined);
  if (!from) {
    if (run.status !== "queued") throw new Error(`Run ${id} is ${run.status}, not queued; retry it with --from <step>`);
    return id;
  }

  const retryable: RunStatus[] = holdsLock ? schema.runStatusEnum.enumValues : ["queued", "paused", "done", "failed", "blocked", "cancelled"];
  if (!(await requeueRun(id, from, retryable))) throw new Error(`Run ${id} is ${run.status} in another runner; wait for it to finish`);
  return id;
}

async function claimRun(id: string) {
  const [queued] = await db.select().from(schema.runs).where(eq(schema.runs.id, id));
  const from = queued?.retryFrom ?? "preparing";
  const [run] = await db
    .update(schema.runs)
    .set({ status: from, retryFrom: null })
    .where(and(eq(schema.runs.id, id), eq(schema.runs.status, "queued")))
    .returning();
  if (!run) {
    console.log(`Run ${id} is no longer queued`);
    return null;
  }
  return { run, from }
}

async function failIfUnfinished(id: string, err: unknown) {
  const [run] = await db.select({ status: schema.runs.status }).from(schema.runs).where(eq(schema.runs.id, id));
  if (!run || !runSteps.some((step) => step === run.status)) return;
  const message = err instanceof Error ? err.message : String(err);
  await db.update(schema.runs).set({ status: "failed", error: `${run.status}: ${message}`, finishedAt: new Date() }).where(eq(schema.runs.id, id));
}

async function loadContext(runDir: string): Promise<RunContext | null> {
  const saved = await readFile(path.join(runDir, "context.json"), "utf8").catch(() => null);
  return saved ? { ...JSON.parse(saved), diff: "" } : null;
}

async function execute(run: Run, from: RunStatus, finish: () => Promise<void>) {
  const runDir = path.resolve("runs", run.id);
  await mkdir(path.join(runDir, "tests"), { recursive: true });
  console.log(`Run ${run.id} started (${run.scenario}, ${run.depth}, ${testScopeLabel(run.testScope)}${from === "preparing" ? "" : `, from ${from}`}, pauses before: ${gatesLabel(run.pauseBefore)}) → ${runDir}`);

  const updateWhileActive = (values: Partial<typeof schema.runs.$inferInsert>) =>
    db
      .update(schema.runs)
      .set(values)
      .where(and(eq(schema.runs.id, run.id), inArray(schema.runs.status, [...runSteps])))
      .returning({ id: schema.runs.id });

  const [appRow] = await db.select().from(schema.apps).where(eq(schema.apps.id, run.appId));
  const app = await loadAppConfig(appRow.slug);
  const env = findEnvironment(app, run.environment);
  if (!env) throw new Error(`${app.name} has no ${run.environment ?? "matching"} environment anymore. Add it on the project's edit page.`);
  const input = { run, app, env, baseUrl: run.targetUrl ?? env.baseUrl ?? "", runDir, secrets: await getSecrets(appRow.id, secretEnvNames(app)) }
  let context: RunContext | null = from === "preparing" || run.scenario === "smoke" ? null : await loadContext(runDir);
  if (context && (from === "planning" || from === "writing")) await restoreSnapshot(input.app, context, runDir);

  const steps: [RunStatus, () => Promise<void>][] =
    run.scenario === "smoke"
      ? [
          ["preparing", async () => prepareSmoke(input)],
          ["running", async () => runTests(input)],
          ["repairing", async () => (from === "repairing" ? repair(input) : console.log("Repair is skipped on smoke runs unless you start it from the run page"))],
          ["saving", async () => save(input)]
        ]
      : [
          ["preparing", async () => {
            context = await prepare(input);
          }],
          ["planning", async () => plan(input, context!)],
          ["writing", async () => write(input, context)],
          ["running", async () => runTests(input)],
          ["repairing", async () => repair(input)],
          ["saving", async () => save(input)]
        ];

  const start = steps.findIndex(([status]) => status === from);
  if (start === -1) throw new Error(`A ${run.scenario} run has no ${stepLabel(from)} step`);
  if (start === 0) await db.update(schema.runs).set({ startedAt: new Date() }).where(eq(schema.runs.id, run.id));

  let current: RunStatus = from;
  process.on("uncaughtException", async (err) => {
    console.error(err);
    await updateWhileActive({ status: "failed", error: `${current}: ${err.message}`, finishedAt: new Date() }).catch(() => {});
    await finish().catch(() => {});
    process.exit(1);
  });

  const watcher = setInterval(async () => {
    const [row] = await db.select({ status: schema.runs.status }).from(schema.runs).where(eq(schema.runs.id, run.id)).catch(() => []);
    if (row?.status !== "cancelled") return;
    clearInterval(watcher);
    console.log(`${new Date().toISOString()} cancelled from the dashboard while ${current}`);
    killChildren();
    await finish().catch(() => {});
    process.exit(0);
  }, cancelCheckMs);

  try {
    for (const [status, step] of steps.slice(start)) {
      if (status !== from && run.pauseBefore.some((gate) => gate === status)) {
        if ((await updateWhileActive({ status: "paused", retryFrom: status })).length > 0) console.log(`${new Date().toISOString()} paused before ${stepLabel(status)}; press Continue on the run page to resume`);
        return;
      }
      current = status;
      if ((await updateWhileActive({ status, error: null })).length === 0) {
        console.log(`Run ${run.id} was cancelled before ${status}`);
        return;
      }
      console.log(`${new Date().toISOString()} ${status}`);
      try {
        await step();
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        const finalStatus = err instanceof EnvProblemError ? "blocked" : "failed";
        if ((await updateWhileActive({ status: finalStatus, error: `${status}: ${message}`, finishedAt: new Date() })).length === 0) {
          console.log(`Run ${run.id} was cancelled during ${status}`);
          return;
        }
        throw err;
      }
    }

    await updateWhileActive({ status: "done", finishedAt: new Date() });
    console.log(`Run ${run.id} done`);
  } finally {
    clearInterval(watcher);
  }
}

main()
  .then(() => process.exit(0))
  .catch((err) => {
    console.error(err instanceof Error ? err.message : err);
    process.exit(1);
  });
