import Link from "next/link";

import { Suspense } from "react";
import { connection } from "next/server";
import { PageHeader, Skeleton } from "@/components/page-header";
import { scenarioEnum } from "@/db/schema";
import { listAppConfigs } from "@/lib/app-config";
import { listBranches, listRecentCommits } from "@/lib/git";
import { defaultFeatureParent, loginRoles, parentBranch, shortId } from "@/lib/helpers";
import { getActiveRun, listCostSamples } from "@/lib/runs";
import { NewRunForm } from "./new-run-form";

export default function NewRunPage({ searchParams }: PageProps<"/runs/new">) {
  return (
    <>
      <PageHeader
        title="New run"
        crumbs={[{ href: "/", label: "Projects" }]}
        description="Claude plans test cases, writes Playwright specs against the live env, runs them and reports back. A smoke run replays the suite instead."
      />
      <Suspense fallback={<Skeleton rows={6}/>}>
        <NewRunLoader searchParams={searchParams}/>
      </Suspense>
    </>
  );
}

async function NewRunLoader({ searchParams }: { searchParams: PageProps<"/runs/new">["searchParams"] }) {
  const { app, scenario, env } = await searchParams;
  await connection();
  const [apps, activeRun, costSamples] = await Promise.all([listAppConfigs(), getActiveRun(), listCostSamples()]);
  const options = await Promise.all(
    apps.map(async (config) => ({
      slug: config.slug,
      name: config.name,
      mainBranch: config.mainBranch,
      defaultParent: defaultFeatureParent(config),
      environments: config.environments.map((environment) => ({ branch: environment.branch, parent: parentBranch(environment, config.mainBranch), baseUrl: environment.baseUrl ?? null, readOnly: environment.readOnly })),
      repoPath: config.repoPath,
      roles: Object.keys(config.roles),
      loginRoles: loginRoles(config),
      pauseBefore: config.pauseBefore ?? [],
      branches: await listBranches(config.repoPath),
      commits: await listRecentCommits(config.repoPath, defaultFeatureParent(config))
    }))
  );
  const initialScenario = scenarioEnum.enumValues.find((value) => value === scenario);

  return (
    <>
      {activeRun && (
        <p className="max-w-2xl rounded-lg border border-sky-500/30 bg-sky-500/10 px-4 py-3 text-sm text-sky-900 dark:text-sky-200">
          <Link href={`/projects/${activeRun.app.slug}/runs/${activeRun.run.id}`} className="underline underline-offset-2">
            Run {shortId(activeRun.run.id)}
          </Link>{" "}
          ({activeRun.app.name}) is in progress. A new run is queued and starts when it finishes.
        </p>
      )}
      <NewRunForm apps={options} initialApp={typeof app === "string" ? app : undefined} initialScenario={initialScenario} initialEnvironment={typeof env === "string" ? env : undefined} costSamples={costSamples}/>
    </>
  );
}
