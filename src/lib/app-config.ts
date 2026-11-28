import path from "node:path";

import { readFileSync } from "node:fs";
import { readdir, readFile, writeFile } from "node:fs/promises";
import { z } from "zod";
import { environmentDir, environmentTreeProblem, gateSteps } from "@/lib/helpers";
import type { AppConfig, EnvironmentConfig } from "@/types/shared.types";

export const roleSchema = z.union([
  z.object({ skip: z.literal(true) }),
  z.object({
    loginUrl: z.string(),
    selectors: z.object({ email: z.string().optional(), password: z.string().optional(), submit: z.string().optional() }).optional()
  })
]);

export const loginNamesSchema = z.object({
  emailEnv: z.string(),
  passwordEnv: z.string()
});

export const environmentSchema = z.object({
  branch: z.string().min(1),
  parent: z.string().optional(),
  baseUrl: z.url().optional(),
  readOnly: z.boolean().default(false),
  bypassSecretEnv: z.string().optional(),
  logins: z.record(z.string(), loginNamesSchema).default({})
});

export const appConfigSchema = z
  .object({
    slug: z.string(),
    name: z.string(),
    repoUrl: z.url().optional(),
    repoPath: z.string(),
    mainBranch: z.string().min(1),
    pauseBefore: z.array(z.enum(gateSteps)).optional(),
    roles: z.record(z.string(), roleSchema),
    environments: z.array(environmentSchema).min(1)
  })
  .refine((config) => config.environments.some((env) => env.branch === config.mainBranch), { message: "One environment must be on the main branch" })
  .refine((config) => new Set(config.environments.map((env) => env.branch)).size === config.environments.length, { message: "Each environment needs its own branch" })
  .superRefine((config, ctx) => {
    const problem = environmentTreeProblem(config.environments, config.mainBranch);
    if (problem) ctx.addIssue({ code: "custom", message: problem });
  });

export const projectRoot = path.resolve(process.env.QA_ROOT ?? process.cwd());

export const appsDir = path.join(projectRoot, "qa-apps");

export async function loadAppConfig(slug: string): Promise<AppConfig> {
  const file = path.join(appsDir, `${slug}.json`);
  const raw = JSON.parse(await readFile(file, "utf8"));
  return appConfigSchema.parse(raw);
}

export async function listAppConfigs(): Promise<AppConfig[]> {
  const files = (await readdir(appsDir)).filter((file) => file.endsWith(".json"));
  return Promise.all(files.map((file) => loadAppConfig(path.basename(file, ".json"))));
}

export async function saveNewAppConfig(config: AppConfig) {
  const file = path.join(appsDir, `${config.slug}.json`);
  await writeFile(file, `${JSON.stringify(config, null, 2)}\n`, { flag: "wx" });
}

export async function saveAppConfig(config: AppConfig) {
  const file = path.join(appsDir, `${config.slug}.json`);
  await writeFile(file, `${JSON.stringify(config, null, 2)}\n`);
}

export function loadAppConfigSync(slug: string): AppConfig {
  const file = path.join(appsDir, `${slug}.json`);
  return appConfigSchema.parse(JSON.parse(readFileSync(file, "utf8")));
}

export function loadRunTargetSync() {
  const slug = process.env.QA_APP;
  if (!slug) throw new Error("QA_APP is not set (e.g. QA_APP=synergy-qmp).");
  const app = loadAppConfigSync(slug);
  const branch = process.env.QA_ENV ?? app.mainBranch;
  const env = app.environments.find((candidate) => candidate.branch === branch);
  if (!env) throw new Error(`${slug} has no ${branch} environment (QA_ENV).`);
  const baseUrl = process.env.QA_BASE_URL || env.baseUrl;
  if (!baseUrl) throw new Error(`${branch} has no URL. Add it on the project's edit page or set QA_BASE_URL.`);
  return { app, env, baseUrl }
}

export function bypassSecret(env: EnvironmentConfig) {
  if (!env.bypassSecretEnv) return null;
  const secret = process.env[env.bypassSecretEnv];
  if (!secret) throw new Error(`No Vercel bypass secret for ${env.branch}. Add it on the project's edit page.`);
  return secret;
}

export function authStatePath(slug: string, branch: string, role: string): string {
  return path.join(projectRoot, ".auth", slug, environmentDir(branch), `${role}.json`);
}
