import { boolean, doublePrecision, integer, jsonb, pgEnum, pgTable, text, timestamp, unique, uuid, type AnyPgColumn } from "drizzle-orm/pg-core";
import type { TestPlan } from "@/types/runner.types";
import type { CriterionCoverage, GateStep, Requirements, StepModels } from "@/types/shared.types";

export const scenarioEnum = pgEnum("scenario", ["codebase", "feature", "smoke"]);
export const depthEnum = pgEnum("depth", ["base", "base_edge"]);
export const runStatusEnum = pgEnum("run_status", ["queued", "preparing", "planning", "writing", "running", "repairing", "saving", "paused", "done", "failed", "blocked", "cancelled"]);
export const caseKindEnum = pgEnum("case_kind", ["base", "edge"]);
export const testTypeEnum = pgEnum("test_type", ["ui", "api"]);
export const testScopeEnum = pgEnum("test_scope", ["both", "ui", "api"]);
export const caseStatusEnum = pgEnum("case_status", ["planned", "written", "passed", "failed", "flaky", "skipped"]);
export const verdictEnum = pgEnum("verdict", ["app_bug", "bad_test", "env_problem"]);
export const artifactTypeEnum = pgEnum("artifact_type", ["video", "screenshot", "trace", "log"]);

const createdAt = () => timestamp("created_at", { withTimezone: true }).notNull().defaultNow();

export const apps = pgTable("apps", {
  id: uuid("id").primaryKey().defaultRandom(),
  slug: text("slug").notNull().unique(),
  name: text("name").notNull(),
  baseUrl: text("base_url").notNull(),
  repoPath: text("repo_path").notNull(),
  createdAt: createdAt()
});

export const projectSecrets = pgTable("project_secrets", {
  id: uuid("id").primaryKey().defaultRandom(),
  appId: uuid("app_id").notNull().references(() => apps.id, { onDelete: "cascade" }),
  name: text("name").notNull(),
  ciphertext: text("ciphertext").notNull(),
  iv: text("iv").notNull(),
  authTag: text("auth_tag").notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow()
}, (table) => [unique("project_secrets_app_name").on(table.appId, table.name)]);

export const runs = pgTable("runs", {
  id: uuid("id").primaryKey().defaultRandom(),
  appId: uuid("app_id").notNull().references(() => apps.id),
  scenario: scenarioEnum("scenario").notNull(),
  depth: depthEnum("depth").notNull().default("base"),
  testScope: testScopeEnum("test_scope").notNull().default("both"),
  maxTests: integer("max_tests"),
  foundCases: integer("found_cases"),
  models: jsonb("models").$type<StepModels>().notNull().default({}),
  pauseBefore: jsonb("pause_before").$type<GateStep[]>().notNull().default([]),
  environment: text("compare_ref"),
  featureRef: text("feature_ref"),
  targetUrl: text("target_url"),
  headCommit: text("head_commit"),
  status: runStatusEnum("status").notNull().default("queued"),
  retryFrom: runStatusEnum("retry_from"),
  queuedAt: timestamp("queued_at", { withTimezone: true }).notNull().defaultNow(),
  error: text("error"),
  deployedCommitStart: text("deployed_commit_start"),
  deployedCommitEnd: text("deployed_commit_end"),
  envChanged: boolean("env_changed").notNull().default(false),
  plan: jsonb("plan").$type<TestPlan>(),
  criteriaInput: text("criteria_input"),
  requirements: jsonb("requirements").$type<Requirements>(),
  criteria: jsonb("criteria").$type<CriterionCoverage[]>(),
  createdAt: createdAt(),
  startedAt: timestamp("started_at", { withTimezone: true }),
  finishedAt: timestamp("finished_at", { withTimezone: true })
});

export const testCases = pgTable("test_cases", {
  id: uuid("id").primaryKey().defaultRandom(),
  runId: uuid("run_id").notNull().references(() => runs.id, { onDelete: "cascade" }),
  title: text("title").notNull(),
  role: text("role").notNull(),
  kind: caseKindEnum("kind").notNull(),
  type: testTypeEnum("type").notNull().default("ui"),
  steps: jsonb("steps").$type<string[]>().notNull(),
  expected: text("expected").notNull(),
  specPath: text("spec_path"),
  status: caseStatusEnum("status").notNull().default("planned"),
  verdict: verdictEnum("verdict"),
  notes: text("notes"),
  durationMs: integer("duration_ms"),
  mutates: boolean("mutates").notNull().default(true),
  suiteCaseId: uuid("suite_case_id").references((): AnyPgColumn => suiteCases.id, { onDelete: "set null" }),
  suiteTestId: uuid("suite_test_id").references((): AnyPgColumn => suiteTests.id, { onDelete: "set null" }),
  createdAt: createdAt()
});

export const suiteCases = pgTable("suite_cases", {
  id: uuid("id").primaryKey().defaultRandom(),
  appId: uuid("app_id").notNull().references(() => apps.id, { onDelete: "cascade" }),
  number: integer("number").notNull(),
  retiredAtCommit: text("retired_at_commit"),
  createdAt: createdAt()
}, (table) => [unique("suite_cases_app_number").on(table.appId, table.number)]);

export const suiteTests = pgTable("suite_tests", {
  id: uuid("id").primaryKey().defaultRandom(),
  appId: uuid("app_id").notNull().references(() => apps.id, { onDelete: "cascade" }),
  caseId: uuid("case_id").notNull().references((): AnyPgColumn => suiteCases.id, { onDelete: "cascade" }),
  version: integer("version").notNull(),
  title: text("title").notNull(),
  role: text("role").notNull(),
  kind: caseKindEnum("kind").notNull(),
  type: testTypeEnum("type").notNull().default("ui"),
  steps: jsonb("steps").$type<string[]>().notNull(),
  expected: text("expected").notNull(),
  spec: text("spec").notNull(),
  mutates: boolean("mutates").notNull(),
  sourceCommit: text("source_commit").notNull(),
  sourceRunId: uuid("source_run_id").references(() => runs.id, { onDelete: "set null" }),
  sourceCaseId: uuid("source_case_id").references((): AnyPgColumn => testCases.id, { onDelete: "set null" }),
  createdAt: createdAt()
}, (table) => [unique("suite_tests_case_version").on(table.caseId, table.version)]);

export const claudeCalls = pgTable("claude_calls", {
  id: uuid("id").primaryKey().defaultRandom(),
  runId: uuid("run_id").notNull().references(() => runs.id, { onDelete: "cascade" }),
  step: runStatusEnum("step").notNull(),
  label: text("label").notNull(),
  model: text("model"),
  ok: boolean("ok").notNull(),
  costUsd: doublePrecision("cost_usd"),
  durationMs: integer("duration_ms"),
  turns: integer("turns"),
  createdAt: createdAt()
});

export const artifacts = pgTable("artifacts", {
  id: uuid("id").primaryKey().defaultRandom(),
  runId: uuid("run_id").notNull().references(() => runs.id, { onDelete: "cascade" }),
  testCaseId: uuid("test_case_id").references(() => testCases.id, { onDelete: "cascade" }),
  type: artifactTypeEnum("type").notNull(),
  path: text("path").notNull(),
  createdAt: createdAt()
});
