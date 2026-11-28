import path from "node:path";

import { spawn } from "node:child_process";
import type { LoginCheckInput, LoginCheckResult } from "@/types/shared.types";

const checkTimeoutMs = 90_000;

export function checkLogin(input: LoginCheckInput): Promise<LoginCheckResult> {
  const tsx = path.join(process.cwd(), "node_modules", "tsx", "dist", "cli.mjs");

  return new Promise((resolve) => {
    const child = spawn(process.execPath, [tsx, "src/runner/test-login.ts"], { cwd: process.cwd(), windowsHide: true });
    let stdout = "";
    let stderr = "";

    const timer = setTimeout(() => {
      child.kill();
      resolve({ ok: false, message: `The login check took over ${checkTimeoutMs / 1000}s and was stopped.` });
    }, checkTimeoutMs);

    child.stdout.on("data", (chunk) => (stdout += chunk));
    child.stderr.on("data", (chunk) => (stderr += chunk));
    child.on("close", () => {
      clearTimeout(timer);
      try {
        resolve(JSON.parse(stdout.trim().split("\n").at(-1) ?? ""));
      } catch {
        resolve({ ok: false, message: `The login check crashed: ${stderr.trim().split("\n")[0] || "no output"}` });
      }
    });
    child.stdin.end(JSON.stringify(input));
  });
}
