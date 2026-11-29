import path from "node:path";

import { writeFile } from "node:fs/promises";
import { authStatePath } from "@/lib/app-config";
import { environmentSecretNames, toPosix } from "@/lib/helpers";
import type { StepInput } from "@/types/runner.types";

const mcpVersion = "0.0.86";

export const sessionTools = ["Read", "Write", "Edit", "Glob", "Grep", "Bash"];
export const sessionAllowedTools = ["mcp__playwright", "Bash(npx playwright test:*)"];

export function runnerEnv({ app, env, baseUrl, runDir, secrets }: Pick<StepInput, "app" | "env" | "baseUrl" | "runDir" | "secrets">) {
  const bypass = env.bypassSecretEnv ? secrets[env.bypassSecretEnv] : undefined;
  return { QA_APP: app.slug, QA_ENV: env.branch, QA_BASE_URL: baseUrl, QA_RUN_DIR: runDir, QA_ROOT: process.cwd(), ...(bypass && { [env.bypassSecretEnv!]: bypass }) }
}

export function signInEnv(input: Pick<StepInput, "app" | "env" | "baseUrl" | "runDir" | "secrets">) {
  const logins = Object.fromEntries(environmentSecretNames(input.app, input.env).flatMap((name) => (input.secrets[name] ? [[name, input.secrets[name]]] : [])));
  return { ...runnerEnv(input), ...logins }
}

export async function writeBrowserConfig(dir: string, { app, env }: Pick<StepInput, "app" | "env">, role: string) {
  const file = path.join(dir, `mcp-${role}.json`);
  const args = ["-y", `@playwright/mcp@${mcpVersion}`, "--headless", "--isolated", "--storage-state", authStatePath(app.slug, env.branch, role), "--output-dir", path.join(dir, `browser-${role}`)];
  const server = process.platform === "win32" ? { command: "cmd", args: ["/c", "npx", ...args] } : { command: "npx", args };
  await writeFile(file, JSON.stringify({ mcpServers: { playwright: server } }, null, 2));
  return file;
}

export function verifyCommand(project: string, outputDir?: string) {
  const command = `npx playwright test -c ${toPosix(path.resolve("playwright.config.ts"))} --project ${project} --no-deps --reporter=list`;
  return outputDir ? `${command} --output ${toPosix(outputDir)}` : command;
}

export function fixtureImport(testsDir: string) {
  return toPosix(path.relative(testsDir, path.resolve("playwright", "fixtures")));
}
