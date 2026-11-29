import { Suspense } from "react";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { PageHeader, Skeleton } from "@/components/page-header";
import { SmokeRunButton } from "@/components/smoke-run-button";
import { EnvironmentSuite } from "@/components/suite-overview";
import { pluralize, shortSha, smokeRunBlocker } from "@/lib/helpers";
import { loadAppConfig } from "@/lib/app-config";
import { getProject } from "@/lib/projects";
import { getSuiteOverview } from "@/lib/suite";

export default function EnvironmentSuitePage({ params, searchParams }: PageProps<"/projects/[slug]/suite">) {
  return (
    <Suspense fallback={<Skeleton rows={6}/>}>
      <EnvironmentSuiteView params={params} searchParams={searchParams}/>
    </Suspense>
  );
}

async function loadEnvironmentSuite(slug: string, branch: string | undefined) {
  const project = await getProject(slug);
  if (!project?.app || !branch) return null;
  const config = await loadAppConfig(slug).catch(() => null);
  if (!config) return null;
  const overview = await getSuiteOverview(config, project.app.id);
  const env = overview.environments.find((candidate) => candidate.branch === branch);
  return env ? { project, env, cases: overview.cases, now: Date.now() } : null;
}

async function EnvironmentSuiteView({ params, searchParams }: { params: Promise<{ slug: string }>; searchParams: PageProps<"/projects/[slug]/suite">["searchParams"] }) {
  const [{ slug }, { env: branch }] = await Promise.all([params, searchParams]);
  await connection();
  const loaded = await loadEnvironmentSuite(slug, typeof branch === "string" ? branch : undefined);
  if (!loaded) notFound();

  const { project, env, cases, now } = loaded;
  const description = [`${pluralize(env.runs, "case")} run on every smoke run`, env.head ? `at ${shortSha(env.head)}` : "branch not found locally", env.parent ? `from ${env.parent}` : null, env.readOnly ? "read-only" : null].filter(Boolean).join(" · ");

  return (
    <>
      <PageHeader
        crumbs={[
          { href: "/", label: "Projects" },
          { href: `/projects/${slug}`, label: project.name }
        ]}
        back={{ href: `/projects/${slug}#suite`, label: project.name }}
        title={`${env.branch} suite`}
        description={description}
        aside={<SmokeRunButton slug={slug} branch={env.branch} disabledReason={smokeRunBlocker(env)}/>}
      />
      <EnvironmentSuite slug={slug} env={env} cases={cases} now={now}/>
    </>
  );
}
