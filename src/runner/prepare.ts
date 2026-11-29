import path from "node:path";

import { existsSync } from "node:fs";
import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { eq } from "drizzle-orm";
import { db, schema } from "@/db";
import { diffSummary, exportSnapshot, fetchOrigin, isAncestor, resolveRef } from "@/lib/git";
import { gatherRequirements } from "@/runner/requirements";
import { shortSha, truncate } from "@/lib/helpers";
import { snapshotDir } from "@/lib/run-files";
import type { AppConfig } from "@/types/shared.types";
import type { RunContext, StepInput } from "@/types/runner.types";

export class EnvProblemError extends Error {}

const maxDiffChars = 60_000;

export async function prepare({ run, app, env, baseUrl, runDir, secrets }: StepInput): Promise<RunContext> {
  await checkEnv({ env, baseUrl, secrets });

  await fetchOrigin(app.repoPath);
  const deployed = await resolveRef(app.repoPath, env.branch);
  console.log(`${deployed.label} is at ${shortSha(deployed.sha)}`);

  let head = deployed;
  let base = null;
  let diff = { changedFiles: [] as string[], stat: "", patch: "" };

  if (run.scenario === "feature") {
    const [from, to] = run.featureRef?.includes("..") ? run.featureRef.split(/\.{2,3}/) : [null, run.featureRef ?? ""];
    head = await resolveRef(app.repoPath, to);
    base = from ? await resolveRef(app.repoPath, from) : deployed;
    diff = await diffSummary(app.repoPath, base.sha, head.sha);
    console.log(`${head.label} (${shortSha(head.sha)}) changes ${diff.changedFiles.length} files vs ${base.label}`);
    if (!run.targetUrl && !(await isAncestor(app.repoPath, head.sha, deployed.sha))) console.log(`Warning: ${head.label} isn't merged into ${deployed.label}, so ${baseUrl} may not have it yet`);
  }

  if (run.scenario === "feature") await gatherRequirements(run, app, secrets);

  const codeDir = path.join(snapshotDir(run.id), "code");
  await writeSnapshot(app, head.sha, codeDir, diff.patch);
  console.log(`Code for ${shortSha(head.sha)} exported to ${codeDir}`);

  const shown = truncate(diff.patch, maxDiffChars);
  const context: RunContext = {
    runId: run.id,
    scenario: run.scenario,
    codeDir,
    head,
    base,
    changedFiles: diff.changedFiles,
    diffStat: diff.stat,
    diff: shown.text,
    diffTruncated: shown.truncated
  }

  await mkdir(runDir, { recursive: true });
  if (diff.patch) await writeFile(path.join(runDir, "diff.patch"), diff.patch);
  await writeFile(path.join(runDir, "context.json"), `${JSON.stringify({ ...context, diff: undefined }, null, 2)}\n`);
  await db.update(schema.runs).set({ deployedCommitStart: deployed.sha, headCommit: head.sha }).where(eq(schema.runs.id, run.id));
  return context;
}

export async function loadContext(runDir: string): Promise<RunContext | null> {
  const saved = await readFile(path.join(runDir, "context.json"), "utf8").catch(() => null);
  if (!saved) return null;
  const patch = await readFile(path.join(runDir, "diff.patch"), "utf8").catch(() => "");
  const shown = truncate(patch, maxDiffChars);
  return { ...JSON.parse(saved), diff: shown.text, diffTruncated: shown.truncated }
}

export async function restoreSnapshot(app: AppConfig, context: RunContext, runDir: string) {
  if (existsSync(context.codeDir)) return;
  const patch = await readFile(path.join(runDir, "diff.patch"), "utf8").catch(() => "");
  await writeSnapshot(app, context.head.sha, context.codeDir, patch);
  console.log(`Code for ${shortSha(context.head.sha)} restored to ${context.codeDir}`);
}

async function writeSnapshot(app: AppConfig, sha: string, codeDir: string, patch: string) {
  await rm(codeDir, { recursive: true, force: true });
  await exportSnapshot(app.repoPath, sha, codeDir);
  if (patch) await writeFile(path.join(codeDir, ".qa-pov-diff.patch"), patch);
}

export async function checkEnv({ env, baseUrl, secrets }: Pick<StepInput, "env" | "baseUrl" | "secrets">) {
  if (!baseUrl) throw new EnvProblemError(`${env.branch} has no URL yet. Add it on the project's edit page.`);
  const secret = env.bypassSecretEnv ? secrets[env.bypassSecretEnv] : null;
  if (env.bypassSecretEnv && !secret) throw new EnvProblemError(`Add the Vercel bypass secret for ${env.branch} on the project's edit page`);
  const headers: Record<string, string> = secret ? { "x-vercel-protection-bypass": secret } : {};

  const response = await fetch(baseUrl, { headers, redirect: "manual", signal: AbortSignal.timeout(30_000) }).catch((err: unknown) => {
    throw new EnvProblemError(`${baseUrl} didn't respond: ${err instanceof Error ? err.message : String(err)}`);
  });

  const location = response.headers.get("location") ?? "";
  if (/vercel\.com\/(sso-api|login)/.test(location)) throw new EnvProblemError(`Vercel Deployment Protection blocked ${baseUrl}; check the bypass secret for ${env.branch}`);
  if (response.status >= 500) throw new EnvProblemError(`${baseUrl} returned ${response.status}`);
  console.log(`${baseUrl} is up (${response.status})`);
}
