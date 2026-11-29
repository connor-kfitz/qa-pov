import type { z } from "zod";
import type { apps, artifacts, claudeCalls, depthEnum, projectSecrets, runs, scenarioEnum, suiteCases, suiteTests, testCases, testScopeEnum, testTypeEnum } from "@/db/schema";
import type { appConfigSchema, environmentSchema, loginNamesSchema, roleSchema } from "@/lib/app-config";

export type App = typeof apps.$inferSelect;
export type Run = typeof runs.$inferSelect;
export type TestCase = typeof testCases.$inferSelect;
export type Artifact = typeof artifacts.$inferSelect;
export type ClaudeCall = typeof claudeCalls.$inferSelect;
export type ProjectSecret = typeof projectSecrets.$inferSelect;
export type SuiteCase = typeof suiteCases.$inferSelect;
export type SuiteTest = typeof suiteTests.$inferSelect;

export type Scenario = (typeof scenarioEnum.enumValues)[number];
export type Depth = (typeof depthEnum.enumValues)[number];
export type TestType = (typeof testTypeEnum.enumValues)[number];
export type TestScope = (typeof testScopeEnum.enumValues)[number];
export type RunStatus = Run["status"];
export type RunScope = Pick<Run, "scenario" | "featureRef" | "environment">;
export type CaseStatus = TestCase["status"];
export type Verdict = NonNullable<TestCase["verdict"]>;
export type CaseCounts = Record<CaseStatus, number>;

export type ClaudeStep = "planning" | "writing" | "repairing";
export type GateStep = "planning" | "writing" | "running" | "repairing" | "saving";
export type ModelChoice = "opus" | "sonnet" | "haiku";
export type StepModels = Partial<Record<ClaudeStep, ModelChoice>>;

export type AppConfig = z.infer<typeof appConfigSchema>;
export type RoleConfig = z.infer<typeof roleSchema>;
export type LoginRoleConfig = Extract<RoleConfig, { loginUrl: string }>;
export type EnvironmentConfig = z.infer<typeof environmentSchema>;
export type LoginNames = z.infer<typeof loginNamesSchema>;

export interface TreeEnvironment {
  branch: string;
  parent?: string;
}

export type CriterionStatus = "tested" | "untested" | "not_in_diff" | "untestable";

export interface CriterionCoverage {
  criterion: string;
  status: CriterionStatus;
  caseIds: string[];
  note: string;
}

export interface PullRequestInfo {
  number: number;
  title: string;
  url: string;
  body: string;
  headRefName?: string;
}

export type ClaudeMode = "login" | "api_key" | "gateway";
export type GatewayAuth = "bearer" | "x-api-key";
export type GatewayModels = Partial<Record<ModelChoice, string>>;

export type ClaudeConnection =
  | { mode: "login" }
  | { mode: "api_key"; apiKey: string }
  | { mode: "gateway"; baseUrl: string; key: string; auth: GatewayAuth; models: GatewayModels };

export interface JiraConnection {
  baseUrl: string;
  email: string;
  token: string;
  projects: string[];
}

export interface JiraIssue {
  key: string;
  summary: string;
  url: string;
  description: string;
  acceptanceCriteria: string;
}

export interface Requirements {
  text: string;
  pullRequest: Pick<PullRequestInfo, "number" | "title" | "url"> | null;
  pasted: boolean;
  jiraKeys: string[];
  jiraIssues?: Pick<JiraIssue, "key" | "summary" | "url">[];
  notes: string[];
}

export type SuiteState = "runs" | "waiting" | "retired" | "read_only";

export interface SuiteCaseState {
  state: SuiteState;
  version: SuiteTest | null;
}

export interface SuiteSelection {
  selected: SuiteTest[];
  states: Map<string, SuiteCaseState>;
}

export interface LoginCheckInput {
  baseUrl: string;
  loginUrl: string;
  selectors?: LoginRoleConfig["selectors"];
  email: string;
  password: string;
  bypassSecret: string | null;
}

export interface LoginCheckResult {
  ok: boolean;
  message: string;
}
