import path from "node:path";

import { mkdir, rm, writeFile } from "node:fs/promises";
import { eq } from "drizzle-orm";
import { db, schema } from "@/db";
import { fetchOrigin, resolveRef } from "@/lib/git";
import { inTestScope, pluralize, shortSha, specFileName, testScopeLabel } from "@/lib/helpers";
import { toRunRelativePath } from "@/lib/run-files";
import { applicableSuite } from "@/lib/suite";
import { checkEnv } from "@/runner/prepare";
import type { StepInput } from "@/types/runner.types";

export async function prepareSmoke({ run, app, env, baseUrl, runDir, secrets }: StepInput) {
  await checkEnv({ env, baseUrl, secrets });

  await fetchOrigin(app.repoPath);
  const head = await resolveRef(app.repoPath, env.branch);
  console.log(`${head.label} is at ${shortSha(head.sha)}`);

  const { selected: applicable, states } = await applicableSuite(run.appId, app.repoPath, head.sha, env.readOnly);
  const skipped = [...states.values()].filter(({ state }) => state !== "runs").length;
  console.log(`${pluralize(applicable.length, "suite case")} apply to ${env.branch}${skipped > 0 ? `; ${skipped} don't (not merged, retired or read-only)` : ""}`);
  if (applicable.length === 0) throw new Error(`No suite cases apply to ${env.branch} at ${shortSha(head.sha)}. Add passed tests to the suite from a feature or entire-branch run first.`);

  const selected = applicable.filter((test) => inTestScope(run.testScope, test.type));
  if (selected.length < applicable.length) console.log(`Replaying ${pluralize(selected.length, "case")}: ${testScopeLabel(run.testScope)} only`);
  if (selected.length === 0) throw new Error(`None of the ${pluralize(applicable.length, "suite case")} on ${env.branch} are ${testScopeLabel(run.testScope)}.`);

  const testsDir = path.join(runDir, "tests");
  await rm(testsDir, { recursive: true, force: true });
  await mkdir(testsDir, { recursive: true });

  const cases = await Promise.all(
    selected.map(async (test, i) => {
      const file = path.join(testsDir, specFileName(i, test.title, test.role, test.type));
      await writeFile(file, test.spec);
      return { runId: run.id, suiteCaseId: test.caseId, suiteTestId: test.id, title: test.title, role: test.role, kind: test.kind, type: test.type, mutates: test.mutates, steps: test.steps, expected: test.expected, specPath: toRunRelativePath(file), status: "written" as const }
    })
  );

  await db.transaction(async (tx) => {
    await tx.delete(schema.testCases).where(eq(schema.testCases.runId, run.id));
    await tx.insert(schema.testCases).values(cases);
    await tx.update(schema.runs).set({ deployedCommitStart: head.sha, headCommit: head.sha, foundCases: selected.length }).where(eq(schema.runs.id, run.id));
  });
}
