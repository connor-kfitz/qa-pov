import path from "node:path";

import { readFile } from "node:fs/promises";
import { and, asc, desc, eq, inArray, sql } from "drizzle-orm";
import { db, schema } from "@/db";
import { localRef, reachableCommits, resolveCommit } from "@/lib/git";
import { latestVersion, parentBranch, selectSuite, suiteCaseKey, suiteCaseOptions, testTypeLabel } from "@/lib/helpers";
import { readRunFile, runDir } from "@/lib/run-files";
import type { SuiteCaseDetail, SuiteCaseResult, SuiteOverview, SuitePanelData } from "@/types/dashboard.types";
import type { AppConfig, Run, TestCase } from "@/types/shared.types";

const acceptedStatuses: TestCase["status"][] = ["passed", "flaky"];
const resultStatuses: TestCase["status"][] = ["passed", "failed", "flaky", "skipped"];

export async function loadSuite(appId: string) {
  const [cases, versions] = await Promise.all([
    db.select().from(schema.suiteCases).where(eq(schema.suiteCases.appId, appId)).orderBy(asc(schema.suiteCases.number)),
    db.select().from(schema.suiteTests).where(eq(schema.suiteTests.appId, appId)).orderBy(asc(schema.suiteTests.version))
  ]);
  return { cases, versions }
}

export async function applicableSuite(appId: string, repoPath: string, headSha: string, readOnly: boolean) {
  const { cases, versions } = await loadSuite(appId);
  return { cases, ...selectSuite(cases, versions, await reachableCommits(repoPath, headSha), readOnly) }
}

export async function runHeadCommit(run: Run) {
  if (run.headCommit) return run.headCommit;
  const saved = await readFile(path.join(runDir(run.id), "context.json"), "utf8").catch(() => null);
  const head = saved ? (JSON.parse(saved) as { head?: { sha?: string } }).head?.sha : undefined;
  return head ?? (run.scenario === "codebase" ? run.deployedCommitStart : null);
}

async function environmentStates(config: AppConfig, appId: string) {
  const { cases, versions } = await loadSuite(appId);
  const environments = await Promise.all(
    config.environments.map(async (env) => {
      const head = await localRef(config.repoPath, env.branch);
      return { env, head, ...selectSuite(cases, versions, head ? await reachableCommits(config.repoPath, head) : new Set(), env.readOnly) }
    })
  );
  return { cases, versions, environments }
}

export async function getSuiteOverview(config: AppConfig, appId: string): Promise<SuiteOverview> {
  const { cases, versions, environments } = await environmentStates(config, appId);
  const lastResults = await latestResults(cases.map((suiteCase) => suiteCase.id));

  return {
    cases: cases.flatMap((suiteCase) => {
      const own = versions.filter((version) => version.caseId === suiteCase.id);
      const latest = latestVersion(own);
      return latest ? [{ suiteCase, key: suiteCaseKey(suiteCase.number), latest, versionCount: own.length, lastResult: lastResults.get(suiteCase.id) ?? null }] : [];
    }),
    environments: environments.map(({ env, head, selected, states }) => ({
      branch: env.branch,
      parent: parentBranch(env, config.mainBranch),
      baseUrl: env.baseUrl ?? null,
      readOnly: env.readOnly,
      head,
      states: Object.fromEntries(states),
      runs: selected.length
    }))
  }
}

export async function getSuiteCaseDetail(config: AppConfig, appId: string, number: number): Promise<SuiteCaseDetail | null> {
  const { cases, versions, environments } = await environmentStates(config, appId);
  const suiteCase = cases.find((candidate) => candidate.number === number);
  if (!suiteCase) return null;

  return {
    suiteCase,
    key: suiteCaseKey(suiteCase.number),
    versions: versions.filter((version) => version.caseId === suiteCase.id).reverse(),
    results: await caseResults([suiteCase.id]),
    environments: environments.map(({ env, head, states }) => ({ branch: env.branch, head, state: states.get(suiteCase.id) ?? { state: "waiting", version: null } }))
  }
}

async function caseResults(caseIds: string[]): Promise<SuiteCaseResult[]> {
  if (caseIds.length === 0) return [];
  const rows = await db
    .select({ testCase: schema.testCases, run: schema.runs, version: schema.suiteTests.version })
    .from(schema.testCases)
    .innerJoin(schema.runs, eq(schema.testCases.runId, schema.runs.id))
    .leftJoin(schema.suiteTests, eq(schema.testCases.suiteTestId, schema.suiteTests.id))
    .where(and(inArray(schema.testCases.suiteCaseId, caseIds), inArray(schema.testCases.status, resultStatuses)))
    .orderBy(desc(sql`coalesce(${schema.runs.finishedAt}, ${schema.runs.createdAt})`));
  return rows;
}

async function latestResults(caseIds: string[]) {
  const latest = new Map<string, SuiteCaseResult>();
  for (const result of await caseResults(caseIds)) {
    const caseId = result.testCase.suiteCaseId!;
    if (!latest.has(caseId)) latest.set(caseId, result);
  }
  return latest;
}

export async function getSuiteOptions(appId: string) {
  const { cases, versions } = await loadSuite(appId);
  return suiteCaseOptions(cases, versions);
}

export async function getSuitePanel(run: Run, testCase: TestCase): Promise<SuitePanelData> {
  const { cases, versions } = await loadSuite(run.appId);
  const options = suiteCaseOptions(cases, versions);
  const saved = versions.find((version) => version.sourceCaseId === testCase.id);
  const savedCase = saved ? cases.find((suiteCase) => suiteCase.id === saved.caseId) : undefined;

  return {
    caseId: testCase.id,
    runId: run.id,
    passed: acceptedStatuses.includes(testCase.status),
    mutates: testCase.mutates,
    replay: run.scenario === "smoke",
    inSuite: saved && savedCase ? { key: suiteCaseKey(savedCase.number), number: savedCase.number, version: saved.version, sourceCommit: saved.sourceCommit } : null,
    linked: options.find((option) => option.id === testCase.suiteCaseId) ?? null,
    candidates: options.filter((option) => option.role === testCase.role),
    headCommit: await runHeadCommit(run),
    repaired: testCase.verdict === "bad_test" && acceptedStatuses.includes(testCase.status)
  }
}

export async function addCaseToSuite(caseId: string, suiteCaseId: string | null, mutates: boolean) {
  const [row] = await db.select({ testCase: schema.testCases, run: schema.runs }).from(schema.testCases).innerJoin(schema.runs, eq(schema.testCases.runId, schema.runs.id)).where(eq(schema.testCases.id, caseId));
  if (!row) return "This test no longer exists.";
  return insertSuiteTest(row.run, row.testCase, suiteCaseId, mutates);
}

export async function addPassedCases(runId: string) {
  const [run] = await db.select().from(schema.runs).where(eq(schema.runs.id, runId));
  if (!run) return { added: 0, error: "This run no longer exists." }
  if (run.scenario === "smoke") return { added: 0, error: "Smoke run tests are already in the suite." }

  const cases = await db.select().from(schema.testCases).where(and(eq(schema.testCases.runId, runId), inArray(schema.testCases.status, acceptedStatuses)));
  const existing = await db.select({ sourceCaseId: schema.suiteTests.sourceCaseId }).from(schema.suiteTests).where(eq(schema.suiteTests.sourceRunId, runId));
  let added = 0;
  for (const testCase of cases) {
    if (existing.some((test) => test.sourceCaseId === testCase.id)) continue;
    const failure = await insertSuiteTest(run, testCase, testCase.suiteCaseId, testCase.mutates);
    if (failure) return { added, error: failure }
    added += 1;
  }
  return { added, error: added === 0 ? "Every passed test in this run is already in the suite." : null }
}

async function insertSuiteTest(run: Run, testCase: TestCase, suiteCaseId: string | null, mutates: boolean) {
  if (!acceptedStatuses.includes(testCase.status)) return "Only passed tests can go into the suite.";
  if (!testCase.specPath) return "This test has no spec file.";

  const spec = await readRunFile(testCase.specPath);
  if (spec === null) return "The spec file is missing from the run folder.";
  const sourceCommit = await runHeadCommit(run);
  if (!sourceCommit) return "This run has no recorded commit. Retry it from Prepare first.";

  return db.transaction(async (tx) => {
    await tx.select({ id: schema.apps.id }).from(schema.apps).where(eq(schema.apps.id, run.appId)).for("update");

    const [already] = await tx.select({ id: schema.suiteTests.id }).from(schema.suiteTests).where(eq(schema.suiteTests.sourceCaseId, testCase.id));
    if (already) return "This test is already in the suite.";

    let targetId = suiteCaseId;
    if (targetId) {
      const [target] = await tx.select({ appId: schema.suiteCases.appId }).from(schema.suiteCases).where(eq(schema.suiteCases.id, targetId));
      if (target?.appId !== run.appId) return "That suite case is from another project.";
      const [latest] = await tx.select({ type: schema.suiteTests.type }).from(schema.suiteTests).where(eq(schema.suiteTests.caseId, targetId)).orderBy(desc(schema.suiteTests.version)).limit(1);
      if (latest && latest.type !== testCase.type) return `That suite case is a ${testTypeLabel(latest.type)}, so this ${testTypeLabel(testCase.type)} can't be a new version of it. Add it as a new case.`;
    } else {
      const [{ next }] = await tx.select({ next: sql<number>`coalesce(max(${schema.suiteCases.number}), 0) + 1` }).from(schema.suiteCases).where(eq(schema.suiteCases.appId, run.appId));
      const [created] = await tx.insert(schema.suiteCases).values({ appId: run.appId, number: Number(next) }).returning({ id: schema.suiteCases.id });
      targetId = created.id;
    }

    const [{ next: version }] = await tx.select({ next: sql<number>`coalesce(max(${schema.suiteTests.version}), 0) + 1` }).from(schema.suiteTests).where(eq(schema.suiteTests.caseId, targetId));
    const [inserted] = await tx
      .insert(schema.suiteTests)
      .values({
        appId: run.appId,
        caseId: targetId,
        version: Number(version),
        title: testCase.title,
        role: testCase.role,
        kind: testCase.kind,
        type: testCase.type,
        steps: testCase.steps,
        expected: testCase.expected,
        spec,
        mutates,
        sourceCommit,
        sourceRunId: run.id,
        sourceCaseId: testCase.id
      })
      .returning({ id: schema.suiteTests.id });
    await tx.update(schema.testCases).set({ suiteCaseId: targetId, suiteTestId: inserted.id }).where(eq(schema.testCases.id, testCase.id));
    return null;
  });
}

export async function getSuiteCase(id: string) {
  const [row] = await db.select({ suiteCase: schema.suiteCases, app: schema.apps }).from(schema.suiteCases).innerJoin(schema.apps, eq(schema.suiteCases.appId, schema.apps.id)).where(eq(schema.suiteCases.id, id));
  return row ?? null;
}

export async function retireSuiteCase(id: string, repoPath: string, commit: string) {
  const sha = await resolveCommit(repoPath, commit);
  if (!sha) return `Can't find commit "${commit}" in the repo.`;
  await db.update(schema.suiteCases).set({ retiredAtCommit: sha }).where(eq(schema.suiteCases.id, id));
  return null;
}

export async function restoreSuiteCase(id: string) {
  await db.update(schema.suiteCases).set({ retiredAtCommit: null }).where(eq(schema.suiteCases.id, id));
}
