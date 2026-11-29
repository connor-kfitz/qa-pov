import type { z } from "zod";
import type { criterionAnswerSchema, plannedCaseSchema, playwrightReportSchema, repairReportSchema, repairVerdictSchema, reportSpecSchema, testPlanSchema, writeReportSchema } from "@/lib/plan-schema";
import type { AppConfig, ClaudeConnection, Depth, EnvironmentConfig, Run, RunStatus, Scenario, TestScope, TestType } from "@/types/shared.types";

export interface ClaudeOptions {
  cwd?: string;
  mcpConfig?: string;
  permissionMode?: "acceptEdits" | "dontAsk";
  addDirs?: string[];
  env?: Record<string, string>;
  allowedTools?: string[];
  tools?: string[];
  timeoutMs?: number;
  model?: string;
  connection?: ClaudeConnection;
}

export interface ClaudeUsage {
  costUsd?: number;
  durationMs?: number;
  turns?: number;
  model?: string;
}

export interface ClaudeResult extends ClaudeUsage {
  text: string;
}

export interface ClaudeCallTag {
  runId: string;
  step: RunStatus;
  label: string;
}

export type PlannedCase = z.infer<typeof plannedCaseSchema>;
export type TestPlan = z.infer<typeof testPlanSchema>;
export type CriterionAnswer = z.infer<typeof criterionAnswerSchema>;

export interface PlanParseOptions {
  roles: string[];
  depth: Depth;
  scope: TestScope;
  readOnly: boolean;
  suiteCases?: Map<string, SuiteCaseIdentity>;
  needsCriteria?: boolean;
}
export type RepairVerdict = z.infer<typeof repairVerdictSchema>;
export type WriteReport = z.infer<typeof writeReportSchema>;
export type RepairReport = z.infer<typeof repairReportSchema>;
export type PlaywrightReport = z.infer<typeof playwrightReportSchema>;
export type ReportSpec = z.infer<typeof reportSpecSchema>;

export interface ReportSuite {
  specs?: ReportSpec[];
  suites?: ReportSuite[];
}

export interface ReportedTest {
  file: string;
  title: string;
  project: string;
  status: "passed" | "failed" | "flaky" | "skipped";
  durationMs: number;
  error: string | null;
  attachments: { name: string; path: string }[];
}

export interface ResolvedRef {
  label: string;
  sha: string;
}

export interface RunContext {
  runId: string;
  scenario: Scenario;
  codeDir: string;
  head: ResolvedRef;
  base: ResolvedRef | null;
  changedFiles: string[];
  diffStat: string;
  diff: string;
  diffTruncated: boolean;
}

export interface StepInput {
  run: Run;
  app: AppConfig;
  env: EnvironmentConfig;
  baseUrl: string;
  runDir: string;
  secrets: Record<string, string>;
  claude: ClaudeConnection;
}

export interface SuiteCaseIdentity {
  role: string;
  type: TestType;
}

export interface SuitePromptCase {
  key: string;
  title: string;
  role: string;
  type: TestType;
  mutates: boolean;
  steps: string[];
  expected: string;
}

export interface PromptTarget {
  baseUrl: string;
  branch: string;
  readOnly: boolean;
}

export type PlanParseResult = { ok: true; plan: TestPlan; droppedEdgeCases: number; droppedMutating: number; droppedOutOfScope: number } | { ok: false; error: string };

export interface SpecTarget {
  caseId: string;
  file: string;
  title: string;
  role: string;
  kind: string;
  type: TestType;
  steps: string[];
  expected: string;
}

export interface RepairTarget extends SpecTarget {
  error: string;
  evidence: string[];
}
