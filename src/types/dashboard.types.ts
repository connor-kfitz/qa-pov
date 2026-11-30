import type { ReactNode } from "react";
import type { z } from "zod";
import type { editedCaseSchema } from "@/lib/plan-schema";
import type { newEnvironmentSchema, projectInputSchema } from "@/lib/project-input";
import type { App, AppConfig, ClaudeMode, ClaudeStep, Depth, GateStep, GatewayAuth, GatewayModels, Run, RunStatus, Scenario, StepModels, SuiteCase, SuiteCaseState, SuiteTest, TestCase, TestType } from "@/types/shared.types";

export interface FormState {
  error?: string;
}

export interface EnvironmentSummary {
  branch: string;
  parent: string | null;
  baseUrl: string | null;
  readOnly: boolean;
}

export interface Project {
  slug: string;
  name: string;
  baseUrl: string;
  environments: EnvironmentSummary[];
  roles: string[];
  app: App | null;
  runCount: number;
  latestRun: Run | null;
}

export interface SuiteEnvironmentColumn extends EnvironmentSummary {
  head: string | null;
  states: Record<string, SuiteCaseState>;
  runs: number;
}

export interface JiraSettingsData {
  slug: string;
  baseUrl: string;
  email: string;
  projects: string;
  tokenSaved: boolean;
}

export interface ClaudeSettingsData {
  slug: string;
  mode: ClaudeMode;
  baseUrl: string;
  auth: GatewayAuth;
  models: GatewayModels;
  apiKeySaved: boolean;
  gatewayKeySaved: boolean;
}

export interface ClaudeTestRequest {
  slug: string;
  mode: ClaudeMode;
  apiKey: string;
  baseUrl: string;
  gatewayKey: string;
  auth: GatewayAuth;
  opus: string;
  sonnet: string;
  haiku: string;
}

export interface JiraTestRequest {
  slug: string;
  baseUrl: string;
  email: string;
  token: string;
  projects: string;
}

export interface SuiteCaseOption {
  id: string;
  number: number;
  key: string;
  title: string;
  role: string;
  type: TestType;
  retiredAtCommit: string | null;
}

export interface SuiteCaseResult {
  testCase: TestCase;
  run: Run;
  version: number | null;
}

export interface SuiteCaseSummary {
  suiteCase: SuiteCase;
  key: string;
  latest: SuiteTest;
  versionCount: number;
  lastResult: SuiteCaseResult | null;
}

export interface SuiteOverview {
  cases: SuiteCaseSummary[];
  environments: SuiteEnvironmentColumn[];
}

export interface SuiteCaseDetail {
  suiteCase: SuiteCase;
  key: string;
  versions: SuiteTest[];
  results: SuiteCaseResult[];
  environments: { branch: string; head: string | null; state: SuiteCaseState }[];
}

export interface SuitePanelData {
  caseId: string;
  runId: string;
  passed: boolean;
  mutates: boolean;
  replay: boolean;
  inSuite: { key: string; number: number; version: number; sourceCommit: string } | null;
  linked: SuiteCaseOption | null;
  candidates: SuiteCaseOption[];
  headCommit: string | null;
  repaired: boolean;
}

export interface ProjectRun {
  run: Run;
  cases: TestCase[];
  costUsd: number | null;
}

export type StepCosts = Partial<Record<RunStatus, number>>;

export interface DiffLine {
  kind: "hunk" | "add" | "remove" | "context";
  text: string;
}

export interface RunGroup {
  key: string;
  label: string;
  kind: Scenario;
  runs: ProjectRun[];
}

export type NavRun = Pick<Run, "id" | "status" | "createdAt">;

export interface NavFeature {
  name: string;
  runs: NavRun[];
}

export interface NavBranch {
  name: string;
  runs: NavRun[];
  features: NavFeature[];
  children: NavBranch[];
  runCount: number;
}

export interface NavProject {
  slug: string;
  name: string;
  status: RunStatus | null;
  runCount: number;
  branches: NavBranch[];
}

export interface NavLocation {
  slug: string | null;
  runId: string | null;
}

export interface CommitOption {
  sha: string;
  subject: string;
  date: string;
}

export interface AppOption {
  slug: string;
  name: string;
  mainBranch: string;
  repoPath: string;
  defaultParent: string;
  environments: EnvironmentSummary[];
  roles: string[];
  loginRoles: string[];
  pauseBefore: GateStep[];
  branches: string[];
  commits: CommitOption[];
}

export interface ParentGuess {
  branch: string | null;
  message: string;
}

export interface EnvironmentDraft {
  branch: string;
  parent: string;
  baseUrl: string;
  readOnly: boolean;
  protectedPreview: boolean;
  bypassSecret: string;
  copyFrom: string;
  logins: Record<string, LoginRow>;
}

export interface EnvironmentDialogProps {
  title: string;
  submitLabel: string;
  repoPath: string;
  branches: string[];
  environments: EnvironmentSummary[];
  mainBranch: string;
  loginRoles: string[];
  urlRequired: boolean;
  initial?: EnvironmentDraft;
  onSave: (draft: EnvironmentDraft) => void;
  onClose: () => void;
}

export interface EnvironmentCandidate {
  branch: string;
  depth: number;
}

export interface RepoBranches {
  branches: string[];
  message: string;
}

export interface RunCostSample {
  app: string;
  scenario: Scenario;
  depth: Depth;
  tests: number;
  models: StepModels;
  costs: Partial<Record<ClaudeStep, number>>;
}

export interface RunDraft {
  app: string;
  scenario: Scenario;
  depth: Depth;
  maxTests: number | null;
  models: StepModels;
}

export interface RunEstimate {
  tests: number;
  testsFromHistory: boolean;
  costUsd: number | null;
  sampleRuns: number;
  sameProject: boolean;
  modelsMatched: boolean;
}

export type RefSuggestion = { kind: "branch"; value: string; name: string } | { kind: "commit"; value: string; commit: CommitOption };

export interface RoleRow {
  key: number;
  originalName?: string;
  name: string;
  loginUrl: string;
  skip: boolean;
}

export interface LoginRow {
  email: string;
  password: string;
}

export interface EnvironmentRow {
  key: number;
  originalBranch?: string;
  branch: string;
  parentKey: number | null;
  parentTouched: boolean;
  copyFromKey: number | null;
  baseUrl: string;
  readOnly: boolean;
  protectedPreview: boolean;
  bypassSecret: string;
  logins: Record<number, LoginRow>;
}

export type ProjectInput = z.infer<typeof projectInputSchema>;
export type EnvironmentInput = ProjectInput["environments"][number];
export type NewEnvironmentInput = z.infer<typeof newEnvironmentSchema>;

export interface TestLoginRequest {
  slug: string | null;
  originalBranch: string | null;
  originalRole: string | null;
  baseUrl: string;
  loginUrl: string;
  email: string;
  password: string;
  protectedPreview: boolean;
  bypassSecret: string;
}

export interface EditableProject {
  config: AppConfig;
  savedSecrets: Record<string, boolean>;
  emails: Record<string, string>;
}

export interface Crumb {
  href: string;
  label: string;
}

export interface PageHeaderProps {
  title: ReactNode;
  description?: ReactNode;
  crumbs?: Crumb[];
  back?: Crumb;
  toolbar?: ReactNode;
  aside?: ReactNode;
}

export interface PagerLink {
  href: string;
  title: string;
}

export interface NavLinkProps {
  href: string;
  exact?: boolean;
  children: ReactNode;
}

export interface ChoiceProps {
  name: string;
  value: string;
  title: string;
  detail: string;
  checked?: boolean;
  defaultChecked?: boolean;
  onChange?: () => void;
}

export type ThemeChoice = "system" | "light" | "dark";

export type ProjectSettingsTab = "general" | "roles" | "environments" | "gates";

export type EnvironmentReadiness = "ready" | "url" | "logins";

export interface SettingsPanel {
  id: string;
  label: string;
  connected?: boolean;
  content: ReactNode;
}

export type Tone = "neutral" | "progress" | "success" | "danger" | "warning" | "info";

export type StepState = "done" | "current" | "paused" | "failed" | "blocked" | "cancelled" | "pending";

export type EditedCase = z.infer<typeof editedCaseSchema>;

export interface CaseDraft {
  key: string;
  id?: string;
  title: string;
  role: string;
  kind: "base" | "edge";
  type: TestType;
  mutates: boolean;
  suiteCaseId: string | null;
  steps: string;
  expected: string;
}
