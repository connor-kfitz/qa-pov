import path from "node:path";

import { existsSync } from "node:fs";
import { mkdir, rm, writeFile } from "node:fs/promises";
import { asc, eq } from "drizzle-orm";
import { db, schema } from "@/db";
import { parseAnswer, playwrightProject, pluralize, specFileName } from "@/lib/helpers";
import { writeReportSchema } from "@/lib/plan-schema";
import { toRunRelativePath } from "@/lib/run-files";
import { askClaude } from "@/runner/claude";
import { runPlaywright } from "@/runner/playwright";
import { buildApiWritePrompt, buildWritePrompt } from "@/runner/prompts";
import { fixtureImport, runnerEnv, sessionAllowedTools, sessionTools, signInEnv, verifyCommand, writeBrowserConfig } from "@/runner/session";
import type { RunContext, SpecTarget, StepInput, WriteReport } from "@/types/runner.types";

const writeTimeoutMs = 30 * 60_000;

export async function write(input: StepInput, context: RunContext | null) {
  const { run, app, baseUrl, env: environment, runDir } = input;
  const testsDir = path.join(runDir, "tests");
  const writeDir = path.join(runDir, "write");
  await rm(testsDir, { recursive: true, force: true });
  await mkdir(testsDir, { recursive: true });
  await mkdir(writeDir, { recursive: true });
  const env = runnerEnv(input);

  if ((await runPlaywright(["test", "--project", "setup", "--reporter=line"], signInEnv(input))) !== 0) throw new Error("Signing in failed; see the log above");

  const cases = await db.select().from(schema.testCases).where(eq(schema.testCases.runId, run.id)).orderBy(asc(schema.testCases.createdAt), asc(schema.testCases.title));
  if (cases.length === 0) throw new Error("No planned test cases to write");

  const targets: SpecTarget[] = cases.map((testCase, i) => ({
    caseId: testCase.id,
    file: specFileName(i, testCase.title, testCase.role, testCase.type),
    title: testCase.title,
    role: testCase.role,
    kind: testCase.kind,
    type: testCase.type,
    steps: testCase.steps,
    expected: testCase.expected
  }));

  const codeDir = context && existsSync(context.codeDir) ? context.codeDir : null;

  for (const project of [...new Set(targets.map((target) => playwrightProject(target.role, target.type)))]) {
    const group = targets.filter((target) => playwrightProject(target.role, target.type) === project);
    const { role, type } = group[0];
    const api = type === "api";
    const paths = { fixtureImport: fixtureImport(testsDir), verifyCommand: verifyCommand(project) }
    const buildPrompt = api ? buildApiWritePrompt : buildWritePrompt;
    const prompt = buildPrompt(run, app, { baseUrl, readOnly: environment.readOnly }, role, group, codeDir ? context : null, paths);
    await writeFile(path.join(writeDir, `prompt-${project}.md`), prompt);

    const noun = api ? "API test" : "test";
    console.log(`Writing ${pluralize(group.length, `${role} ${noun}`)}`);
    const result = await askClaude({ runId: run.id, step: "writing", label: `${role}: ${pluralize(group.length, noun)}` }, prompt, {
      cwd: testsDir,
      tools: sessionTools,
      allowedTools: sessionAllowedTools,
      permissionMode: "acceptEdits",
      addDirs: codeDir ? [codeDir] : [],
      mcpConfig: api ? undefined : await writeBrowserConfig(writeDir, input, role),
      env,
      timeoutMs: writeTimeoutMs,
      model: run.models.writing,
      connection: input.claude
    });
    await writeFile(path.join(writeDir, `answer-${project}.md`), result.text);
    console.log(`Wrote ${role} ${noun}s: ${Math.round((result.durationMs ?? 0) / 1000)}s, $${(result.costUsd ?? 0).toFixed(2)}`);

    await recordWritten(group, testsDir, parseAnswer(result.text, writeReportSchema));
  }

  const specs = targets.filter((target) => existsSync(path.join(testsDir, target.file))).length;
  console.log(`${specs} of ${targets.length} cases have a test file`);
  if (specs === 0) throw new Error("Claude didn't write any test files");
}

async function recordWritten(group: SpecTarget[], testsDir: string, report: WriteReport | null) {
  for (const target of group) {
    const file = path.join(testsDir, target.file);
    const entry = report?.cases.find((reported) => path.basename(reported.file) === target.file);

    if (!existsSync(file)) {
      await db.update(schema.testCases).set({ notes: entry?.note ?? "No test file was written" }).where(eq(schema.testCases.id, target.caseId));
      continue;
    }

    console.log(`${target.file}: write check ${entry?.status ?? "not reported"}`);
    await db.update(schema.testCases).set({ specPath: toRunRelativePath(file), status: "written", notes: entry?.note ?? null }).where(eq(schema.testCases.id, target.caseId));
  }
}
