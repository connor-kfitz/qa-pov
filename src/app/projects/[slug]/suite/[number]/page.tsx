import Link from "next/link";

import { Suspense } from "react";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { PageHeader, Section, Skeleton, panelClass } from "@/components/page-header";
import { CaseStatusBadge } from "@/components/status-badge";
import { SuiteCaseRetireForm } from "@/components/suite-forms";
import { suiteStateClasses } from "@/components/suite-overview";
import { formatDateTime, formatDuration, pluralize, scenarioTitle, shortId, shortSha, suiteStateLabel, testTypeLabel } from "@/lib/helpers";
import { loadAppConfig } from "@/lib/app-config";
import { getProject } from "@/lib/projects";
import { getSuiteCaseDetail } from "@/lib/suite";
import type { SuiteCaseDetail } from "@/types/dashboard.types";

export default function SuiteCasePage({ params }: PageProps<"/projects/[slug]/suite/[number]">) {
  return (
    <Suspense fallback={<Skeleton rows={6}/>}>
      <SuiteCaseView params={params}/>
    </Suspense>
  );
}

async function loadCase(slug: string, number: number) {
  const project = await getProject(slug);
  if (!project?.app || !Number.isInteger(number)) return null;
  const config = await loadAppConfig(slug).catch(() => null);
  if (!config) return null;
  const detail = await getSuiteCaseDetail(config, project.app.id, number);
  return detail ? { project, detail } : null;
}

async function SuiteCaseView({ params }: { params: Promise<{ slug: string; number: string }> }) {
  const { slug, number } = await params;
  await connection();
  const loaded = await loadCase(slug, Number(number));
  if (!loaded) notFound();

  const { project, detail } = loaded;
  const { suiteCase, key, versions, results, environments } = detail;
  const latest = versions[0];
  const meta = [testTypeLabel(latest.type), `as ${latest.role}`, latest.kind === "edge" ? "edge case" : "base case", latest.mutates ? "changes data" : "read-only", pluralize(versions.length, "version"), `added ${formatDateTime(suiteCase.createdAt)}`].join(" · ");

  return (
    <>
      <PageHeader
        crumbs={[
          { href: "/", label: "Projects" },
          { href: `/projects/${slug}`, label: project.name },
          { href: `/projects/${slug}#suite`, label: "Suite" }
        ]}
        back={{ href: `/projects/${slug}#suite`, label: "the suite" }}
        title={`${key} · ${latest.title}`}
        description={meta}
        aside={results[0] && <CaseStatusBadge status={results[0].testCase.status}/>}
      />

      <div className="grid gap-3 sm:grid-cols-3">
        {environments.map(({ branch, head, state }) => (
          <div key={branch} className={`${panelClass} flex flex-col gap-1 p-4 text-sm`}>
            <p className="font-mono font-medium">{branch}</p>
            <p className={suiteStateClasses[state.state]}>
              {suiteStateLabel(state.state)}
              {state.version && ` · v${state.version.version}`}
            </p>
            {head && <p className="text-xs text-muted">at <span className="font-mono">{shortSha(head)}</span></p>}
          </div>
        ))}
      </div>

      <div className={`${panelClass} px-4 py-3 text-sm`}>
        <SuiteCaseRetireForm suiteCaseId={suiteCase.id} retiredAtCommit={suiteCase.retiredAtCommit} defaultCommit={null}/>
      </div>

      <Section title={`Results (${results.length})`}>
        <ResultsTable slug={slug} results={results}/>
      </Section>

      <Section title={`Versions (${versions.length})`}>
        <VersionsTable slug={slug} versions={versions}/>
      </Section>

      <div className="grid gap-8 lg:grid-cols-2">
        <Section title={`Steps (v${latest.version})`}>
          <ol className="flex list-decimal flex-col gap-2 pl-5 text-sm">
            {latest.steps.map((step, i) => (
              <li key={i}>{step}</li>
            ))}
          </ol>
        </Section>
        <Section title="Expected result">
          <p className="text-sm">{latest.expected}</p>
        </Section>
      </div>

      <Section title={`Spec (v${latest.version})`}>
        <pre className="overflow-auto rounded-lg border bg-panel p-4 font-mono text-xs leading-relaxed">{latest.spec}</pre>
      </Section>
    </>
  );
}

function ResultsTable({ slug, results }: { slug: string; results: SuiteCaseDetail["results"] }) {
  if (results.length === 0) return <p className="rounded-lg border border-dashed px-4 py-6 text-center text-sm text-muted">No run has a result for this case yet.</p>;

  return (
    <div className="overflow-x-auto rounded-lg border">
      <table className="w-full min-w-[640px] text-left text-sm">
        <thead className="border-b bg-panel text-xs text-muted">
          <tr>
            <th className="px-4 py-2.5 font-medium">Status</th>
            <th className="px-4 py-2.5 font-medium">Run</th>
            <th className="px-4 py-2.5 font-medium">Version</th>
            <th className="px-4 py-2.5 font-medium">When</th>
            <th className="px-4 py-2.5 text-right font-medium">Duration</th>
          </tr>
        </thead>
        <tbody className="divide-y">
          {results.map(({ testCase, run, version }) => (
            <tr key={testCase.id} className="relative hover:bg-hover">
              <td className="px-4 py-3 align-top">
                <CaseStatusBadge status={testCase.status}/>
              </td>
              <td className="px-4 py-3 align-top">
                <Link href={`/projects/${slug}/runs/${run.id}/tests/${testCase.id}`} className="font-medium after:absolute after:inset-0">
                  {scenarioTitle(run)}
                </Link>
                <span className="ml-2 font-mono text-xs text-muted">{shortId(run.id)}</span>
              </td>
              <td className="px-4 py-3 align-top text-muted">{version !== null ? `v${version}` : "unsaved update"}</td>
              <td className="px-4 py-3 align-top text-muted">{formatDateTime(run.finishedAt ?? run.createdAt)}</td>
              <td className="px-4 py-3 text-right align-top text-muted tabular-nums">{testCase.durationMs !== null ? formatDuration(testCase.durationMs) : "—"}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function VersionsTable({ slug, versions }: { slug: string; versions: SuiteCaseDetail["versions"] }) {
  return (
    <div className="overflow-x-auto rounded-lg border">
      <table className="w-full min-w-[640px] text-left text-sm">
        <thead className="border-b bg-panel text-xs text-muted">
          <tr>
            <th className="px-4 py-2.5 font-medium">Version</th>
            <th className="px-4 py-2.5 font-medium">Title</th>
            <th className="px-4 py-2.5 font-medium">Commit</th>
            <th className="px-4 py-2.5 font-medium">Added</th>
          </tr>
        </thead>
        <tbody className="divide-y">
          {versions.map((version) => (
            <tr key={version.id} className="relative hover:bg-hover">
              <td className="px-4 py-3 align-top font-mono text-xs text-muted">v{version.version}</td>
              <td className="px-4 py-3 align-top">
                {version.sourceRunId && version.sourceCaseId ? (
                  <Link href={`/projects/${slug}/runs/${version.sourceRunId}/tests/${version.sourceCaseId}`} className="font-medium after:absolute after:inset-0">
                    {version.title}
                  </Link>
                ) : (
                  <span className="font-medium">{version.title}</span>
                )}
                <p className="text-xs text-muted">{[testTypeLabel(version.type), `as ${version.role}`, version.mutates ? "changes data" : "read-only"].join(" · ")}</p>
              </td>
              <td className="px-4 py-3 align-top font-mono text-xs text-muted">{shortSha(version.sourceCommit)}</td>
              <td className="px-4 py-3 align-top text-muted">{formatDateTime(version.createdAt)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
