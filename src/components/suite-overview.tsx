import Link from "next/link";

import { SmokeRunButton } from "@/components/smoke-run-button";
import { CaseStatusBadge } from "@/components/status-badge";
import { formatRelative, pluralize, shortSha, suiteStateLabel } from "@/lib/helpers";
import type { SuiteEnvironmentColumn, SuiteOverview as SuiteOverviewData } from "@/types/dashboard.types";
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

export function SuiteOverview({ slug, overview, now }: { slug: string; overview: SuiteOverviewData; now: number }) {
  const { cases, environments } = overview;

  return (
    <div className="flex flex-col gap-3">
      <p className="text-sm text-muted">Each suite case has a fixed key. A new version belongs to the commit it was written for, and an environment runs a case&apos;s newest version once that commit is merged into its branch, so changes go up from feature to develop to main with the code.</p>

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
              <SmokeRunButton slug={slug} branch={env.branch} disabledReason={!env.baseUrl ? `${env.branch} has no URL yet` : env.runs === 0 ? `No suite cases apply to ${env.branch} yet` : null}/>
            </div>
          );
        })}
      </div>

      {cases.length === 0 ? (
        <p className="rounded-lg border border-dashed px-4 py-8 text-center text-sm text-muted">No suite cases yet. Open a finished feature or entire-branch run and add its passed tests.</p>
      ) : (
        <div className="overflow-x-auto rounded-lg border">
          <table className="w-full min-w-[760px] text-left text-sm">
            <thead className="border-b bg-panel text-xs text-muted">
              <tr>
                <th className="px-4 py-2.5 font-medium">Key</th>
                <th className="px-4 py-2.5 font-medium">Case</th>
                <th className="px-4 py-2.5 font-medium">Last result</th>
                {environments.map((env) => (
                  <th key={env.branch} className="px-4 py-2.5 font-mono font-medium">
                    {env.branch}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y">
              {cases.map(({ suiteCase, key, latest, versionCount, lastResult }) => (
                <tr key={suiteCase.id} className="relative hover:bg-hover">
                  <td className="px-4 py-3 align-top font-mono text-xs text-muted">{key}</td>
                  <td className="px-4 py-3 align-top">
                    <Link href={`/projects/${slug}/suite/${suiteCase.number}`} className="font-medium after:absolute after:inset-0">
                      {latest.title}
                    </Link>
                    <p className="text-xs text-muted">
                      {[`as ${latest.role}`, latest.mutates ? "changes data" : "read-only", `v${latest.version}${versionCount > 1 ? ` of ${versionCount}` : ""} at ${shortSha(latest.sourceCommit)}`, suiteCase.retiredAtCommit ? `retired at ${shortSha(suiteCase.retiredAtCommit)}` : null].filter(Boolean).join(" · ")}
                    </p>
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
                  {environments.map((env) => {
                    const { state, version } = env.states[suiteCase.id] ?? { state: "waiting", version: null };
                    return (
                      <td key={env.branch} className={`px-4 py-3 align-top text-xs ${suiteStateClasses[state]}`}>
                        {suiteStateLabel(state)}
                        {state === "runs" && version && versionCount > 1 && ` v${version.version}`}
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
