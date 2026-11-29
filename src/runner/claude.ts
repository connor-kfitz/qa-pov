import { spawn } from "node:child_process";
import { tmpdir } from "node:os";
import { db, schema } from "@/db";
import { claudeConnectionEnv, claudeCredentialEnvNames, primaryModel } from "@/lib/helpers";
import { killTree, trackChild } from "@/runner/children";
import type { ClaudeCallTag, ClaudeOptions, ClaudeResult, ClaudeUsage } from "@/types/runner.types";
import type { ClaudeConnection } from "@/types/shared.types";

const checkTimeoutMs = 2 * 60_000;

export class ClaudeError extends Error {
  constructor(message: string, readonly usage: ClaudeUsage) {
    super(message);
  }
}

export async function askClaude(tag: ClaudeCallTag, prompt: string, opts: ClaudeOptions = {}) {
  try {
    const result = await runClaude(prompt, opts);
    await recordCall(tag, true, result, opts.model);
    return result;
  } catch (err) {
    await recordCall(tag, false, err instanceof ClaudeError ? err.usage : {}, opts.model);
    throw err;
  }
}

async function recordCall({ runId, step, label }: ClaudeCallTag, ok: boolean, usage: ClaudeUsage, requestedModel: string | undefined) {
  await db.insert(schema.claudeCalls).values({
    runId,
    step,
    label,
    model: usage.model ?? requestedModel ?? null,
    ok,
    costUsd: usage.costUsd ?? null,
    durationMs: usage.durationMs ?? null,
    turns: usage.turns ?? null
  });
}

export function checkClaude(connection: ClaudeConnection) {
  return runClaude("Reply with only the word OK.", { cwd: tmpdir(), model: "haiku", tools: [], connection, env: { CLAUDE_CODE_MAX_RETRIES: "1" }, timeoutMs: checkTimeoutMs });
}

function claudeEnv(connection: ClaudeConnection, extra: Record<string, string> = {}) {
  const inherited = { ...process.env }
  for (const name of claudeCredentialEnvNames) delete inherited[name];
  return { ...inherited, ...extra, ...claudeConnectionEnv(connection) }
}

function runClaude(prompt: string, opts: ClaudeOptions = {}): Promise<ClaudeResult> {
  const args = ["-p", "--output-format", "json", "--setting-sources", "project", "--disable-slash-commands", "--no-session-persistence", "--strict-mcp-config"];
  if (opts.model) args.push("--model", opts.model);
  if (opts.mcpConfig) args.push("--mcp-config", opts.mcpConfig);
  if (opts.permissionMode) args.push("--permission-mode", opts.permissionMode);
  for (const dir of opts.addDirs ?? []) args.push("--add-dir", dir);
  if (opts.tools) args.push("--tools", opts.tools.join(","));
  if (opts.allowedTools?.length) args.push("--allowedTools", opts.allowedTools.join(","));

  return new Promise((resolve, reject) => {
    const child = trackChild(spawn("claude", args, { cwd: opts.cwd, env: claudeEnv(opts.connection ?? { mode: "login" }, opts.env) }));
    let stdout = "";
    let stderr = "";
    let timedOut = false;

    const timer = opts.timeoutMs
      ? setTimeout(() => {
          timedOut = true;
          killTree(child.pid);
        }, opts.timeoutMs)
      : null;

    child.stdout.on("data", (d) => (stdout += d));
    child.stderr.on("data", (d) => (stderr += d));
    child.on("error", reject);
    child.on("close", (code) => {
      if (timer) clearTimeout(timer);
      if (timedOut) return reject(new ClaudeError(`claude timed out after ${Math.round((opts.timeoutMs ?? 0) / 1000)}s`, { durationMs: opts.timeoutMs }));
      const out = parseOutput(stdout);
      const usage: ClaudeUsage = out ? { costUsd: out.total_cost_usd, durationMs: out.duration_ms, turns: out.num_turns, model: primaryModel(out.modelUsage) } : {};
      if (code !== 0) return reject(new ClaudeError(`claude exited ${code}: ${failureText(out, stderr, stdout)}`, usage));
      if (!out) return reject(new ClaudeError(`Could not parse claude output: ${stdout.slice(0, 500)}`, usage));
      if (out.is_error) return reject(new ClaudeError(String(out.result), usage));
      resolve({ text: String(out.result ?? ""), ...usage });
    });
    child.stdin.end(prompt);
  });
}

function failureText(out: { result?: unknown } | null, stderr: string, stdout: string) {
  if (out?.result) return String(out.result);
  const errors = stderr.split(/\r?\n/).filter((line) => line.trim() && !line.trim().startsWith("⚠")).join("\n").trim();
  return errors || stderr.trim() || stdout.slice(0, 500);
}

function parseOutput(stdout: string) {
  try {
    return JSON.parse(stdout);
  } catch {
    return null;
  }
}
