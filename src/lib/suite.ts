import path from "node:path";

import { readFile } from "node:fs/promises";
import { and, desc, eq, inArray } from "drizzle-orm";
import { db, schema } from "@/db";
import { localRef, reachableCommits, resolveCommit } from "@/lib/git";
import { parentBranch, selectSuite } from "@/lib/helpers";
import { readRunFile, runDir } from "@/lib/run-files";
import type { SuiteOverview, SuitePanelData } from "@/types/dashboard.types";
import type { AppConfig, Run, SuiteTest, TestCase } from "@/types/shared.types";

const acceptedStatuses: TestCase["status"][] = ["passed", "flaky"];

export function listSuiteTests(appId: string) {
  return db.select().from(schema.suiteTests).where(eq(schema.suiteTests.appId, appId)).orderBy(desc(schema.suiteTests.createdAt));
}

export async function runHeadCommit(run: Run) {
  if (run.headCommit) return run.headCommit;
  const saved = await readFile(path.join(runDir(run.id), "context.json"), "utf8").catch(() => null);
  const head = saved ? (JSON.parse(saved) as { head?: { sha?: string } }).head?.sha : undefined;
  return head ?? (run.scenario === "codebase" ? run.deployedCommitStart : null);
}

export async function getSuiteOverview(config: AppConfig, appId: string): Promise<SuiteOverview> {
  const tests = await listSuiteTests(appId);
  const environments = await Promise.all(
    config.environments.map(async (env) => {
      const head = await localRef(config.repoPath, env.branch);
      const { selected, states } = selectSuite(tests, head ? await reachableCommits(config.repoPath, head) : new Set(), env.readOnly);
      return { branch: env.branch, parent: parentBranch(env, config.mainBranch), baseUrl: env.baseUrl ?? null, readOnly: env.readOnly, head, states: Object.fromEntries(states), runs: selected.length }
    })
  );
  return { tests, environments }
}

export async function getSuitePanel(run: Run, testCase: TestCase): Promise<SuitePanelData> {
  const tests = await listSuiteTests(run.appId);
  const inSuite = tests.find((test) => test.sourceCaseId === testCase.id) ?? null;
  const replaces = testCase.suiteTestId ? (tests.find((test) => test.id === testCase.suiteTestId) ?? null) : null;
  const replaced = new Set(tests.flatMap((test) => (test.supersedesId ? [test.supersedesId] : [])));
  return {
    caseId: testCase.id,
    runId: run.id,
    passed: acceptedStatuses.includes(testCase.status),
    mutates: testCase.mutates,
    inSuite,
    replaces,
    candidates: tests.filter((test) => !replaced.has(test.id) && test.role === testCase.role && test.id !== inSuite?.id),
    headCommit: await runHeadCommit(run),
    repaired: testCase.verdict === "bad_test" && acceptedStatuses.includes(testCase.status)
  }
}

export async function addCaseToSuite(caseId: string, supersedesId: string | null, mutates: boolean) {
  const [row] = await db.select({ testCase: schema.testCases, run: schema.runs }).from(schema.testCases).innerJoin(schema.runs, eq(schema.testCases.runId, schema.runs.id)).where(eq(schema.testCases.id, caseId));
  if (!row) return "This test no longer exists.";
  return insertSuiteTest(row.run, row.testCase, supersedesId, mutates);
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
    const failure = await insertSuiteTest(run, testCase, null, testCase.mutates);
    if (failure) return { added, error: failure }
    added += 1;
  }
  return { added, error: added === 0 ? "Every passed test in this run is already in the suite." : null }
}

async function insertSuiteTest(run: Run, testCase: TestCase, supersedesId: string | null, mutates: boolean) {
  if (!acceptedStatuses.includes(testCase.status)) return "Only passed tests can go into the suite.";
  if (!testCase.specPath) return "This test has no spec file.";

  const spec = await readRunFile(testCase.specPath);
  if (spec === null) return "The spec file is missing from the run folder.";
  const sourceCommit = await runHeadCommit(run);
  if (!sourceCommit) return "This run has no recorded commit. Retry it from Prepare first.";

  const [already] = await db.select({ id: schema.suiteTests.id }).from(schema.suiteTests).where(eq(schema.suiteTests.sourceCaseId, testCase.id));
  if (already) return "This test is already in the suite.";

  if (supersedesId) {
    const [old] = await db.select({ appId: schema.suiteTests.appId }).from(schema.suiteTests).where(eq(schema.suiteTests.id, supersedesId));
    if (old?.appId !== run.appId) return "The suite test it replaces is from another project.";
  }

  await db.insert(schema.suiteTests).values({
    appId: run.appId,
    title: testCase.title,
    role: testCase.role,
    kind: testCase.kind,
    steps: testCase.steps,
    expected: testCase.expected,
    spec,
    mutates,
    sourceCommit,
    sourceRunId: run.id,
    sourceCaseId: testCase.id,
    supersedesId
  });
  return null;
}

export async function retireSuiteTest(test: SuiteTest, repoPath: string, commit: string) {
  const sha = await resolveCommit(repoPath, commit);
  if (!sha) return `Can't find commit "${commit}" in the repo.`;
  await db.update(schema.suiteTests).set({ retiredAtCommit: sha }).where(eq(schema.suiteTests.id, test.id));
  return null;
}

export async function restoreSuiteTest(id: string) {
  await db.update(schema.suiteTests).set({ retiredAtCommit: null }).where(eq(schema.suiteTests.id, id));
}

export async function getSuiteTest(id: string) {
  const [row] = await db.select({ test: schema.suiteTests, app: schema.apps }).from(schema.suiteTests).innerJoin(schema.apps, eq(schema.suiteTests.appId, schema.apps.id)).where(eq(schema.suiteTests.id, id));
  return row ?? null;
}
