"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { db, schema } from "@/db";
import { findApp, upsertApp } from "@/db/apps";
import { loadAppConfig, saveAppConfig, saveNewAppConfig } from "@/lib/app-config";
import { claudeSteps, modelChoices, parseGates, pausedGate, retrySteps, runSteps, savedSecretMask, secretEnvNames, slugify, stepLabel } from "@/lib/helpers";
import { launchRunner } from "@/lib/launch-runner";
import { checkLogin } from "@/lib/login-check";
import { editedCaseSchema } from "@/lib/plan-schema";
import { buildAppConfig, parseProjectForm, secretUpdates } from "@/lib/project-input";
import { launchNextQueuedRun, markRunCancelled, requeueRun } from "@/lib/run-queue";
import { getRun, updatePlannedCases } from "@/lib/runs";
import { getSecrets, pruneSecrets, saveSecrets } from "@/lib/secrets";
import type { FormState, ProjectInput, TestLoginRequest } from "@/types/dashboard.types";
import type { AppConfig, LoginCheckResult, StepModels } from "@/types/shared.types";

const startRunSchema = z.object({
  app: z.string().min(1, "Pick a project."),
  scenario: z.enum(schema.scenarioEnum.enumValues),
  depth: z.enum(schema.depthEnum.enumValues),
  featureRef: z.string().trim(),
  compareRef: z.string().trim(),
  maxTests: z.union([z.literal(""), z.coerce.number().int("Max tests must be a whole number.").min(1, "Max tests must be at least 1.").max(100, "Max tests can be at most 100.")]),
  planning: z.enum(["default", ...modelChoices], "Pick a model for each step."),
  writing: z.enum(["default", ...modelChoices], "Pick a model for each step."),
  repairing: z.enum(["default", ...modelChoices], "Pick a model for each step.")
});

export async function startRun(_prev: FormState, formData: FormData): Promise<FormState> {
  const parsed = startRunSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { error: parsed.error.issues[0].message };

  const input = parsed.data;
  if (input.scenario === "feature" && !input.featureRef) return { error: "A feature run needs a branch, PR or commit range." };

  const app = await loadAppConfig(input.app).catch(() => null);
  if (!app) return { error: `No config found for ${input.app} in qa-apps/.` };

  const models: StepModels = {}
  for (const step of claudeSteps) {
    const choice = input[step];
    if (choice !== "default") models[step] = choice;
  }

  const appRow = await upsertApp(app);
  const [run] = await db
    .insert(schema.runs)
    .values({
      appId: appRow.id,
      scenario: input.scenario,
      depth: input.depth,
      maxTests: input.maxTests === "" ? null : input.maxTests,
      models,
      pauseBefore: parseGates(formData.getAll("pauseBefore")),
      compareRef: input.compareRef || app.compareBranch,
      featureRef: input.scenario === "feature" ? input.featureRef : null
    })
    .returning();

  launchRunner(run.id);
  revalidatePath("/", "layout");
  redirect(`/projects/${app.slug}/runs/${run.id}`);
}

const retryRunSchema = z.object({
  runId: z.uuid(),
  from: z.enum(runSteps)
});

export async function retryRun(_prev: FormState, formData: FormData): Promise<FormState> {
  const parsed = retryRunSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { error: "Pick a step to retry from." };

  const { runId, from } = parsed.data;
  const found = await getRun(runId);
  if (!found) return { error: "This run no longer exists." };
  if (!retrySteps(found.run).includes(from)) return { error: `This run can't be retried from ${stepLabel(from)}.` };
  if (!(await requeueRun(runId, from, ["failed", "blocked", "cancelled"]))) return { error: "This run is already being retried." };

  launchRunner(runId);
  revalidatePath("/", "layout");
  return {}
}

const continueRunSchema = z.object({
  runId: z.uuid()
});

export async function continueRun(_prev: FormState, formData: FormData): Promise<FormState> {
  const parsed = continueRunSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { error: "Pick a run to continue." };
  return resumeRun(parsed.data.runId);
}

async function resumeRun(runId: string): Promise<FormState> {
  const found = await getRun(runId);
  const gate = found ? pausedGate(found.run) : null;
  if (!gate) return { error: "This run isn't paused." };
  if (!(await requeueRun(runId, gate, ["paused"]))) return { error: "This run was already continued." };

  launchRunner(runId);
  revalidatePath("/", "layout");
  return {}
}

const casePlanSchema = z.object({
  runId: z.uuid(),
  intent: z.enum(["save", "continue"]),
  cases: z.string()
});

const caseFieldNeeds: Record<string, string> = {
  title: "a title",
  role: "a role",
  kind: "a kind",
  steps: "at least one step",
  expected: "an expected result"
}

export async function saveCasePlan(_prev: FormState, formData: FormData): Promise<FormState> {
  const parsed = casePlanSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { error: "Couldn't read the plan." };

  const { runId, intent } = parsed.data;
  const cases = z.array(editedCaseSchema).safeParse(JSON.parse(parsed.data.cases));
  if (!cases.success) {
    const [index, field] = cases.error.issues[0].path;
    return { error: typeof index === "number" ? `Case ${index + 1} needs ${caseFieldNeeds[String(field)] ?? "a fix"}.` : "Couldn't read the plan." };
  }
  if (cases.data.length === 0) return { error: "Keep at least one case so there's something to write." };

  const found = await getRun(runId);
  if (!found) return { error: "This run no longer exists." };
  const roles = Object.keys((await loadAppConfig(found.app.slug)).roles);
  const badRole = cases.data.findIndex((testCase) => !roles.includes(testCase.role));
  if (badRole !== -1) return { error: `Case ${badRole + 1} uses a role this project doesn't have.` };

  const failed = await updatePlannedCases(runId, cases.data);
  if (failed) return { error: failed };
  if (intent === "continue") return resumeRun(runId);

  revalidatePath(`/projects/${found.app.slug}/runs/${runId}`);
  return {}
}

const cancelRunSchema = z.object({
  runId: z.uuid()
});

export async function cancelRun(_prev: FormState, formData: FormData): Promise<FormState> {
  const parsed = cancelRunSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { error: "Pick a run to cancel." };

  const cancelled = await markRunCancelled(parsed.data.runId);
  if (!cancelled) return { error: "This run already finished." };
  if (cancelled.wasRunning) await launchNextQueuedRun();

  revalidatePath("/", "layout");
  return {}
}

export async function createProject(_prev: FormState, formData: FormData): Promise<FormState> {
  const input = parseProjectForm(formData);
  if (typeof input === "string") return { error: input };

  const slug = slugify(input.name);
  if (!slug) return { error: "The name needs at least one letter or number." };
  if (slug === "new") return { error: "\"new\" is reserved; pick another name." };

  const config = buildAppConfig(slug, input, null);
  if (await loadAppConfig(slug).catch(() => null)) return { error: `A project with the slug "${slug}" already exists.` };
  const appRow = await upsertApp(config);
  const saved = await storeLogins(config, input, appRow.id);
  if (saved.error) return saved;

  try {
    await saveNewAppConfig(config);
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === "EEXIST") return { error: `A project with the slug "${slug}" already exists.` };
    throw err;
  }
  revalidatePath("/", "layout");
  redirect(`/projects/${slug}`);
}

export async function updateProject(slug: string, _prev: FormState, formData: FormData): Promise<FormState> {
  const existing = await loadAppConfig(slug).catch(() => null);
  if (!existing) return { error: `No config found for ${slug} in qa-apps/.` };

  const input = parseProjectForm(formData);
  if (typeof input === "string") return { error: input };

  const config = buildAppConfig(slug, input, existing);
  const appRow = await upsertApp(config);
  const saved = await storeLogins(config, input, appRow.id);
  if (saved.error) return saved;
  await saveAppConfig(config);
  revalidatePath("/", "layout");
  redirect(`/projects/${slug}`);
}

const testLoginSchema = z.object({
  slug: z.string().nullable(),
  originalRole: z.string().nullable(),
  baseUrl: z.url("Add a full Live URL first."),
  loginUrl: z.string().trim(),
  email: z.email("Add a login email first."),
  password: z.string().min(1, "Add a password first."),
  protectedPreview: z.boolean(),
  bypassSecret: z.string()
});

export async function testLogin(request: TestLoginRequest): Promise<LoginCheckResult> {
  const parsed = testLoginSchema.safeParse(request);
  if (!parsed.success) return { ok: false, message: parsed.error.issues[0].message };

  const input = parsed.data;
  const existing = input.slug ? await loadAppConfig(input.slug).catch(() => null) : null;
  const savedRole = input.originalRole ? existing?.roles[input.originalRole] : undefined;
  const savedLogin = savedRole && !("skip" in savedRole) ? savedRole : undefined;
  const appRow = existing ? await findApp(existing.slug) : null;
  let saved: Record<string, string> = {}
  try {
    saved = appRow && existing ? await getSecrets(appRow.id, secretEnvNames(existing)) : {}
  } catch (err) {
    return { ok: false, message: err instanceof Error ? err.message : "Couldn't read the saved logins." };
  }

  const password = input.password === savedSecretMask ? savedLogin && saved[savedLogin.passwordEnv] : input.password;
  if (!password) return { ok: false, message: "No saved password for this role yet. Type one in to test it." };

  const savedBypass = existing?.bypassSecretEnv ? saved[existing.bypassSecretEnv] : undefined;
  const bypassSecret = input.protectedPreview ? (input.bypassSecret === savedSecretMask ? savedBypass : input.bypassSecret) || null : null;
  if (input.protectedPreview && !bypassSecret) return { ok: false, message: "Add the Vercel bypass secret first." };

  return checkLogin({ baseUrl: input.baseUrl, loginUrl: input.loginUrl || "/login", selectors: savedLogin?.selectors, email: input.email, password, bypassSecret });
}

async function storeLogins(config: AppConfig, input: ProjectInput, appId: string): Promise<FormState> {
  try {
    const names = secretEnvNames(config);
    await saveSecrets(appId, secretUpdates(config, input, await getSecrets(appId, names)));
    await pruneSecrets(appId, names);
    return {}
  } catch (err) {
    return { error: err instanceof Error ? err.message : "Couldn't save the logins." };
  }
}
