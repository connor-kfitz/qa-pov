import { asc, count, desc, eq, inArray, sql, sum } from "drizzle-orm";
import { z } from "zod";
import { db, schema } from "@/db";
import { emptyCounts, runSteps } from "@/lib/helpers";
import type { EditedCase, RunCostSample } from "@/types/dashboard.types";
import type { CaseCounts, ClaudeStep } from "@/types/shared.types";

const idSchema = z.uuid();

export async function listRuns() {
  const rows = await db
    .select({ run: schema.runs, app: schema.apps })
    .from(schema.runs)
    .innerJoin(schema.apps, eq(schema.runs.appId, schema.apps.id))
    .orderBy(desc(schema.runs.createdAt))
    .limit(100);

  const counts = await countCases(rows.map((row) => row.run.id));
  return rows.map((row) => ({ ...row, counts: counts.get(row.run.id) ?? emptyCounts() }));
}

export async function getRun(id: string) {
  if (!idSchema.safeParse(id).success) return null;
  const [row] = await db
    .select({ run: schema.runs, app: schema.apps })
    .from(schema.runs)
    .innerJoin(schema.apps, eq(schema.runs.appId, schema.apps.id))
    .where(eq(schema.runs.id, id));
  return row ?? null;
}

export async function getActiveRun() {
  const [row] = await db
    .select({ run: schema.runs, app: schema.apps })
    .from(schema.runs)
    .innerJoin(schema.apps, eq(schema.runs.appId, schema.apps.id))
    .where(inArray(schema.runs.status, [...runSteps]))
    .orderBy(sql`${schema.runs.startedAt} desc nulls last`)
    .limit(1);
  return row ?? null;
}

export function listCases(runId: string) {
  return db.select().from(schema.testCases).where(eq(schema.testCases.runId, runId)).orderBy(asc(schema.testCases.createdAt), asc(schema.testCases.title));
}

export function listClaudeCalls(runId: string) {
  return db.select().from(schema.claudeCalls).where(eq(schema.claudeCalls.runId, runId)).orderBy(asc(schema.claudeCalls.createdAt));
}

export async function getCase(runId: string, caseId: string) {
  if (!idSchema.safeParse(caseId).success) return null;
  const [testCase] = await db.select().from(schema.testCases).where(eq(schema.testCases.id, caseId));
  if (!testCase || testCase.runId !== runId) return null;
  const artifacts = await db.select().from(schema.artifacts).where(eq(schema.artifacts.testCaseId, caseId)).orderBy(asc(schema.artifacts.createdAt));
  return { testCase, artifacts };
}

export async function getArtifact(id: string) {
  if (!idSchema.safeParse(id).success) return null;
  const [artifact] = await db.select().from(schema.artifacts).where(eq(schema.artifacts.id, id));
  return artifact ?? null;
}

export async function listCostSamples(): Promise<RunCostSample[]> {
  const [runs, costs, cases] = await Promise.all([
    db
      .select({ id: schema.runs.id, app: schema.apps.slug, scenario: schema.runs.scenario, depth: schema.runs.depth, models: schema.runs.models })
      .from(schema.runs)
      .innerJoin(schema.apps, eq(schema.runs.appId, schema.apps.id))
      .where(eq(schema.runs.status, "done")),
    db.select({ runId: schema.claudeCalls.runId, step: schema.claudeCalls.step, total: sum(schema.claudeCalls.costUsd).mapWith(Number) }).from(schema.claudeCalls).groupBy(schema.claudeCalls.runId, schema.claudeCalls.step),
    db.select({ runId: schema.testCases.runId, total: count() }).from(schema.testCases).groupBy(schema.testCases.runId)
  ]);

  return runs.flatMap((run) => {
    const runCosts = costs.filter((row) => row.runId === run.id);
    const tests = cases.find((row) => row.runId === run.id)?.total ?? 0;
    if (runCosts.length === 0 || tests === 0) return [];
    const stepCosts = Object.fromEntries(runCosts.map((row) => [row.step, row.total])) as Partial<Record<ClaudeStep, number>>;
    return [{ app: run.app, scenario: run.scenario, depth: run.depth, tests, models: run.models, costs: stepCosts }];
  });
}

export async function updatePlannedCases(runId: string, cases: EditedCase[]) {
  return db.transaction(async (tx) => {
    const [run] = await tx.select({ status: schema.runs.status, retryFrom: schema.runs.retryFrom }).from(schema.runs).where(eq(schema.runs.id, runId)).for("update");
    if (run?.status !== "paused" || run.retryFrom !== "writing") return "This run isn't paused before Write anymore.";

    const existing = (await tx.select({ id: schema.testCases.id }).from(schema.testCases).where(eq(schema.testCases.runId, runId))).map((row) => row.id);
    const kept = cases.flatMap((testCase) => (testCase.id ? [testCase.id] : []));
    if (kept.some((id) => !existing.includes(id))) return "The plan changed since this page loaded. Reload and try again.";

    const removed = existing.filter((id) => !kept.includes(id));
    if (removed.length > 0) await tx.delete(schema.testCases).where(inArray(schema.testCases.id, removed));
    for (const { id, ...fields } of cases) {
      if (id) await tx.update(schema.testCases).set(fields).where(eq(schema.testCases.id, id));
    }
    const added = cases.filter((testCase) => !testCase.id).map(({ title, role, kind, type, mutates, suiteCaseId, steps, expected }) => ({ runId, title, role, kind, type, mutates, suiteCaseId, steps, expected, status: "planned" as const }));
    if (added.length > 0) await tx.insert(schema.testCases).values(added);
    return null;
  });
}

async function countCases(runIds: string[]) {
  const counts = new Map<string, CaseCounts>();
  if (runIds.length === 0) return counts;

  const rows = await db
    .select({ runId: schema.testCases.runId, status: schema.testCases.status, total: count() })
    .from(schema.testCases)
    .where(inArray(schema.testCases.runId, runIds))
    .groupBy(schema.testCases.runId, schema.testCases.status);

  for (const row of rows) {
    const runCounts = counts.get(row.runId) ?? emptyCounts();
    runCounts[row.status] = row.total;
    counts.set(row.runId, runCounts);
  }
  return counts;
}
