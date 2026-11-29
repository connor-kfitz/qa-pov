import path from "node:path";

import { mkdir, writeFile } from "node:fs/promises";
import { eq } from "drizzle-orm";
import { db, schema } from "@/db";
import { criterionSummary, defaultMaxTests, keepCriteriaCases, parsePlan, pluralize, suiteCaseKey, testScopeLabel } from "@/lib/helpers";
import { applicableSuite } from "@/lib/suite";
import { askClaude } from "@/runner/claude";
import { buildPlanPrompt, buildPlanRetryPrompt } from "@/runner/prompts";
import type { RunContext, StepInput, SuitePromptCase } from "@/types/runner.types";

const planTimeoutMs = 15 * 60_000;

export async function plan({ run, app, env, baseUrl, runDir, claude }: StepInput, context: RunContext) {
  const roles = Object.keys(app.roles);
  const maxTests = run.maxTests ?? defaultMaxTests;
  const planDir = path.join(runDir, "plan");
  await mkdir(planDir, { recursive: true });

  const suite = await suiteForPlan(run.appId, app.repoPath, context.head.sha);
  const suiteIds = new Map(suite.map((entry) => [entry.key, entry.id]));
  const suiteCases = new Map(suite.map((entry) => [entry.key, { role: entry.role, type: entry.type }]));
  if (suite.length > 0) console.log(`${pluralize(suite.length, "suite case")} already cover ${context.head.label}; Plan reuses their keys`);

  const [current] = await db.select({ requirements: schema.runs.requirements }).from(schema.runs).where(eq(schema.runs.id, run.id));
  const requirements = current?.requirements?.text.trim() || null;

  const ask = async (prompt: string, attempt: number) => {
    await writeFile(path.join(planDir, `prompt-${attempt}.md`), prompt);
    const result = await askClaude({ runId: run.id, step: "planning", label: `Attempt ${attempt}` }, prompt, { cwd: context.codeDir, tools: ["Read", "Glob", "Grep"], timeoutMs: planTimeoutMs, model: run.models.planning, connection: claude });
    await writeFile(path.join(planDir, `answer-${attempt}.md`), result.text);
    console.log(`Plan attempt ${attempt}: ${Math.round((result.durationMs ?? 0) / 1000)}s, $${(result.costUsd ?? 0).toFixed(2)}`);
    return parsePlan(result.text, { roles, depth: run.depth, scope: run.testScope, readOnly: env.readOnly, suiteCases, needsCriteria: requirements !== null });
  }

  const prompt = buildPlanPrompt(run, app, { baseUrl, branch: env.branch, readOnly: env.readOnly }, context, maxTests, suite, requirements);
  let parsed = await ask(prompt, 1);
  if (!parsed.ok) {
    console.log(`Plan rejected: ${parsed.error}. Retrying once.`);
    parsed = await ask(buildPlanRetryPrompt(prompt, parsed.error), 2);
  }
  if (!parsed.ok) throw new Error(`Claude's plan was invalid twice: ${parsed.error}`);

  const cases = parsed.plan.cases.slice(0, maxTests);
  const criteria = keepCriteriaCases(parsed.plan.criteria, cases.map((_, i) => i + 1));
  if (parsed.droppedOutOfScope > 0) console.log(`Dropped ${pluralize(parsed.droppedOutOfScope, "case")} outside the run's tests (${testScopeLabel(run.testScope)} only)`);
  if (parsed.droppedEdgeCases > 0) console.log(`Dropped ${parsed.droppedEdgeCases} edge cases (depth is base)`);
  if (parsed.droppedMutating > 0) console.log(`Dropped ${parsed.droppedMutating} cases that change data (${env.branch} is read-only)`);
  if (parsed.plan.cases.length > maxTests) console.log(`Kept the top ${maxTests} of ${parsed.plan.cases.length} cases`);
  const updates = cases.filter((testCase) => testCase.suiteCase).length;
  if (updates > 0) console.log(`${pluralize(updates, "case")} update existing suite cases`);

  await writeFile(path.join(planDir, "plan.json"), `${JSON.stringify({ cases, criteria }, null, 2)}\n`);
  await db.transaction(async (tx) => {
    await tx.delete(schema.testCases).where(eq(schema.testCases.runId, run.id));
    const inserted = await tx.insert(schema.testCases).values(
      cases.map(({ title, role, kind, type, mutates, steps, expected, suiteCase }) => ({ runId: run.id, title, role, kind, type, mutates, steps, expected, suiteCaseId: suiteCase ? (suiteIds.get(suiteCase) ?? null) : null, status: "planned" as const }))
    ).returning({ id: schema.testCases.id });
    const coverage = criteria.map(({ criterion, status, cases: numbers, note }) => ({ criterion, status, note, caseIds: numbers.map((number) => inserted[number - 1].id) }));
    await tx.update(schema.runs).set({ plan: { cases, criteria }, criteria: requirements ? coverage : null, foundCases: parsed.plan.cases.length }).where(eq(schema.runs.id, run.id));
  });
  const apiCases = cases.filter((testCase) => testCase.type === "api").length;
  console.log(`Planned ${cases.length} cases (${cases.length - apiCases} UI, ${apiCases} API)`);
  if (criteria.length > 0) console.log(`Criteria: ${criterionSummary(criteria.map((criterion) => criterion.status))}`);
}

async function suiteForPlan(appId: string, repoPath: string, headSha: string): Promise<(SuitePromptCase & { id: string })[]> {
  const { cases, selected } = await applicableSuite(appId, repoPath, headSha, false);
  return selected.flatMap((version) => {
    const suiteCase = cases.find((candidate) => candidate.id === version.caseId);
    return suiteCase ? [{ id: suiteCase.id, key: suiteCaseKey(suiteCase.number), title: version.title, role: version.role, type: version.type, mutates: version.mutates, steps: version.steps, expected: version.expected }] : [];
  });
}
