import { count, desc, eq, inArray, sum } from "drizzle-orm";
import { db, schema } from "@/db";
import { listAppConfigs, loadAppConfig } from "@/lib/app-config";
import { buildNavBranches, parentBranch, primaryUrl } from "@/lib/helpers";
import type { EnvironmentSummary, NavProject, Project, ProjectRun } from "@/types/dashboard.types";
import type { AppConfig } from "@/types/shared.types";

export async function listProjects(): Promise<Project[]> {
  const [configs, apps, latestRuns, runCounts] = await Promise.all([
    listAppConfigs(),
    db.select().from(schema.apps),
    db.selectDistinctOn([schema.runs.appId]).from(schema.runs).orderBy(schema.runs.appId, desc(schema.runs.createdAt)),
    db.select({ appId: schema.runs.appId, total: count() }).from(schema.runs).groupBy(schema.runs.appId)
  ]);

  const projects = new Map<string, Project>();
  for (const config of configs) {
    projects.set(config.slug, { slug: config.slug, name: config.name, baseUrl: primaryUrl(config), environments: environmentSummaries(config), roles: Object.keys(config.roles), app: null, runCount: 0, latestRun: null });
  }
  for (const app of apps) {
    const existing = projects.get(app.slug);
    projects.set(app.slug, {
      slug: app.slug,
      name: existing?.name ?? app.name,
      baseUrl: existing?.baseUrl ?? app.baseUrl,
      environments: existing?.environments ?? [],
      roles: existing?.roles ?? [],
      app,
      runCount: runCounts.find((row) => row.appId === app.id)?.total ?? 0,
      latestRun: latestRuns.find((run) => run.appId === app.id) ?? null
    });
  }

  return [...projects.values()].sort((a, b) => a.name.localeCompare(b.name));
}

export async function listNavProjects(): Promise<NavProject[]> {
  const [projects, runs] = await Promise.all([
    listProjects(),
    db
      .select({
        id: schema.runs.id,
        appId: schema.runs.appId,
        status: schema.runs.status,
        createdAt: schema.runs.createdAt,
        scenario: schema.runs.scenario,
        featureRef: schema.runs.featureRef,
        environment: schema.runs.environment
      })
      .from(schema.runs)
      .orderBy(desc(schema.runs.createdAt))
  ]);

  return projects.map((project) => ({
    slug: project.slug,
    name: project.name,
    status: project.latestRun?.status ?? null,
    runCount: project.runCount,
    branches: buildNavBranches(runs.filter((run) => run.appId === project.app?.id), project.environments.map((env) => ({ branch: env.branch, parent: env.parent ?? undefined })), project.environments.find((env) => env.parent === null)?.branch ?? "")
  }));
}

export async function getProject(slug: string) {
  const [config, [app]] = await Promise.all([loadAppConfig(slug).catch(() => null), db.select().from(schema.apps).where(eq(schema.apps.slug, slug))]);
  if (!config && !app) return null;
  return {
    slug,
    name: config?.name ?? app.name,
    baseUrl: config ? primaryUrl(config) : app.baseUrl,
    environments: config ? environmentSummaries(config) : [],
    roles: config ? Object.keys(config.roles) : [],
    configured: config !== null,
    app: app ?? null
  }
}

export async function listProjectRuns(appId: string): Promise<ProjectRun[]> {
  const runs = await db.select().from(schema.runs).where(eq(schema.runs.appId, appId)).orderBy(desc(schema.runs.createdAt));
  if (runs.length === 0) return [];

  const runIds = runs.map((run) => run.id);
  const [cases, costs] = await Promise.all([
    db.select().from(schema.testCases).where(inArray(schema.testCases.runId, runIds)).orderBy(schema.testCases.createdAt, schema.testCases.title),
    db
      .select({ runId: schema.claudeCalls.runId, total: sum(schema.claudeCalls.costUsd).mapWith(Number) })
      .from(schema.claudeCalls)
      .where(inArray(schema.claudeCalls.runId, runIds))
      .groupBy(schema.claudeCalls.runId)
  ]);

  return runs.map((run) => ({
    run,
    cases: cases.filter((testCase) => testCase.runId === run.id),
    costUsd: costs.find((row) => row.runId === run.id)?.total ?? null
  }));
}

function environmentSummaries(config: AppConfig): EnvironmentSummary[] {
  return config.environments.map((env) => ({ branch: env.branch, parent: parentBranch(env, config.mainBranch), baseUrl: env.baseUrl ?? null, readOnly: env.readOnly }));
}
