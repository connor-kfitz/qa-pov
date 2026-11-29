import path from "node:path";

import { config as loadEnv } from "dotenv";
import { defineConfig, type Project } from "@playwright/test";
import { authStatePath, loadRunTargetSync, projectRoot } from "./src/lib/app-config";

loadEnv({ path: path.join(projectRoot, ".env"), quiet: true });

const { app, env, baseUrl } = loadRunTargetSync();
const runDir = path.resolve(process.env.QA_RUN_DIR ?? "runs/manual");

const roleProjects: Project[] = Object.keys(app.roles).flatMap((role) => [
  {
    name: role,
    testDir: path.join(runDir, "tests"),
    testMatch: `**/*.${role}.spec.ts`,
    testIgnore: `**/*.api.${role}.spec.ts`,
    use: { storageState: authStatePath(app.slug, env.branch, role) },
    dependencies: ["setup"]
  },
  {
    name: `${role}-api`,
    testDir: path.join(runDir, "tests"),
    testMatch: `**/*.api.${role}.spec.ts`,
    use: { storageState: authStatePath(app.slug, env.branch, role), video: "off", screenshot: "off" },
    dependencies: ["setup"]
  }
]);

export default defineConfig({
  outputDir: path.join(runDir, "test-results"),
  fullyParallel: true,
  retries: 1,
  reporter: [["list"], ["json", { outputFile: path.join(runDir, "report.json") }]],
  use: {
    baseURL: baseUrl,
    video: "on",
    screenshot: "on",
    trace: "on"
  },
  projects: [{ name: "setup", testDir: "./playwright", testMatch: "auth.setup.ts" }, ...roleProjects]
});
