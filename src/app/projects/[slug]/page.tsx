import Link from "next/link";

import { Suspense } from "react";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { AutoRefresh } from "@/components/auto-refresh";
import { PageHeader, Section, Skeleton, buttonClass, secondaryButtonClass } from "@/components/page-header";
import { RunTree } from "@/components/run-tree";
import { SuiteOverview } from "@/components/suite-overview";
import { loadAppConfig } from "@/lib/app-config";
import { getProject, listProjectRuns } from "@/lib/projects";
import { isActive } from "@/lib/helpers";
import { getSuiteOverview } from "@/lib/suite";

export default function ProjectPage({ params }: PageProps<"/projects/[slug]">) {
  return (
    <Suspense fallback={<Skeleton rows={6}/>}>
      <ProjectDetail params={params}/>
    </Suspense>
  );
}

async function loadProject(slug: string) {
  const project = await getProject(slug);
  if (!project) return null;
  const config = project.configured ? await loadAppConfig(slug).catch(() => null) : null;
  const [runs, suite] = await Promise.all([project.app ? listProjectRuns(project.app.id) : [], config && project.app ? getSuiteOverview(config, project.app.id) : null]);
  return { project, runs, suite, now: Date.now() };
}

async function ProjectDetail({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  await connection();
  const loaded = await loadProject(slug);
  if (!loaded) notFound();

  const { project, runs, suite, now } = loaded;

  return (
    <>
      <PageHeader
        crumbs={[{ href: "/", label: "Projects" }]}
        title={project.name}
        description={
          <span className="flex flex-col gap-1">
            {project.environments.map((env) => (
              <span key={env.branch} className="flex flex-wrap gap-x-2">
                <span className="font-mono text-foreground">{env.branch}</span>
                {env.baseUrl ? (
                  <a href={env.baseUrl} target="_blank" rel="noreferrer" className="font-mono underline decoration-line underline-offset-2 hover:decoration-muted">
                    {env.baseUrl.replace(/^https?:\/\//, "")}
                  </a>
                ) : (
                  <span className="text-subtle">no URL yet</span>
                )}
                {env.parent && <span>· from {env.parent}</span>}
                {env.readOnly && <span>· read-only</span>}
              </span>
            ))}
            {project.roles.length > 0 && <span>Roles: {project.roles.join(", ")}</span>}
          </span>
        }
        aside={
          <>
            {runs.some(({ run }) => isActive(run.status)) && <AutoRefresh/>}
            {project.configured && (
              <>
                <Link href={`/projects/${project.slug}/edit`} className={secondaryButtonClass}>
                  Edit
                </Link>
                <Link href={`/runs/new?app=${project.slug}`} className={buttonClass}>
                  New run
                </Link>
              </>
            )}
          </>
        }
      />

      {suite && (
        <div id="suite" className="scroll-mt-6">
          <Section title={`Suite (${suite.cases.length})`}>
            <SuiteOverview slug={project.slug} overview={suite} now={now}/>
          </Section>
        </div>
      )}

      <Section title={`Runs (${runs.length})`}>
        {runs.length > 0 ? (
          <RunTree slug={project.slug} runs={runs} now={now}/>
        ) : (
          <p className="rounded-lg border border-dashed px-4 py-8 text-center text-sm text-muted">No runs yet for this project.</p>
        )}
      </Section>
    </>
  );
}
