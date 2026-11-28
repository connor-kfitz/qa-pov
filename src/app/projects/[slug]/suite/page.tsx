import Link from "next/link";

import { Suspense } from "react";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { PageHeader, Skeleton, secondaryButtonClass } from "@/components/page-header";
import { findApp } from "@/db/apps";
import { loadAppConfig } from "@/lib/app-config";
import { formatDateTime, pluralize, shortSha, suiteStateLabel } from "@/lib/helpers";
import { getSuiteOverview } from "@/lib/suite";
import type { SuiteState } from "@/types/shared.types";

export default function SuitePage({ params }: PageProps<"/projects/[slug]/suite">) {
  return (
    <Suspense fallback={<Skeleton rows={6}/>}>
      <SuiteDetail params={params}/>
    </Suspense>
  );
}

const stateClasses: Record<SuiteState, string> = {
  runs: "text-emerald-700 dark:text-emerald-400",
  waiting: "text-amber-800 dark:text-amber-300",
  replaced: "text-subtle",
  retired: "text-subtle",
  read_only: "text-muted"
}

async function SuiteDetail({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  await connection();
  const [config, app] = await Promise.all([loadAppConfig(slug).catch(() => null), findApp(slug)]);
  if (!config) notFound();

  const { tests, environments } = app ? await getSuiteOverview(config, app.id) : { tests: [], environments: [] };
  const titles = new Map(tests.map((test) => [test.id, test.title]));

  return (
    <>
      <PageHeader
        crumbs={[
          { href: "/", label: "Projects" },
          { href: `/projects/${slug}`, label: config.name }
        ]}
        title="Suite"
        description="Each test belongs to the commit it was written for. An environment runs it once that commit is merged into its branch, so tests go up from feature to develop to main with the code."
      />

      <div className="grid gap-3 sm:grid-cols-3">
        {environments.map((env) => {
          const parent = environments.find((candidate) => candidate.branch === env.parent);
          const waiting = parent ? tests.filter((test) => env.states[test.id] === "runs" && parent.states[test.id] === "waiting").length : 0;
          return (
            <div key={env.branch} className="flex flex-col gap-2 rounded-lg border bg-panel p-4 text-sm">
              <p className="font-mono font-medium">
                {env.branch}
                {env.parent && <span className="font-sans font-normal text-muted"> ← from {env.parent}</span>}
              </p>
              <p className="text-muted">
                {pluralize(env.runs, "test")} run here{env.head ? <> · at <span className="font-mono">{shortSha(env.head)}</span></> : " · branch not found locally"}
                {env.readOnly && " · read-only"}
              </p>
              {waiting > 0 && <p className="text-amber-800 dark:text-amber-300">{pluralize(waiting, "test")} waiting to reach {env.parent}</p>}
              <div>
                <Link href={`/runs/new?app=${slug}&scenario=smoke&env=${encodeURIComponent(env.branch)}`} className={`${secondaryButtonClass} py-1 text-xs`}>
                  Smoke run
                </Link>
              </div>
            </div>
          );
        })}
      </div>

      {tests.length === 0 ? (
        <p className="rounded-lg border border-dashed px-4 py-8 text-center text-sm text-muted">No suite tests yet. Open a finished feature or entire-branch run and add its passed tests.</p>
      ) : (
        <div className="overflow-x-auto rounded-lg border">
          <table className="w-full min-w-[720px] text-left text-sm">
            <thead className="border-b bg-panel text-xs text-muted">
              <tr>
                <th className="px-4 py-2.5 font-medium">Test</th>
                <th className="px-4 py-2.5 font-medium">Role</th>
                <th className="px-4 py-2.5 font-medium">Commit</th>
                {environments.map((env) => (
                  <th key={env.branch} className="px-4 py-2.5 font-mono font-medium">
                    {env.branch}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y">
              {tests.map((test) => (
                <tr key={test.id}>
                  <td className="px-4 py-3 align-top">
                    {test.sourceRunId && test.sourceCaseId ? (
                      <Link href={`/projects/${slug}/runs/${test.sourceRunId}/tests/${test.sourceCaseId}`} className="font-medium underline-offset-2 hover:underline">
                        {test.title}
                      </Link>
                    ) : (
                      <span className="font-medium">{test.title}</span>
                    )}
                    <p className="text-xs text-muted">
                      {[test.mutates ? "changes data" : "read-only", test.supersedesId ? `replaces “${titles.get(test.supersedesId) ?? "an older test"}”` : null, test.retiredAtCommit ? `retired at ${shortSha(test.retiredAtCommit)}` : null, `added ${formatDateTime(test.createdAt)}`].filter(Boolean).join(" · ")}
                    </p>
                  </td>
                  <td className="px-4 py-3 align-top text-muted">{test.role}</td>
                  <td className="px-4 py-3 align-top font-mono text-xs text-muted">{shortSha(test.sourceCommit)}</td>
                  {environments.map((env) => {
                    const state = env.states[test.id] ?? "waiting";
                    return (
                      <td key={env.branch} className={`px-4 py-3 align-top text-xs ${stateClasses[state]}`}>
                        {suiteStateLabel(state)}
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}
