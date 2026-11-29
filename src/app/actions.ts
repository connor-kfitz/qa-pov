"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { eq } from "drizzle-orm";
import { db, schema } from "@/db";
import { findApp, upsertApp } from "@/db/apps";
import { loadAppConfig, saveAppConfig, saveNewAppConfig } from "@/lib/app-config";
import { commitDistances, fetchOrigin, listBranches, localRef } from "@/lib/git";
import { claudeModeLabel, claudeModes, claudeSecretNames, claudeSteps, environmentDepths, gatewayAuths, featureHeadRef, findEnvironment, inTestScope, jiraSecretNames, loginNames, loginRoles, modelChoices, newEnvironmentValue, normalizeGatewayUrl, normalizeJiraUrl, parseJiraProjects, parseGates, pausedGate, pickParent, pluralize, retrySteps, runSteps, savedSecretMask, secretEnvNames, slugify, stepLabel, testScopeLabel, testTypeLabel, truncate } from "@/lib/helpers";
import { launchRunner } from "@/lib/launch-runner";
import { checkLogin } from "@/lib/login-check";
import { editedCaseSchema } from "@/lib/plan-schema";
import { addEnvironment, buildAppConfig, environmentSecretUpdates, parseNewEnvironment, parseProjectForm, secretUpdates } from "@/lib/project-input";
import { launchNextQueuedRun, markRunCancelled, requeueRun } from "@/lib/run-queue";
import { getRun, updatePlannedCases } from "@/lib/runs";
import { checkJira, checkJiraProject } from "@/lib/jira";
import { checkClaude } from "@/runner/claude";
import { deleteSecrets, getSecrets, pruneSecrets, saveSecrets } from "@/lib/secrets";
import { addCaseToSuite, addPassedCases, getSuiteCase, getSuiteOptions, restoreSuiteCase, retireSuiteCase } from "@/lib/suite";
import type { ClaudeTestRequest, EditedCase, EnvironmentCandidate, FormState, JiraTestRequest, ParentGuess, ProjectInput, RepoBranches, SuiteCaseOption, TestLoginRequest } from "@/types/dashboard.types";
import type { AppConfig, ClaudeConnection, LoginCheckResult, ModelChoice, StepModels } from "@/types/shared.types";

const modelField = z.enum(["default", ...modelChoices], "Pick a model for each step.").default("default");

const startRunSchema = z.object({
  app: z.string().min(1, "Pick a project."),
  scenario: z.enum(schema.scenarioEnum.enumValues),
  depth: z.enum(schema.depthEnum.enumValues).default("base"),
  testScope: z.enum(schema.testScopeEnum.enumValues).default("both"),
  featureRef: z.string().trim().default(""),
  environment: z.string().trim().min(1, "Pick an environment."),
  targetUrl: z.union([z.literal(""), z.url("The feature URL must be a full URL, like https://my-feature.example.com.")]).default(""),
  criteriaInput: z.string().trim().max(20_000, "Keep the acceptance criteria under 20,000 characters.").default(""),
  maxTests: z.union([z.literal(""), z.coerce.number().int("Max tests must be a whole number.").min(1, "Max tests must be at least 1.").max(100, "Max tests can be at most 100.")]).default(""),
  planning: modelField,
  writing: modelField,
  repairing: modelField
});

export async function startRun(_prev: FormState, formData: FormData): Promise<FormState> {
  const parsed = startRunSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { error: parsed.error.issues[0].message };

  const input = parsed.data;
  const feature = input.scenario === "feature";
  const smoke = input.scenario === "smoke";
  if (feature && !input.featureRef) return { error: "A feature run needs a branch, PR or commit range." };

  let app = await loadAppConfig(input.app).catch(() => null);
  if (!app) return { error: `No config found for ${input.app} in qa-apps/.` };

  let branch = input.environment;
  if (input.scenario === "codebase" && branch === newEnvironmentValue) {
    const created = await createEnvironment(app, formData.get("newEnvironment"));
    if (typeof created === "string") return { error: created };
    app = created;
    branch = created.environments.at(-1)!.branch;
  }

  const env = findEnvironment(app, branch);
  if (!env) return { error: `${app.name} has no ${branch} environment.` };
  const targetUrl = feature && input.targetUrl ? input.targetUrl : null;
  if (!targetUrl && !env.baseUrl) return { error: `${env.branch} has no URL yet. Add it on the project's edit page${feature ? ", or give a feature URL" : ""}.` };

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
      testScope: input.testScope,
      maxTests: smoke || input.maxTests === "" ? null : input.maxTests,
      models: smoke ? {} : models,
      pauseBefore: smoke ? [] : parseGates(formData.getAll("pauseBefore")),
      environment: env.branch,
      featureRef: feature ? input.featureRef : null,
      targetUrl,
      criteriaInput: feature && input.criteriaInput ? input.criteriaInput : null
    })
    .returning();

  launchRunner(run.id);
  revalidatePath("/", "layout");
  redirect(`/projects/${app.slug}/runs/${run.id}`);
}

async function createEnvironment(app: AppConfig, raw: FormDataEntryValue | null): Promise<AppConfig | string> {
  const input = parseNewEnvironment(raw);
  if (typeof input === "string") return input;
  if (findEnvironment(app, input.branch)) return `${input.branch} already has an environment. Pick it from the list.`;
  if (!findEnvironment(app, input.parent)) return `Pick a parent environment for ${input.branch}.`;

  const config = addEnvironment(app, input);
  const env = config.environments.at(-1)!;
  const appRow = await upsertApp(config);

  try {
    const source = input.copyFrom ? findEnvironment(app, input.copyFrom) : null;
    if (source) {
      const roles = loginRoles(app);
      const sourceNames = roles.map((role) => loginNames(app.slug, source, role));
      const saved = await getSecrets(appRow.id, [...sourceNames.flatMap((names) => [names.emailEnv, names.passwordEnv]), ...(source.bypassSecretEnv ? [source.bypassSecretEnv] : [])]);
      const copied: Record<string, string> = {};
      roles.forEach((role, i) => {
        const target = env.logins[role];
        const email = saved[sourceNames[i].emailEnv];
        const password = saved[sourceNames[i].passwordEnv];
        if (email) copied[target.emailEnv] = email;
        if (password) copied[target.passwordEnv] = password;
      });
      const bypass = input.bypassSecret || (source.bypassSecretEnv ? saved[source.bypassSecretEnv] : "");
      if (env.bypassSecretEnv && bypass) copied[env.bypassSecretEnv] = bypass;
      await saveSecrets(appRow.id, copied);
    } else {
      await saveSecrets(appRow.id, environmentSecretUpdates(env, input, {}));
    }
  } catch (err) {
    return err instanceof Error ? err.message : "Couldn't save the logins.";
  }

  await saveAppConfig(config);
  return config;
}

export async function detectParent(slug: string, featureRef: string): Promise<ParentGuess> {
  const ref = featureRef.trim();
  const app = ref ? await loadAppConfig(slug).catch(() => null) : null;
  if (!app) return { branch: null, message: "" };

  const head = await localRef(app.repoPath, featureHeadRef(ref));
  if (!head) return { branch: null, message: `Can't find ${ref} in the local repo, so pick the parent by hand.` };

  const depths = environmentDepths(app.environments, app.mainBranch);
  return guessParent(app.repoPath, head, [...depths].map(([branch, depth]) => ({ branch, depth })));
}

async function guessParent(repoPath: string, head: string, candidates: EnvironmentCandidate[]): Promise<ParentGuess> {
  const distances = await commitDistances(repoPath, head, candidates.map((candidate) => candidate.branch));
  const branch = pickParent(distances, new Map(candidates.map((candidate) => [candidate.branch, candidate.depth])));
  const distance = distances.find((entry) => entry.branch === branch);
  if (!branch || !distance) return { branch: null, message: "No environment shares history with it, so pick the parent by hand." };
  return { branch, message: distance.commits === 0 ? `Already merged into ${branch}.` : `${pluralize(distance.commits, "commit")} since it left ${branch}.` }
}

const candidatesSchema = z.array(z.object({ branch: z.string().min(1), depth: z.number().int().min(0) }));

export async function suggestEnvironmentParent(repoPath: string, branch: string, candidates: EnvironmentCandidate[]): Promise<ParentGuess> {
  const parsed = candidatesSchema.safeParse(candidates);
  if (!parsed.success || !branch.trim() || !repoPath.trim() || parsed.data.length === 0) return { branch: null, message: "" };
  const head = await localRef(repoPath, branch.trim());
  if (!head) return { branch: null, message: `Can't find ${branch} in the local repo, so pick the parent by hand.` };
  const guess = await guessParent(repoPath, head, parsed.data);
  return guess.branch ? { ...guess, message: `From git: ${guess.message}` } : guess;
}

export async function listRepoBranches(repoPath: string, fetch: boolean): Promise<RepoBranches> {
  const path = repoPath.trim();
  if (!path) return { branches: [], message: "" };
  if (!(await localRef(path, "HEAD"))) return { branches: [], message: "That path isn't a git repo, so type the branch names." };
  const fetched = fetch ? await fetchOrigin(path, 30_000).then(() => true, () => false) : null;
  const branches = await listBranches(path);
  return { branches, message: fetched === false ? "Couldn't fetch from origin; showing the branches already in the local repo." : "" }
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

const runIdSchema = z.object({
  runId: z.uuid()
});

export async function repairSmokeRun(_prev: FormState, formData: FormData): Promise<FormState> {
  const parsed = runIdSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { error: "Pick a run to repair." };

  const found = await getRun(parsed.data.runId);
  if (found?.run.scenario !== "smoke") return { error: "Only smoke runs are repaired this way." };
  if (!(await requeueRun(parsed.data.runId, "repairing", ["done"]))) return { error: "This run is already being repaired." };

  launchRunner(parsed.data.runId);
  revalidatePath("/", "layout");
  return {}
}

export async function continueRun(_prev: FormState, formData: FormData): Promise<FormState> {
  const parsed = runIdSchema.safeParse(Object.fromEntries(formData));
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

const requirementsSchema = z.object({
  runId: z.uuid(),
  intent: z.enum(["save", "continue"]),
  text: z.string().max(20_000, "Keep the requirements under 20,000 characters.")
});

export async function saveRequirements(_prev: FormState, formData: FormData): Promise<FormState> {
  const parsed = requirementsSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { error: parsed.error.issues[0].message };

  const { runId, intent, text } = parsed.data;
  const found = await getRun(runId);
  if (!found || pausedGate(found.run) !== "planning") return { error: "This run isn't paused before Plan anymore." };
  const current = found.run.requirements ?? { text: "", pullRequest: null, pasted: false, jiraKeys: [], notes: [] }
  const changed = text.trim() !== current.text.trim();
  await db.update(schema.runs).set({ requirements: { ...current, text: text.trim(), pasted: current.pasted || changed } }).where(eq(schema.runs.id, runId));
  if (intent === "continue") return resumeRun(runId);

  revalidatePath(`/projects/${found.app.slug}/runs/${runId}`);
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
  type: "a test type",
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
  const config = await loadAppConfig(found.app.slug);
  const roles = Object.keys(config.roles);
  const badRole = cases.data.findIndex((testCase) => !roles.includes(testCase.role));
  if (badRole !== -1) return { error: `Case ${badRole + 1} uses a role this project doesn't have.` };
  const env = findEnvironment(config, found.run.environment);
  const mutating = cases.data.findIndex((testCase) => testCase.mutates);
  if (env?.readOnly && mutating !== -1) return { error: `${env.branch} is read-only, so case ${mutating + 1} can't change data. Untick "Changes data" or delete it.` };
  const outOfScope = cases.data.findIndex((testCase) => !inTestScope(found.run.testScope, testCase.type));
  if (outOfScope !== -1) return { error: `This run only has ${testScopeLabel(found.run.testScope)}, so case ${outOfScope + 1} can't be a ${testTypeLabel(cases.data[outOfScope].type)}.` };
  const suiteError = checkSuiteLinks(cases.data, await getSuiteOptions(found.app.id));
  if (suiteError) return { error: suiteError };

  const failed = await updatePlannedCases(runId, cases.data);
  if (failed) return { error: failed };
  if (intent === "continue") return resumeRun(runId);

  revalidatePath(`/projects/${found.app.slug}/runs/${runId}`);
  return {}
}

function checkSuiteLinks(cases: Pick<EditedCase, "type" | "suiteCaseId">[], options: SuiteCaseOption[]) {
  const links = cases.map((testCase) => testCase.suiteCaseId);
  for (const [i, link] of links.entries()) {
    if (!link) continue;
    const option = options.find((candidate) => candidate.id === link);
    if (!option) return `Case ${i + 1} points at a suite case that no longer exists. Pick another or "New case".`;
    if (links.indexOf(link) !== i) return `Cases ${links.indexOf(link) + 1} and ${i + 1} both update ${option.key}. Each suite case gets at most one.`;
    if (option.type !== cases[i].type) return `Case ${i + 1} is a ${testTypeLabel(cases[i].type)} but ${option.key} is a ${testTypeLabel(option.type)}. Pick another suite case or "New case".`;
  }
  return null;
}

export async function cancelRun(_prev: FormState, formData: FormData): Promise<FormState> {
  const parsed = runIdSchema.safeParse(Object.fromEntries(formData));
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
  if (!input.environments[0].baseUrl) return { error: "Add the live URL of the main environment." };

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
  originalBranch: z.string().nullable(),
  originalRole: z.string().nullable(),
  baseUrl: z.url("Add a full Live URL for this environment first."),
  loginUrl: z.string().trim(),
  email: z.email("Add a login email first."),
  password: z.string().min(1, "Add a password first."),
  protectedPreview: z.boolean(),
  bypassSecret: z.string()
});

const jiraSettingsSchema = z.object({
  slug: z.string().min(1),
  intent: z.enum(["save", "remove"]),
  baseUrl: z.string().default(""),
  email: z.string().trim().default(""),
  token: z.string().trim().default(""),
  projects: z.string().default("")
});

async function resolveJiraInput(slug: string, baseUrl: string, token: string, projectsInput: string) {
  const config = await loadAppConfig(slug).catch(() => null);
  if (!config) return "This project has no config.";
  const url = normalizeJiraUrl(baseUrl);
  if (url === null) return "The site URL must be a full URL, like https://acme.atlassian.net.";
  if (!url) return "Add the Jira site URL.";
  const projects = parseJiraProjects(projectsInput);
  if (!projects) return "Project keys are letters and numbers, like QMP or OPS2, separated by commas.";
  if (projects.length === 0) return "Add at least one project key, like QMP, so only that project's tickets are read.";
  const appRow = await upsertApp(config);
  const names = jiraSecretNames(slug);
  const savedToken = token === savedSecretMask ? (await getSecrets(appRow.id, [names.token]))[names.token] : token;
  if (!savedToken) return "Add an API token.";
  return { appId: appRow.id, names, baseUrl: url, token: savedToken, projects }
}

export async function saveJiraSettings(_prev: FormState, formData: FormData): Promise<FormState> {
  const parsed = jiraSettingsSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { error: "Couldn't read the Jira settings." };
  const { slug, intent, baseUrl, email, token, projects } = parsed.data;

  if (intent === "remove") {
    const app = await findApp(slug);
    if (app) await deleteSecrets(app.id, Object.values(jiraSecretNames(slug)));
    revalidatePath(`/projects/${slug}/edit`);
    return {}
  }

  try {
    const resolved = await resolveJiraInput(slug, baseUrl, token, projects);
    if (typeof resolved === "string") return { error: resolved };
    await saveSecrets(resolved.appId, { [resolved.names.baseUrl]: resolved.baseUrl, [resolved.names.token]: resolved.token, [resolved.names.projects]: resolved.projects.join(", "), ...(email && { [resolved.names.email]: email }) });
    if (!email) await deleteSecrets(resolved.appId, [resolved.names.email]);
  } catch (err) {
    return { error: err instanceof Error ? err.message : "Couldn't save the Jira settings." };
  }
  revalidatePath(`/projects/${slug}/edit`);
  return {}
}

export async function testJiraConnection(request: JiraTestRequest): Promise<LoginCheckResult> {
  try {
    const resolved = await resolveJiraInput(request.slug, request.baseUrl, request.token.trim(), request.projects);
    if (typeof resolved === "string") return { ok: false, message: resolved };
    const connection = { baseUrl: resolved.baseUrl, email: request.email.trim(), token: resolved.token, projects: resolved.projects }
    const name = await checkJira(connection);
    const unseen: string[] = [];
    for (const project of resolved.projects) await checkJiraProject(connection, project).catch(() => unseen.push(project));
    const host = new URL(resolved.baseUrl).host;
    if (unseen.length > 0) return { ok: false, message: `Connected to ${host} as ${name}, but can't see project ${unseen.join(", ")}. Check the key or the account's access.` };
    return { ok: true, message: `Connected to ${host} as ${name}; can see ${resolved.projects.join(", ")}.` };
  } catch (err) {
    return { ok: false, message: err instanceof Error ? err.message : "Couldn't reach Jira." };
  }
}

const claudeInputSchema = z.object({
  slug: z.string().min(1),
  mode: z.enum(claudeModes).default("login"),
  apiKey: z.string().trim().default(""),
  baseUrl: z.string().default(""),
  gatewayKey: z.string().trim().default(""),
  auth: z.enum(gatewayAuths).default("bearer"),
  opus: z.string().trim().default(""),
  sonnet: z.string().trim().default(""),
  haiku: z.string().trim().default("")
});

const claudeSettingsSchema = claudeInputSchema.extend({ intent: z.enum(["save", "remove"]) });

async function resolveClaudeInput(input: z.infer<typeof claudeInputSchema>) {
  const config = await loadAppConfig(input.slug).catch(() => null);
  if (!config) return "This project has no config.";
  const appRow = await upsertApp(config);
  const names = claudeSecretNames(input.slug);
  const saved = await getSecrets(appRow.id, [names.apiKey, names.gatewayKey]);
  const resolved = { appId: appRow.id, names }

  if (input.mode === "login") return { ...resolved, connection: { mode: "login" } as ClaudeConnection }
  if (input.mode === "api_key") {
    const apiKey = input.apiKey === savedSecretMask ? saved[names.apiKey] : input.apiKey;
    return apiKey ? { ...resolved, connection: { mode: "api_key", apiKey } as ClaudeConnection } : "Add an API key.";
  }

  const baseUrl = normalizeGatewayUrl(input.baseUrl);
  if (baseUrl === null) return "The gateway URL must be a full https URL, like https://llm-gateway.example.com.";
  if (!baseUrl) return "Add the gateway URL.";
  const key = input.gatewayKey === savedSecretMask ? saved[names.gatewayKey] : input.gatewayKey;
  if (!key) return "Add the gateway key.";
  const models = Object.fromEntries(modelChoices.flatMap((choice) => (input[choice] ? [[choice, input[choice]]] : [])));
  return { ...resolved, connection: { mode: "gateway", baseUrl, key, auth: input.auth, models } as ClaudeConnection }
}

export async function saveClaudeSettings(_prev: FormState, formData: FormData): Promise<FormState> {
  const parsed = claudeSettingsSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { error: "Couldn't read the Claude settings." };
  const { slug, intent } = parsed.data;

  if (intent === "remove") {
    const app = await findApp(slug);
    if (app) await deleteSecrets(app.id, Object.values(claudeSecretNames(slug)));
    revalidatePath(`/projects/${slug}/edit`);
    return {}
  }

  try {
    const resolved = await resolveClaudeInput(parsed.data);
    if (typeof resolved === "string") return { error: resolved };
    const { appId, names, connection } = resolved;
    if (connection.mode === "login") await saveSecrets(appId, { [names.mode]: "login" });
    if (connection.mode === "api_key") await saveSecrets(appId, { [names.mode]: "api_key", [names.apiKey]: connection.apiKey });
    if (connection.mode === "gateway") {
      const models = Object.fromEntries(Object.entries(connection.models).map(([choice, model]) => [names[choice as ModelChoice], model]));
      await saveSecrets(appId, { [names.mode]: "gateway", [names.baseUrl]: connection.baseUrl, [names.gatewayKey]: connection.key, [names.auth]: connection.auth, ...models });
      await deleteSecrets(appId, modelChoices.filter((choice) => !connection.models[choice]).map((choice) => names[choice]));
    }
  } catch (err) {
    return { error: err instanceof Error ? err.message : "Couldn't save the Claude settings." };
  }
  revalidatePath(`/projects/${slug}/edit`);
  return {}
}

export async function testClaudeConnection(request: ClaudeTestRequest): Promise<LoginCheckResult> {
  const parsed = claudeInputSchema.safeParse(request);
  if (!parsed.success) return { ok: false, message: "Couldn't read the Claude settings." };
  try {
    const resolved = await resolveClaudeInput(parsed.data);
    if (typeof resolved === "string") return { ok: false, message: resolved };
    const result = await checkClaude(resolved.connection);
    const seconds = Math.round((result.durationMs ?? 0) / 1000);
    return { ok: true, message: `Claude answered through ${claudeModeLabel(resolved.connection.mode)} in ${seconds}s${result.model ? ` using ${result.model}` : ""}.` };
  } catch (err) {
    const message = err instanceof Error ? err.message.replace(/^claude exited \d+: /, "") : "Couldn't reach Claude.";
    return { ok: false, message: truncate(message, 400).text };
  }
}

export async function testLogin(request: TestLoginRequest): Promise<LoginCheckResult> {
  const parsed = testLoginSchema.safeParse(request);
  if (!parsed.success) return { ok: false, message: parsed.error.issues[0].message };

  const input = parsed.data;
  const existing = input.slug ? await loadAppConfig(input.slug).catch(() => null) : null;
  const env = existing ? findEnvironment(existing, input.originalBranch) : null;
  const savedRole = input.originalRole ? existing?.roles[input.originalRole] : undefined;
  const savedLogin = savedRole && !("skip" in savedRole) ? savedRole : undefined;
  const names = existing && env && savedLogin && input.originalRole ? loginNames(existing.slug, env, input.originalRole) : null;
  const appRow = existing ? await findApp(existing.slug) : null;
  let saved: Record<string, string> = {}
  try {
    saved = appRow && existing ? await getSecrets(appRow.id, secretEnvNames(existing)) : {}
  } catch (err) {
    return { ok: false, message: err instanceof Error ? err.message : "Couldn't read the saved logins." };
  }

  const password = input.password === savedSecretMask ? names && saved[names.passwordEnv] : input.password;
  if (!password) return { ok: false, message: "No saved password for this role yet. Type one in to test it." };

  const savedBypass = env?.bypassSecretEnv ? saved[env.bypassSecretEnv] : undefined;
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

const addToSuiteSchema = z.object({
  caseId: z.uuid(),
  suiteCaseId: z.union([z.literal(""), z.uuid()]).default(""),
  mutates: z.literal("on").optional()
});

export async function addToSuite(_prev: FormState, formData: FormData): Promise<FormState> {
  const parsed = addToSuiteSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { error: "Couldn't read the form." };

  const failure = await addCaseToSuite(parsed.data.caseId, parsed.data.suiteCaseId || null, parsed.data.mutates === "on");
  if (failure) return { error: failure };
  revalidatePath("/", "layout");
  return {}
}

export async function addPassedToSuite(_prev: FormState, formData: FormData): Promise<FormState> {
  const parsed = runIdSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { error: "Pick a run." };

  const { error } = await addPassedCases(parsed.data.runId);
  revalidatePath("/", "layout");
  return error ? { error } : {}
}

const retireSchema = z.object({
  suiteCaseId: z.uuid(),
  commit: z.string().trim().min(1, "Give the commit where the behaviour stops.")
});

export async function retireTest(_prev: FormState, formData: FormData): Promise<FormState> {
  const parsed = retireSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { error: parsed.error.issues[0].message };

  const found = await getSuiteCase(parsed.data.suiteCaseId);
  if (!found) return { error: "This suite case no longer exists." };
  const config = await loadAppConfig(found.app.slug);
  const failure = await retireSuiteCase(found.suiteCase.id, config.repoPath, parsed.data.commit);
  if (failure) return { error: failure };
  revalidatePath("/", "layout");
  return {}
}

const restoreSchema = z.object({
  suiteCaseId: z.uuid()
});

export async function restoreTest(_prev: FormState, formData: FormData): Promise<FormState> {
  const parsed = restoreSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { error: "Pick a suite case." };
  await restoreSuiteCase(parsed.data.suiteCaseId);
  revalidatePath("/", "layout");
  return {}
}
