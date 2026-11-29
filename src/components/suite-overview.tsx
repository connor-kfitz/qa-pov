import Link from "next/link";

import { secondaryButtonClass } from "@/components/page-header";
import { SmokeRunButton } from "@/components/smoke-run-button";
import { CaseStatusBadge } from "@/components/status-badge";
import { formatRelative, pluralize, shortSha, smokeRunBlocker, suiteEnvironmentHref, suiteStateLabel, testTypeLabel } from "@/lib/helpers";
import type { SuiteCaseSummary, SuiteEnvironmentColumn, SuiteOverview as SuiteOverviewData } from "@/types/dashboard.types";
import type { SuiteState } from "@/types/shared.types";

export const suiteStateClasses: Record<SuiteState, string> = {
  runs: "text-emerald-700 dark:text-emerald-400",
  waiting: "text-amber-800 dark:text-amber-300",
  retired: "text-subtle",
  read_only: "text-muted"
}

function waitingForParent(env: SuiteEnvironmentColumn, parent: SuiteEnvironmentColumn | undefined) {
  if (!parent) return 0;
  return Object.entries(env.states).filter(([caseId, { state, version }]) => state === "runs" && parent.states[caseId]?.version?.id !== version?.id).length;
}

export function SuiteOverview({ slug, overview }: { slug: string; overview: SuiteOverviewData }) {
  const { cases, environments } = overview;

  return (
    <div className="flex flex-col gap-3">
      <p className="text-sm text-muted">Each suite case has a fixed key. A new version belongs to the commit it was written for, and an environment runs a case&apos;s newest version once that commit is merged into its branch, so changes go up from feature to develop to main with the code.</p>

      {cases.length === 0 && <p className="rounded-lg border border-dashed px-4 py-8 text-center text-sm text-muted">No suite cases yet. Open a finished feature or entire-branch run and add its passed tests.</p>}

      <div className="grid gap-3 sm:grid-cols-3">
        {environments.map((env) => {
          const waiting = waitingForParent(env, environments.find((candidate) => candidate.branch === env.parent));
          return (
            <div key={env.branch} className="flex flex-col gap-2 rounded-lg border bg-panel p-4 text-sm">
              <p className="font-mono font-medium">
                {env.branch}
                {env.parent && <span className="font-sans font-normal text-muted"> ← from {env.parent}</span>}
              </p>
              <p className="text-muted">
                {pluralize(env.runs, "case")} run here{env.head ? <> · at <span className="font-mono">{shortSha(env.head)}</span></> : " · branch not found locally"}
                {env.readOnly && " · read-only"}
              </p>
              {waiting > 0 && <p className="text-amber-800 dark:text-amber-300">{pluralize(waiting, "change")} waiting to reach {env.parent}</p>}
              <div className="flex flex-wrap items-start gap-2">
                <SmokeRunButton slug={slug} branch={env.branch} disabledReason={smokeRunBlocker(env)}/>
                <Link href={suiteEnvironmentHref(slug, env.branch)} className={`${secondaryButtonClass} py-1 text-xs`}>
                  View suite
                </Link>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

export function EnvironmentSuite({ slug, env, cases, now }: { slug: string; env: SuiteEnvironmentColumn; cases: SuiteCaseSummary[]; now: number }) {
  const running = cases.filter(({ suiteCase }) => env.states[suiteCase.id]?.state === "runs");
  const skipped = cases.filter(({ suiteCase }) => env.states[suiteCase.id]?.state !== "runs");

  return (
    <div className="flex flex-col gap-8">
      {running.length === 0 ? (
        <p className="rounded-lg border border-dashed px-4 py-8 text-center text-sm text-muted">No suite cases run on {env.branch} yet. A case reaches it once the commit it was written for is merged into {env.branch}.</p>
      ) : (
        <div className="overflow-x-auto rounded-lg border">
          <table className="w-full min-w-[640px] text-left text-sm">
            <thead className="border-b bg-panel text-xs text-muted">
              <tr>
                <th className="px-4 py-2.5 font-medium">Key</th>
                <th className="px-4 py-2.5 font-medium">Case</th>
                <th className="px-4 py-2.5 font-medium">Last result</th>
              </tr>
            </thead>
            <tbody className="divide-y">
              {running.map(({ suiteCase, key, versionCount, lastResult }) => {
                const version = env.states[suiteCase.id].version!;
                return (
                  <tr key={suiteCase.id} className="relative hover:bg-hover">
                    <td className="px-4 py-3 align-top font-mono text-xs text-muted">{key}</td>
                    <td className="px-4 py-3 align-top">
                      <Link href={`/projects/${slug}/suite/${suiteCase.number}`} className="font-medium after:absolute after:inset-0">
                        {version.title}
                      </Link>
                      <p className="text-xs text-muted">{[testTypeLabel(version.type), `as ${version.role}`, version.mutates ? "changes data" : "read-only", `v${version.version}${versionCount > 1 ? ` of ${versionCount}` : ""} at ${shortSha(version.sourceCommit)}`].join(" · ")}</p>
                    </td>
                    <td className="px-4 py-3 align-top">
                      {lastResult ? (
                        <div className="flex flex-col items-start gap-1">
                          <CaseStatusBadge status={lastResult.testCase.status}/>
                          <span className="text-xs text-muted">
                            {lastResult.run.environment ?? lastResult.run.scenario} · {formatRelative(lastResult.run.finishedAt ?? lastResult.run.createdAt, now)}
                          </span>
                        </div>
                      ) : (
                        <span className="text-subtle">—</span>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {skipped.length > 0 && (
        <div className="flex flex-col gap-3">
          <h2 className="text-sm font-medium">Not run on {env.branch} ({skipped.length})</h2>
          <div className="overflow-x-auto rounded-lg border">
            <table className="w-full min-w-[640px] text-left text-sm">
              <thead className="border-b bg-panel text-xs text-muted">
                <tr>
                  <th className="px-4 py-2.5 font-medium">Key</th>
                  <th className="px-4 py-2.5 font-medium">Case</th>
                  <th className="px-4 py-2.5 font-medium">Why</th>
                </tr>
              </thead>
              <tbody className="divide-y">
                {skipped.map(({ suiteCase, key, latest }) => {
                  const state = env.states[suiteCase.id]?.state ?? "waiting";
                  return (
                    <tr key={suiteCase.id} className="relative hover:bg-hover">
                      <td className="px-4 py-3 align-top font-mono text-xs text-muted">{key}</td>
                      <td className="px-4 py-3 align-top">
                        <Link href={`/projects/${slug}/suite/${suiteCase.number}`} className="font-medium after:absolute after:inset-0">
                          {latest.title}
                        </Link>
                        <p className="text-xs text-muted">{[testTypeLabel(latest.type), `as ${latest.role}`, latest.mutates ? "changes data" : "read-only"].join(" · ")}</p>
                      </td>
                      <td className={`px-4 py-3 align-top text-xs ${suiteStateClasses[state]}`}>{suiteStateLabel(state)}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
