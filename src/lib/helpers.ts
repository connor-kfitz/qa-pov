import { caseStatusEnum } from "@/db/schema";
import type { ZodType } from "zod";
import { testPlanSchema } from "@/lib/plan-schema";
import type { CaseDraft, CommitOption, DiffLine, EditedCase, NavBranch, NavLocation, NavRun, ProjectRun, RefSuggestion, RunCostSample, RunDraft, RunEstimate, RunGroup, StepCosts, StepState, SuiteCaseOption, ThemeChoice, ProjectSettingsTab, EnvironmentReadiness } from "@/types/dashboard.types";
import type { CriterionAnswer, PlanParseOptions, PlanParseResult, PlaywrightReport, ReportSuite, ReportedTest, SuiteCaseIdentity, TestPlan } from "@/types/runner.types";
import type { AppConfig, CaseCounts, ClaudeCall, ClaudeConnection, ClaudeMode, ClaudeStep, EnvironmentConfig, GateStep, GatewayAuth, LoginNames, ModelChoice, Run, RunScope, RunStatus, Scenario, StepModels, CriterionStatus, JiraConnection, JiraIssue, PullRequestInfo, SuiteCase, SuiteCaseState, SuiteSelection, SuiteState, SuiteTest, TestCase, TestScope, TestType, TreeEnvironment } from "@/types/shared.types";

export const runSteps = ["preparing", "planning", "writing", "running", "repairing", "saving"] as const satisfies RunStatus[];
export const smokeSteps = ["preparing", "running", "repairing", "saving"] as const satisfies RunStatus[];
export const claudeSteps = ["planning", "writing", "repairing"] as const satisfies ClaudeStep[];
export const gateSteps = ["planning", "writing", "running", "repairing", "saving"] as const satisfies GateStep[];
export const modelChoices = ["opus", "sonnet", "haiku"] as const satisfies ModelChoice[];
export const defaultStepModels: StepModels = { planning: "opus", writing: "sonnet", repairing: "opus" }
export const defaultMaxTests = 25;
export const testScopes = ["both", "ui", "api"] as const satisfies TestScope[];

const modelLabels: Record<ModelChoice, string> = {
  opus: "Opus",
  sonnet: "Sonnet",
  haiku: "Haiku"
}

const stepLabels: Record<(typeof runSteps)[number], string> = {
  preparing: "Prepare",
  planning: "Plan",
  writing: "Write",
  running: "Run",
  repairing: "Repair",
  saving: "Save"
}

const activeStatuses: RunStatus[] = ["queued", ...runSteps];

const testScopeLabels: Record<TestScope, string> = {
  both: "UI + API tests",
  ui: "UI tests",
  api: "API tests"
}

export const sidebarWidths = { min: 200, max: 480, initial: 256 }
export const sidebarWidthKey = "qa-pov:sidebar-width";
export const themeKey = "qa-pov:theme";
export const themeChangeEvent = "qa-pov:theme-change";
export const themeChoices = ["system", "light", "dark"] as const satisfies ThemeChoice[];
export const projectSettingsTabs = ["general", "roles", "environments", "gates"] as const satisfies ProjectSettingsTab[];
export const savedSecretMask = "••••••••";
export const newEnvironmentValue = "__new__";

const relativeFormat = new Intl.RelativeTimeFormat("en", { numeric: "auto" });
const dateTimeFormat = new Intl.DateTimeFormat("en", { dateStyle: "medium", timeStyle: "short" });
const shortDateFormat = new Intl.DateTimeFormat("en", { month: "short", day: "numeric" });
const usdFormat =new Intl.NumberFormat("en-CA", { style: "currency", currency: "USD" });

const relativeUnits: [Intl.RelativeTimeFormatUnit, number][] = [
  ["day", 86_400_000],
  ["hour", 3_600_000],
  ["minute", 60_000]
];

export function isActive(status: RunStatus) {
  return activeStatuses.includes(status);
}

export function emptyCounts(): CaseCounts {
  return Object.fromEntries(caseStatusEnum.enumValues.map((status) => [status, 0])) as CaseCounts;
}

export function countByStatus(cases: TestCase[]) {
  const counts = emptyCounts();
  for (const testCase of cases) counts[testCase.status] += 1;
  return counts;
}

export function stepLabel(step: RunStatus) {
  const known = runSteps.find((runStep) => runStep === step);
  return known ? stepLabels[known] : step;
}

export function modelLabel(model: ModelChoice | undefined) {
  return model ? modelLabels[model] : "CLI default";
}

export function stepModelsLabel(models: StepModels) {
  return claudeSteps.map((step) => `${stepLabel(step)} ${modelLabel(models[step])}`).join(" · ");
}

export function parseGates(values: unknown[]): GateStep[] {
  return gateSteps.filter((step) => values.includes(step));
}

export function gatesLabel(gates: GateStep[]) {
  return gates.length > 0 ? gates.map((step) => stepLabel(step)).join(", ") : "None";
}

export function pausedGate(run: Run) {
  return run.status === "paused" ? (gateSteps.find((step) => step === run.retryFrom) ?? null) : null;
}

export function caseDrafts(cases: TestCase[]): CaseDraft[] {
  return cases.map((testCase) => ({ key: testCase.id, id: testCase.id, title: testCase.title, role: testCase.role, kind: testCase.kind, type: testCase.type, mutates: testCase.mutates, suiteCaseId: testCase.suiteCaseId, steps: testCase.steps.join("\n"), expected: testCase.expected }));
}

export function draftToCase(draft: CaseDraft): EditedCase {
  return { ...(draft.id && { id: draft.id }), title: draft.title.trim(), role: draft.role, kind: draft.kind, type: draft.type, mutates: draft.mutates, suiteCaseId: draft.suiteCaseId, steps: splitSteps(draft.steps), expected: draft.expected.trim() }
}

const gatePrompts: Record<GateStep, string> = {
  planning: "Prepare finished. Check the env, the diff and the requirements below (edit or paste acceptance criteria), then continue to have Claude plan test cases.",
  writing: "Review the planned cases below. Edit, delete or add cases, then save and continue to write the tests.",
  running: "The tests are written. Look over the specs, then continue to run them.",
  repairing: "The tests ran. Check the failures, then continue to have Claude triage and repair them.",
  saving: "Repair finished. Continue to record the deployed commit and finish the run."
}

export function gatePrompt(gate: GateStep) {
  return gatePrompts[gate];
}

export function splitSteps(text: string) {
  return text
    .split(/\r?\n/)
    .map((line) => line.replace(/^\s*(?:\d+[.)]|[-*])\s+/, "").trim())
    .filter(Boolean);
}

export function primaryModel(modelUsage: unknown) {
  if (!modelUsage || typeof modelUsage !== "object") return undefined;
  const entries = Object.entries(modelUsage as Record<string, { costUSD?: number }>);
  entries.sort(([, a], [, b]) => (b.costUSD ?? 0) - (a.costUSD ?? 0));
  return entries[0]?.[0];
}

export function maxTestsLabel(maxTests: number | null) {
  return maxTests === null ? `${defaultMaxTests} (default)` : String(maxTests);
}

export function draftFromForm(form: FormData): Pick<RunDraft, "depth" | "maxTests" | "models"> {
  const maxTests = Number(form.get("maxTests"));
  const models: StepModels = {}
  for (const step of claudeSteps) {
    const choice = modelChoices.find((model) => model === form.get(step));
    if (choice) models[step] = choice;
  }
  return { depth: form.get("depth") === "base_edge" ? "base_edge" : "base", maxTests: Number.isInteger(maxTests) && maxTests > 0 ? maxTests : null, models }
}

export function estimateRun(samples: RunCostSample[], draft: RunDraft): RunEstimate {
  const sameProject = samples.filter((sample) => sample.app === draft.app);
  const pool = sameProject.length > 0 ? sameProject : samples;
  const similar = pool.filter((sample) => sample.scenario === draft.scenario && sample.depth === draft.depth);
  const cap = draft.maxTests ?? defaultMaxTests;
  const typical = similar.length > 0 ? Math.round(sumOf(similar, (sample) => sample.tests) / similar.length) : null;
  const tests = typical === null ? cap : Math.min(typical, cap);
  const basis = { tests, testsFromHistory: typical !== null, sampleRuns: pool.length, sameProject: sameProject.length > 0 }
  if (pool.length === 0) return { ...basis, costUsd: null, modelsMatched: false }

  let costUsd = 0;
  let modelsMatched = true;
  for (const step of claudeSteps) {
    const matching = pool.filter((sample) => sample.models[step] === draft.models[step]);
    if (matching.length === 0) modelsMatched = false;
    const runs = matching.length > 0 ? matching : pool;
    const stepCost = sumOf(runs, (sample) => sample.costs[step] ?? 0);
    costUsd += step === "planning" ? stepCost / runs.length : (stepCost / Math.max(1, sumOf(runs, (sample) => sample.tests))) * tests;
  }
  return { ...basis, costUsd, modelsMatched }
}

function sumOf<T>(items: T[], value: (item: T) => number) {
  return items.reduce((sum, item) => sum + value(item), 0);
}

export function totalCost(calls: ClaudeCall[]) {
  return calls.reduce((sum, call) => sum + (call.costUsd ?? 0), 0);
}

export function costByStep(calls: ClaudeCall[]) {
  const costs: StepCosts = {};
  for (const call of calls) costs[call.step] = (costs[call.step] ?? 0) + (call.costUsd ?? 0);
  return costs;
}

export function pluralize(count: number, noun: string) {
  return `${count} ${noun}${count === 1 ? "" : "s"}`;
}

export function parseDiff(diff: string): DiffLine[] {
  const lines = diff.replace(/\r\n/g, "\n").trimEnd().split("\n");
  const firstHunk = lines.findIndex((line) => line.startsWith("@@"));
  if (firstHunk === -1) return [];
  return lines
    .slice(firstHunk)
    .filter((line) => !line.startsWith("\\ No newline"))
    .map((line) => ({ kind: line.startsWith("@@") ? "hunk" : line.startsWith("+") ? "add" : line.startsWith("-") ? "remove" : "context", text: line }));
}

export function formatCost(usd: number) {
  if (usd > 0 && usd < 0.01) return `<${usdFormat.format(0.01)}`;
  return usdFormat.format(usd);
}

export function failedStep(run: Run) {
  const prefix = run.error?.split(":")[0];
  return runSteps.find((step) => step === prefix) ?? null;
}

const stoppedStatuses: RunStatus[] = ["failed", "blocked", "cancelled"];

export function isStopped(status: RunStatus) {
  return stoppedStatuses.includes(status);
}

export function stepsFor(scenario: Scenario): readonly RunStatus[] {
  return scenario === "smoke" ? smokeSteps : runSteps;
}

export function retrySteps(run: Run): RunStatus[] {
  if (!isStopped(run.status)) return [];
  const steps = stepsFor(run.scenario);
  const stopped = steps.findIndex((step) => step === failedStep(run));
  return stopped === -1 ? [...steps] : steps.slice(0, stopped + 1);
}

export function canRepairSmoke(run: Run, cases: TestCase[]) {
  return run.scenario === "smoke" && run.status === "done" && cases.some((testCase) => testCase.status === "failed");
}

export function stepStates(run: Run): StepState[] {
  const steps = stepsFor(run.scenario);
  if (run.status === "done") return steps.map(() => "done");

  const resumeAt = steps.findIndex((step) => step === run.retryFrom);
  if (run.status === "queued" && resumeAt !== -1) return steps.map((_, i) => (i < resumeAt ? "done" : "pending"));

  const pausedAt = steps.findIndex((step) => step === pausedGate(run));
  if (pausedAt !== -1) return steps.map((_, i) => (i < pausedAt ? "done" : i === pausedAt ? "paused" : "pending"));

  const current = steps.findIndex((step) => step === run.status);
  if (current !== -1) return steps.map((_, i) => (i < current ? "done" : i === current ? "current" : "pending"));

  const stopped = steps.findIndex((step) => step === failedStep(run));
  if (stopped === -1) return steps.map(() => "pending");
  const stoppedState = run.status === "blocked" || run.status === "cancelled" ? run.status : "failed";
  return steps.map((_, i) => (i < stopped ? "done" : i === stopped ? stoppedState : "pending"));
}

export function runGroupKey(run: RunScope) {
  return run.scenario === "feature" ? `feature:${run.featureRef}` : `${run.scenario}:${run.environment}`;
}

export function groupRuns(runs: ProjectRun[]) {
  const groups = new Map<string, RunGroup>();
  for (const projectRun of runs) {
    const { run } = projectRun;
    const key = runGroupKey(run);
    const group = groups.get(key) ?? { key, label: scenarioTitle(run), kind: run.scenario, runs: [] };
    group.runs.push(projectRun);
    groups.set(key, group);
  }
  return [...groups.values()];
}

export function buildNavBranches(runs: (NavRun & RunScope)[], environments: TreeEnvironment[], mainBranch: string) {
  const branches = new Map<string, NavBranch>();
  const branchNode = (name: string) => {
    const existing = branches.get(name);
    if (existing) return existing;
    const created: NavBranch = { name, runs: [], features: [], children: [], runCount: 0 }
    branches.set(name, created);
    return created;
  }

  for (const env of environments) branchNode(env.branch);
  for (const run of runs) {
    const branch = branchNode(run.environment ?? "default branch");
    const navRun = { id: run.id, status: run.status, createdAt: run.createdAt };
    if (run.scenario === "feature") {
      const featureName = run.featureRef ?? "Feature";
      const feature = branch.features.find((existing) => existing.name === featureName);
      if (feature) feature.runs.push(navRun);
      else branch.features.push({ name: featureName, runs: [navRun] });
    } else {
      branch.runs.push(navRun);
    }
  }

  const roots: NavBranch[] = [];
  for (const branch of branches.values()) {
    const env = environments.find((candidate) => candidate.branch === branch.name);
    const parent = env ? parentBranch(env, mainBranch) : null;
    const parentNode = parent ? branches.get(parent) : undefined;
    if (parentNode) parentNode.children.push(branch);
    else roots.push(branch);
  }

  const count = (branch: NavBranch): number => (branch.runCount = branch.runs.length + branch.features.reduce((sum, feature) => sum + feature.runs.length, 0) + branch.children.reduce((sum, child) => sum + count(child), 0));
  roots.forEach(count);
  return roots;
}

export function navBranchHolds(branch: NavBranch, runId: string | null): boolean {
  if (!runId) return false;
  return [...branch.runs, ...branch.features.flatMap((feature) => feature.runs)].some((run) => run.id === runId) || branch.children.some((child) => navBranchHolds(child, runId));
}

export function clampSidebarWidth(width: number) {
  return Math.round(Math.min(sidebarWidths.max, Math.max(sidebarWidths.min, width)));
}

export function sidebarWidthScript() {
  const { min, max } = sidebarWidths;
  return `try{var w=Number(localStorage.getItem(${JSON.stringify(sidebarWidthKey)}));if(w>=${min}&&w<=${max})document.documentElement.style.setProperty("--sidebar-width",w+"px")}catch(e){}`;
}

export function themeScript() {
  return `(function(){var r=document.documentElement,m=matchMedia("(prefers-color-scheme: dark)");function a(){var p=null;try{p=localStorage.getItem(${JSON.stringify(themeKey)})}catch(e){}r.dataset.theme=p==="light"||p==="dark"?p:m.matches?"dark":"light"}a();m.addEventListener("change",a);addEventListener("storage",a);addEventListener(${JSON.stringify(themeChangeEvent)},a)})()`;
}

const settingsTabLabels: Record<ProjectSettingsTab, string> = {
  general: "General",
  roles: "Roles",
  environments: "Environments",
  gates: "Review gates"
}

export function settingsTabLabel(tab: ProjectSettingsTab) {
  return settingsTabLabels[tab];
}

const readinessLabels: Record<EnvironmentReadiness, string> = {
  ready: "Ready to run",
  url: "Needs a live URL",
  logins: "Missing logins"
}

export function environmentReadiness(hasUrl: boolean, savedLogins: number, totalLogins: number, copiesLogins: boolean): EnvironmentReadiness {
  if (!hasUrl) return "url";
  if (!copiesLogins && savedLogins < totalLogins) return "logins";
  return "ready";
}

export function readinessLabel(readiness: EnvironmentReadiness) {
  return readinessLabels[readiness];
}

export function formatShortDate(iso: string) {
  return shortDateFormat.format(new Date(iso));
}

export function commitRange(sha: string) {
  return `${sha}~1..${sha}`;
}

export function refSuggestions(query: string, branches: string[], commits: CommitOption[], exclude: string[], limit = 8): RefSuggestion[] {
  const needle = query.trim().toLowerCase();
  const matchingBranches = branches.filter((branch) => !exclude.includes(branch) && branch.toLowerCase().includes(needle)).slice(0, limit);
  const matchingCommits = commits.filter((commit) => !needle || commitRange(commit.sha).toLowerCase().includes(needle) || commit.subject.toLowerCase().includes(needle)).slice(0, limit);
  return [
    ...matchingBranches.map((name) => ({ kind: "branch" as const, value: name, name })),
    ...matchingCommits.map((commit) => ({ kind: "commit" as const, value: commitRange(commit.sha), commit }))
  ];
}

export function navLocation(pathname: string): NavLocation {
  const [, section, slug, child, runId] = pathname.split("/");
  if (section !== "projects" || !slug || slug === "new") return { slug: null, runId: null };
  return { slug, runId: child === "runs" && runId ? runId : null }
}

export function stripStepPrefix(error: string) {
  return error.replace(/^\w+:\s*/, "");
}

export function emptyRunMessage(run: Run) {
  if (isActive(run.status)) return "Test cases appear once the plan step finishes.";
  if (run.error) return stripStepPrefix(run.error);
  return "No test cases.";
}

export function deployedCommitLabel(run: Run) {
  if (!run.deployedCommitStart) return null;
  const start = shortSha(run.deployedCommitStart);
  const end = run.deployedCommitEnd ? shortSha(run.deployedCommitEnd) : null;
  return end && end !== start ? `${start} → ${end}` : start;
}

export function entireBranchLabel(run: RunScope) {
  return run.environment ? `Entire branch · ${run.environment}` : "Entire branch";
}

export function smokeLabel(run: RunScope) {
  return run.environment ? `Smoke · ${run.environment}` : "Smoke";
}

export function scenarioTitle(run: RunScope) {
  if (run.scenario === "feature") return run.featureRef ?? "Feature";
  return run.scenario === "smoke" ? smokeLabel(run) : entireBranchLabel(run);
}

export function scenarioDetail(run: Run) {
  if (run.scenario === "feature") return run.environment ? `Feature on ${run.environment}` : "Feature";
  if (run.scenario === "smoke") return run.environment ? `Replays the ${run.environment} suite` : "Replays the suite";
  return entireBranchLabel(run);
}

export function testScopeLabel(scope: TestScope) {
  return testScopeLabels[scope];
}

const testScopeDetails: Record<TestScope, [string, string]> = {
  both: ["Plan picks per case: browser tests for pages and flows, API tests for endpoints.", "Replays every suite test."],
  ui: ["Browser tests only.", "Replays only the browser tests."],
  api: ["Tests that call the app's HTTP endpoints. No browser.", "Replays only the API tests."]
}

export function testScopeDetail(scope: TestScope, scenario: Scenario) {
  return testScopeDetails[scope][scenario === "smoke" ? 1 : 0];
}

export function testTypeLabel(type: TestType) {
  return type === "api" ? "API test" : "UI test";
}

export function inTestScope(scope: TestScope, type: TestType) {
  return scope === "both" || scope === type;
}

export function depthLabel(depth: Run["depth"]) {
  return depth === "base" ? "Base cases" : "Base + edge cases";
}

export function runDuration(run: Run, now: number) {
  if (!run.startedAt) return null;
  const end = run.finishedAt?.getTime() ?? now;
  return formatDuration(end - run.startedAt.getTime());
}

export function formatRelative(date: Date, now: number) {
  const diff = date.getTime() - now;
  for (const [unit, ms] of relativeUnits) {
    if (Math.abs(diff) >= ms) return relativeFormat.format(Math.round(diff / ms), unit);
  }
  return "just now";
}

export function formatDateTime(date: Date) {
  return dateTimeFormat.format(date);
}

export function formatDuration(ms: number) {
  if (ms < 1000) return "<1s";
  const seconds = Math.round(ms / 1000);
  if (seconds < 60) return `${seconds}s`;
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${minutes}m ${seconds % 60}s`;
  return `${Math.floor(minutes / 60)}h ${minutes % 60}m`;
}

export function shortId(id: string) {
  return id.slice(0, 8);
}

export function shortSha(sha: string) {
  return sha.slice(0, 7);
}

export function slugify(text: string) {
  return text
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, "-")
    .slice(0, 60)
    .replace(/^-+|-+$/g, "");
}

function envName(...parts: string[]) {
  return parts.join("_").toUpperCase().replace(/[^A-Z0-9]+/g, "_");
}

export function defaultLoginNames(slug: string, branch: string, role: string): LoginNames {
  const prefix = envName(slug, branch, role);
  return { emailEnv: `${prefix}_EMAIL`, passwordEnv: `${prefix}_PASSWORD` }
}

export function loginNames(slug: string, env: Pick<EnvironmentConfig, "branch" | "logins">, role: string): LoginNames {
  return env.logins[role] ?? defaultLoginNames(slug, env.branch, role);
}

export function loginRoles(config: Pick<AppConfig, "roles">) {
  return Object.entries(config.roles).flatMap(([name, role]) => ("skip" in role ? [] : [name]));
}

export function environmentSecretNames(config: AppConfig, env: EnvironmentConfig) {
  const logins = loginRoles(config).flatMap((role) => {
    const names = loginNames(config.slug, env, role);
    return [names.emailEnv, names.passwordEnv];
  });
  return env.bypassSecretEnv ? [...logins, env.bypassSecretEnv] : logins;
}

export function secretEnvNames(config: AppConfig) {
  return [...new Set([...config.environments.flatMap((env) => environmentSecretNames(config, env)), ...Object.values(jiraSecretNames(config.slug)), ...Object.values(claudeSecretNames(config.slug))])];
}

export const claudeModes = ["login", "api_key", "gateway"] as const satisfies ClaudeMode[];
export const gatewayAuths = ["bearer", "x-api-key"] as const satisfies GatewayAuth[];

export const claudeCredentialEnvNames = ["ANTHROPIC_API_KEY", "ANTHROPIC_AUTH_TOKEN", "ANTHROPIC_BASE_URL", "ANTHROPIC_CUSTOM_HEADERS", "ANTHROPIC_DEFAULT_OPUS_MODEL", "ANTHROPIC_DEFAULT_SONNET_MODEL", "ANTHROPIC_DEFAULT_HAIKU_MODEL"];

const gatewayModelEnvNames: Record<ModelChoice, string> = {
  opus: "ANTHROPIC_DEFAULT_OPUS_MODEL",
  sonnet: "ANTHROPIC_DEFAULT_SONNET_MODEL",
  haiku: "ANTHROPIC_DEFAULT_HAIKU_MODEL"
}

const claudeModeLabels: Record<ClaudeMode, string> = {
  login: "Claude login",
  api_key: "API key",
  gateway: "Company gateway"
}

export function claudeModeLabel(mode: ClaudeMode) {
  return claudeModeLabels[mode];
}

export function claudeSecretNames(slug: string) {
  return {
    mode: envName(slug, "claude_mode"),
    apiKey: envName(slug, "claude_api_key"),
    baseUrl: envName(slug, "claude_gateway_url"),
    gatewayKey: envName(slug, "claude_gateway_key"),
    auth: envName(slug, "claude_gateway_auth"),
    opus: envName(slug, "claude_gateway_opus"),
    sonnet: envName(slug, "claude_gateway_sonnet"),
    haiku: envName(slug, "claude_gateway_haiku")
  }
}

export function claudeConnection(slug: string, secrets: Record<string, string | undefined>): ClaudeConnection {
  const names = claudeSecretNames(slug);
  const mode = secrets[names.mode];
  const apiKey = secrets[names.apiKey];
  const baseUrl = secrets[names.baseUrl];
  const key = secrets[names.gatewayKey];
  if (mode === "api_key" && apiKey) return { mode, apiKey }
  if (mode === "gateway" && baseUrl && key) {
    const models = Object.fromEntries(modelChoices.flatMap((choice) => (secrets[names[choice]] ? [[choice, secrets[names[choice]]!]] : [])));
    return { mode, baseUrl, key, auth: secrets[names.auth] === "x-api-key" ? "x-api-key" : "bearer", models }
  }
  return { mode: "login" }
}

export function claudeConnectionEnv(connection: ClaudeConnection): Record<string, string> {
  if (connection.mode === "api_key") return { ANTHROPIC_API_KEY: connection.apiKey }
  if (connection.mode === "login") return {}
  const models = Object.fromEntries(Object.entries(connection.models).map(([choice, model]) => [gatewayModelEnvNames[choice as ModelChoice], model]));
  const credential: Record<string, string> = connection.auth === "bearer" ? { ANTHROPIC_AUTH_TOKEN: connection.key } : { ANTHROPIC_API_KEY: connection.key }
  return { ANTHROPIC_BASE_URL: connection.baseUrl, ...credential, ...models }
}

export function normalizeGatewayUrl(value: string) {
  const trimmed = value.trim().replace(/\/+$/, "").replace(/\/v1$/, "");
  if (!trimmed) return "";
  try {
    const url = new URL(trimmed);
    const local = ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname);
    return url.protocol === "https:" || (url.protocol === "http:" && local) ? trimmed : null;
  } catch {
    return null;
  }
}

export function jiraSecretNames(slug: string) {
  return { baseUrl: envName(slug, "jira_url"), email: envName(slug, "jira_email"), token: envName(slug, "jira_token"), projects: envName(slug, "jira_projects") }
}

export function jiraConnection(slug: string, secrets: Record<string, string | undefined>): JiraConnection | null {
  const names = jiraSecretNames(slug);
  const baseUrl = secrets[names.baseUrl];
  const token = secrets[names.token];
  return baseUrl && token ? { baseUrl, email: secrets[names.email] ?? "", token, projects: parseJiraProjects(secrets[names.projects] ?? "") ?? [] } : null;
}

export function parseJiraProjects(value: string) {
  const keys = [...new Set(value.toUpperCase().split(/[\s,]+/).filter(Boolean))];
  return keys.every((key) => /^[A-Z][A-Z0-9_]+$/.test(key)) ? keys : null;
}

export function inJiraProjects(keys: string[], projects: string[]) {
  return projects.length === 0 ? keys : keys.filter((key) => projects.includes(key.slice(0, key.lastIndexOf("-"))));
}

export function normalizeJiraUrl(value: string) {
  const trimmed = value.trim().replace(/\/+$/, "");
  if (!trimmed) return "";
  const withScheme = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
  return URL.canParse(withScheme) ? new URL(withScheme).origin : null;
}

function adfText(node: unknown): string {
  if (!node || typeof node !== "object") return "";
  const { type, text, content } = node as { type?: string; text?: string; content?: unknown[] };
  if (type === "text") return text ?? "";
  if (type === "hardBreak") return "\n";
  const inner = (content ?? []).map(adfText);
  if (type === "listItem") return `- ${inner.join("").trim()}\n`;
  if (type === "paragraph" || type === "heading") return `${inner.join("")}\n`;
  if (type === "bulletList" || type === "orderedList") return `${inner.join("")}\n`;
  return inner.join(type === "doc" ? "\n" : "");
}

function criteriaHeading(line: string) {
  const plain = line.replace(/^\s*(?:h[1-6]\.|#{1,6})\s*/i, "").replace(/\*/g, "").trim();
  return plain.match(/^acceptance criteria\s*(?::\s*(.*))?$/i);
}

function sectionHeading(line: string) {
  return /^\s*h[1-6]\.\s+\S/i.test(line) || /^\s*\*[^*\s][^*]*\*\s*:?\s*$/.test(line) || /^[A-Z][A-Za-z /]{2,40}:\s*$/.test(line);
}

export function splitDescriptionCriteria(description: string) {
  const lines = description.split("\n");
  const start = lines.findIndex((line) => criteriaHeading(line));
  if (start === -1) return { description, criteria: "" };
  const after = lines.findIndex((line, i) => i > start && sectionHeading(line));
  const end = after === -1 ? lines.length : after;
  const inline = criteriaHeading(lines[start])?.[1]?.trim() ?? "";
  return {
    description: [...lines.slice(0, start), ...lines.slice(end)].join("\n").replace(/\n{3,}/g, "\n\n").trim(),
    criteria: [inline, ...lines.slice(start + 1, end)].join("\n").trim()
  }
}

export function jiraFieldText(value: unknown): string {
  if (value === null || value === undefined) return "";
  if (typeof value === "string") return value.trim();
  if (Array.isArray(value)) return value.map(jiraFieldText).filter(Boolean).join("\n");
  if (typeof value === "object" && "type" in value) return adfText(value).replace(/\n{3,}/g, "\n\n").trim();
  if (typeof value === "object" && "value" in value) return jiraFieldText((value as { value: unknown }).value);
  return "";
}

export function bypassSecretEnvName(slug: string, branch: string) {
  return envName(slug, branch, "bypass_secret");
}

export function environmentDir(branch: string) {
  return branch.replace(/[^A-Za-z0-9._-]+/g, "-");
}

export function mainEnvironment(config: AppConfig) {
  return config.environments.find((env) => env.branch === config.mainBranch) ?? config.environments[0];
}

export function findEnvironment(config: AppConfig, branch: string | null) {
  return config.environments.find((env) => env.branch === branch) ?? null;
}

export function primaryUrl(config: AppConfig) {
  return mainEnvironment(config).baseUrl ?? config.environments.find((env) => env.baseUrl)?.baseUrl ?? "";
}

export function defaultFeatureParent(config: AppConfig) {
  return config.environments.at(-1)?.branch ?? config.mainBranch;
}

export function featureHeadRef(featureRef: string) {
  return featureRef.includes("..") ? (featureRef.split(/\.{2,3}/).at(-1) ?? featureRef) : featureRef;
}

export function parentBranch(env: TreeEnvironment, mainBranch: string) {
  return env.branch === mainBranch ? null : (env.parent ?? mainBranch);
}

export function environmentTreeProblem(environments: TreeEnvironment[], mainBranch: string) {
  const branches = new Set(environments.map((env) => env.branch));
  for (const env of environments) {
    if (env.branch === mainBranch && env.parent) return "The main environment can't have a parent.";
    const parent = parentBranch(env, mainBranch);
    if (parent === env.branch) return `${env.branch} can't be its own parent.`;
    if (parent && !branches.has(parent)) return `The parent of ${env.branch} (${parent}) isn't an environment.`;
  }
  const depths = environmentDepths(environments, mainBranch);
  const looped = environments.find((env) => !depths.has(env.branch));
  return looped ? `${looped.branch} and its parents loop back on each other, so it never reaches ${mainBranch}.` : null;
}

export function environmentDepths(environments: TreeEnvironment[], mainBranch: string) {
  const depths = new Map<string, number>();
  for (const env of environments) {
    let current: TreeEnvironment | undefined = env;
    let depth = 0;
    while (current && current.branch !== mainBranch && depth <= environments.length) {
      const parent = parentBranch(current, mainBranch);
      current = environments.find((candidate) => candidate.branch === parent);
      depth += 1;
    }
    if (current?.branch === mainBranch) depths.set(env.branch, depth);
  }
  return depths;
}

export function environmentDescendants(environments: TreeEnvironment[], mainBranch: string, branch: string) {
  const found = new Set<string>();
  let frontier = [branch];
  while (frontier.length > 0) {
    const children = environments.filter((env) => frontier.includes(parentBranch(env, mainBranch) ?? "") && !found.has(env.branch)).map((env) => env.branch);
    for (const child of children) found.add(child);
    frontier = children;
  }
  return found;
}

export function pickParent(distances: { branch: string; commits: number }[], depths: Map<string, number>) {
  const depth = (branch: string) => depths.get(branch) ?? -1;
  const sorted = [...distances].sort((a, b) => a.commits - b.commits || depth(b.branch) - depth(a.branch));
  return sorted[0]?.branch ?? null;
}

export function suiteCaseKey(number: number) {
  return `S${number}`;
}

export function latestVersion(versions: SuiteTest[]) {
  return versions.reduce<SuiteTest | null>((latest, version) => (!latest || version.version > latest.version ? version : latest), null);
}

export function suiteCaseOptions(cases: SuiteCase[], versions: SuiteTest[]): SuiteCaseOption[] {
  return cases.flatMap((suiteCase) => {
    const latest = latestVersion(versions.filter((version) => version.caseId === suiteCase.id));
    return latest ? [{ id: suiteCase.id, number: suiteCase.number, key: suiteCaseKey(suiteCase.number), title: latest.title, role: latest.role, type: latest.type, retiredAtCommit: suiteCase.retiredAtCommit }] : [];
  });
}

export function outageSuspected(failed: number, ran: number) {
  return ran > 0 && failed / ran > 0.5;
}

export function suiteEnvironmentHref(slug: string, branch: string) {
  return `/projects/${slug}/suite?env=${encodeURIComponent(branch)}`;
}

export function smokeRunBlocker(env: { branch: string; baseUrl: string | null; runs: number }) {
  if (!env.baseUrl) return `${env.branch} has no URL yet`;
  return env.runs === 0 ? `No suite cases apply to ${env.branch} yet` : null;
}

export function suiteCaseOptionLabel(option: SuiteCaseOption) {
  return `${option.key} · ${option.title}${option.retiredAtCommit ? " (retired)" : ""}`;
}

function caseState(suiteCase: SuiteCase, current: SuiteTest | null, reachable: Set<string>, readOnly: boolean): SuiteState {
  if (!current) return "waiting";
  if (suiteCase.retiredAtCommit && reachable.has(suiteCase.retiredAtCommit)) return "retired";
  if (readOnly && current.mutates) return "read_only";
  return "runs";
}

export function selectSuite(cases: SuiteCase[], versions: SuiteTest[], reachable: Set<string>, readOnly: boolean): SuiteSelection {
  const states = new Map<string, SuiteCaseState>();
  const selected: SuiteTest[] = [];

  for (const suiteCase of cases) {
    const current = latestVersion(versions.filter((version) => version.caseId === suiteCase.id && reachable.has(version.sourceCommit)));
    const state = caseState(suiteCase, current, reachable, readOnly);
    states.set(suiteCase.id, { state, version: current });
    if (state === "runs" && current) selected.push(current);
  }
  return { selected, states }
}

const suiteStateLabels: Record<SuiteState, string> = {
  runs: "Runs",
  waiting: "Not merged",
  retired: "Retired",
  read_only: "Skipped (read-only)"
}

export function suiteStateLabel(state: SuiteState) {
  return suiteStateLabels[state];
}

export function specFileName(index: number, title: string, role: string, type: TestType) {
  return `${String(index + 1).padStart(2, "0")}-${slugify(title).slice(0, 50)}${type === "api" ? ".api" : ""}.${role}.spec.ts`;
}

export function playwrightProject(role: string, type: TestType) {
  return type === "api" ? `${role}-api` : role;
}

export function navLinkClass(active: boolean) {
  return `flex min-w-0 items-center gap-2.5 rounded-md px-2.5 py-1.5 text-sm whitespace-nowrap ${active ? "bg-hover font-medium text-foreground" : "text-muted hover:bg-hover hover:text-foreground"}`;
}

export function extractJson(text: string): unknown {
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/);
  const body = fenced ? fenced[1] : text;
  const start = body.search(/[[{]/);
  if (start === -1) throw new Error("No JSON found in Claude's answer");
  return JSON.parse(body.slice(start));
}

export function truncate(text: string, maxChars: number) {
  return text.length <= maxChars ? { text, truncated: false } : { text: text.slice(0, maxChars), truncated: true }
}

export function parsePlan(answer: string, { roles, depth, scope, readOnly, suiteCases = new Map(), needsCriteria = false }: PlanParseOptions): PlanParseResult {
  let json: unknown;
  try {
    json = extractJson(answer);
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) }
  }

  const parsed = testPlanSchema.safeParse(json);
  if (!parsed.success) return { ok: false, error: parsed.error.issues.map((issue) => `${issue.path.join(".")}: ${issue.message}`).join("; ") }

  const unknownRoles = [...new Set(parsed.data.cases.map((testCase) => testCase.role).filter((role) => !roles.includes(role)))];
  if (unknownRoles.length > 0) return { ok: false, error: `Unknown role(s) ${unknownRoles.join(", ")}; use one of ${roles.join(", ")}` }

  const suiteError = checkSuiteKeys(parsed.data.cases, suiteCases);
  if (suiteError) return { ok: false, error: suiteError }

  const criteriaError = checkCriteria(parsed.data.criteria, parsed.data.cases.length, needsCriteria);
  if (criteriaError) return { ok: false, error: criteriaError }

  const inScope = parsed.data.cases.filter((testCase) => inTestScope(scope, testCase.type));
  if (inScope.length === 0) return { ok: false, error: `The plan has no ${testScopeLabel(scope)}; this run only takes cases with "type": "${scope}"` }
  const byDepth = depth === "base" ? inScope.filter((testCase) => testCase.kind === "base") : inScope;
  const cases = readOnly ? byDepth.filter((testCase) => !testCase.mutates) : byDepth;
  if (cases.length === 0) return { ok: false, error: readOnly ? "The plan has no read-only cases; this environment can't run tests that change data" : "The plan has no usable cases" }
  const kept = cases.map((testCase) => parsed.data.cases.indexOf(testCase) + 1);
  return { ok: true, plan: { cases, criteria: keepCriteriaCases(parsed.data.criteria, kept) }, droppedOutOfScope: parsed.data.cases.length - inScope.length, droppedEdgeCases: inScope.length - byDepth.length, droppedMutating: byDepth.length - cases.length }
}

function checkCriteria(criteria: CriterionAnswer[], caseCount: number, needed: boolean) {
  if (needed && criteria.length === 0) return `"criteria" is empty; list each acceptance criterion from the requirements with its status`;
  const outOfRange = criteria.find((criterion) => criterion.cases.some((number) => number > caseCount));
  if (outOfRange) return `"${outOfRange.criterion}" points at case numbers past the ${caseCount} planned; number cases from 1 in the order of "cases"`;
  const missingCases = criteria.find((criterion) => criterion.status === "tested" && criterion.cases.length === 0);
  return missingCases ? `"${missingCases.criterion}" is "tested" but lists no cases; list the cases that check it, or use "untested"` : null;
}

export function keepCriteriaCases(criteria: CriterionAnswer[], kept: number[]): CriterionAnswer[] {
  return criteria.map((criterion) => {
    const cases = criterion.cases.flatMap((number) => {
      const position = kept.indexOf(number);
      return position === -1 ? [] : [position + 1];
    });
    const lost = criterion.status === "tested" && cases.length === 0;
    return { ...criterion, cases, status: lost ? "untested" : criterion.status, note: lost ? "Its planned case was dropped by the depth, read-only rule or test cap." : criterion.note }
  });
}

const criterionStatusLabels: Record<CriterionStatus, string> = {
  tested: "Tested",
  untested: "Not tested",
  not_in_diff: "Not in the diff",
  untestable: "Can't test in the browser"
}

export function criterionStatusLabel(status: CriterionStatus) {
  return criterionStatusLabels[status];
}

export function criterionSummary(statuses: CriterionStatus[]) {
  return (Object.keys(criterionStatusLabels) as CriterionStatus[]).flatMap((status) => {
    const total = statuses.filter((candidate) => candidate === status).length;
    return total > 0 ? [`${total} ${criterionStatusLabels[status].toLowerCase()}`] : [];
  }).join(", ");
}

export function jiraKeys(text: string) {
  return [...new Set(text.match(/\b[A-Z][A-Z0-9]+-\d+\b/g) ?? [])];
}

const maxRequirementChars = 20_000;

export function buildRequirementsText(pullRequest: PullRequestInfo | null, pasted: string | null, issues: JiraIssue[] = []) {
  const sections = [
    ...issues.map((issue) => [`## Jira ${issue.key}: ${issue.summary}`, issue.description || "(no description)", issue.acceptanceCriteria ? `### Acceptance criteria\n\n${issue.acceptanceCriteria}` : null].filter(Boolean).join("\n\n")),
    pullRequest ? `## PR #${pullRequest.number}: ${pullRequest.title}\n\n${pullRequest.body.trim() || "(no description)"}` : null,
    pasted?.trim() ? `## Acceptance criteria\n\n${pasted.trim()}` : null
  ].filter(Boolean);
  return truncate(sections.join("\n\n"), maxRequirementChars).text;
}

function checkSuiteKeys(cases: TestPlan["cases"], suiteCases: Map<string, SuiteCaseIdentity>) {
  const linked = cases.filter((testCase) => testCase.suiteCase);
  const unknown = [...new Set(linked.map((testCase) => testCase.suiteCase!).filter((key) => !suiteCases.has(key)))];
  if (unknown.length > 0) return `Unknown suite case key(s) ${unknown.join(", ")}; use a key from the suite list or leave "suiteCase" out`;

  const wrongRole = linked.find((testCase) => suiteCases.get(testCase.suiteCase!)!.role !== testCase.role);
  if (wrongRole) return `"${wrongRole.title}" updates ${wrongRole.suiteCase}, which runs as ${suiteCases.get(wrongRole.suiteCase!)!.role}; keep that role or leave "suiteCase" out`;

  const wrongType = linked.find((testCase) => suiteCases.get(testCase.suiteCase!)!.type !== testCase.type);
  if (wrongType) return `"${wrongType.title}" updates ${wrongType.suiteCase}, which is a ${testTypeLabel(suiteCases.get(wrongType.suiteCase!)!.type)}; keep its "type" or leave "suiteCase" out`;

  const keys = linked.map((testCase) => testCase.suiteCase!);
  const repeated = keys.find((key, i) => keys.indexOf(key) !== i);
  return repeated ? `More than one case updates ${repeated}; each suite case gets at most one` : null;
}

export function stripAnsi(text: string) {
  return text.replace(/\u001b\[[0-9;?]*[A-Za-z]/g, "");
}

const reportStatuses: Record<string, ReportedTest["status"]> = {
  expected: "passed",
  unexpected: "failed",
  flaky: "flaky",
  skipped: "skipped"
}

export function flattenReport(report: PlaywrightReport): ReportedTest[] {
  const walk = (suite: ReportSuite): ReportedTest[] => [
    ...(suite.specs ?? []).flatMap((spec) =>
      spec.tests.map((test) => {
        const last = test.results.at(-1);
        const failure = test.results.find((result) => result.error?.message)?.error?.message ?? null;
        return {
          file: spec.file,
          title: spec.title,
          project: test.projectName,
          status: reportStatuses[test.status] ?? "failed",
          durationMs: last?.duration ?? 0,
          error: failure ? stripAnsi(failure) : null,
          attachments: (last?.attachments ?? []).flatMap((attachment) => (attachment.path ? [{ name: attachment.name, path: attachment.path }] : []))
        }
      })
    ),
    ...(suite.suites ?? []).flatMap(walk)
  ];
  return report.suites.flatMap(walk);
}

export function toPosix(file: string) {
  return file.split(/[\/]/).join("/");
}

export function parseByteRange(header: string, size: number) {
  const match = /^bytes=(\d*)-(\d*)$/.exec(header.trim());
  if (!match || (!match[1] && !match[2])) return null;
  const start = match[1] ? Number(match[1]) : Math.max(0, size - Number(match[2]));
  const end = match[1] && match[2] ? Math.min(Number(match[2]), size - 1) : size - 1;
  return start <= end ? { start, end } : null;
}

export function parseAnswer<T>(answer: string, answerSchema: ZodType<T>): T | null {
  try {
    const parsed = answerSchema.safeParse(extractJson(answer));
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

export function todo(what: string): never {
  throw new Error(`not implemented yet: ${what}`);
}
