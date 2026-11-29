import Link from "next/link";

import { Suspense, type ReactNode } from "react";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { AutoRefresh } from "@/components/auto-refresh";
import { CancelRunForm } from "@/components/cancel-run-form";
import { CaseSummary } from "@/components/case-summary";
import { ContinueRunForm } from "@/components/continue-run-form";
import { PageHeader, Section, Skeleton, panelClass } from "@/components/page-header";
import { PlanEditor } from "@/components/plan-editor";
import { RetryRunForm } from "@/components/retry-run-form";
import { RunSteps } from "@/components/run-steps";
import { CaseStatusBadge, RunStatusBadge, VerdictBadge } from "@/components/status-badge";
import { AddPassedForm, RepairSmokeForm } from "@/components/suite-forms";
import { canRepairSmoke, costByStep, countByStatus, deployedCommitLabel, depthLabel, failedStep, findEnvironment, formatCost, formatDateTime, formatDuration, gatePrompt, gatesLabel, isActive, maxTestsLabel, pausedGate, pluralize, retrySteps, runDuration, scenarioDetail, stepModelsLabel, scenarioTitle, shortId, shortSha, stepLabel, stripStepPrefix, suiteCaseOptions, totalCost } from "@/lib/helpers";
import { loadAppConfig } from "@/lib/app-config";
import { readRunLog } from "@/lib/run-files";
import { getActiveRun, getRun, listCases, listClaudeCalls } from "@/lib/runs";
import { loadSuite } from "@/lib/suite";
import type { SuiteCaseOption } from "@/types/dashboard.types";
import type { App, ClaudeCall, Run, TestCase } from "@/types/shared.types";

export default function RunPage({ params }: PageProps<"/projects/[slug]/runs/[id]">) {
  return (
    <Suspense fallback={<Skeleton rows={6}/>}>
      <RunDetail params={params}/>
    </Suspense>
  );
}

async function loadRun(slug: string, id: string) {
  const found = await getRun(id);
  if (!found || found.app.slug !== slug) return null;
  const editingPlan = pausedGate(found.run) === "writing";
  const [cases, calls, log, activeRun, config, suite] = await Promise.all([
    listCases(id),
    listClaudeCalls(id),
    readRunLog(id),
    found.run.status === "queued" ? getActiveRun() : null,
    loadAppConfig(slug).catch(() => null),
    loadSuite(found.app.id)
  ]);
  const env = config ? findEnvironment(config, found.run.environment) : null;
  const roles = editingPlan && config ? Object.keys(config.roles) : null;
  const inSuite = new Set(suite.versions.flatMap((test) => (test.sourceCaseId ? [test.sourceCaseId] : [])));
  const suiteCases = suiteCaseOptions(suite.cases, suite.versions);
  return { ...found, cases, calls, log, activeRun, roles, readOnly: env?.readOnly ?? false, envUrl: found.run.targetUrl ?? env?.baseUrl ?? null, inSuite, suiteCases, now: Date.now() };
}

async function RunDetail({ params }: { params: Promise<{ slug: string; id: string }> }) {
  const { slug, id } = await params;
  await connection();
  const loaded = await loadRun(slug, id);
  if (!loaded) notFound();

  const { run, app, cases, calls, log, activeRun, roles, readOnly, envUrl, inSuite, suiteCases, now } = loaded;
  const active = isActive(run.status);
  const cancellable = active || run.status === "paused";
  const canAddPassed = run.scenario !== "smoke" && run.status === "done" && cases.some((testCase) => (testCase.status === "passed" || testCase.status === "flaky") && !inSuite.has(testCase.id));

  return (
    <>
      <PageHeader
        crumbs={[
          { href: "/", label: "Projects" },
          { href: `/projects/${app.slug}`, label: app.name }
        ]}
        back={{ href: `/projects/${app.slug}`, label: app.name }}
        title={scenarioTitle(run)}
        description={`${scenarioDetail(run)} · ${depthLabel(run.depth)}`}
        aside={
          <>
            {active && <AutoRefresh/>}
            {cancellable && <CancelRunForm runId={run.id} running={run.status !== "queued"}/>}
            <RunStatusBadge status={run.status}/>
          </>
        }
      />

      <div className={`${panelClass} p-4`}>
        <RunSteps run={run} costs={costByStep(calls)}/>
      </div>

      <RunAlerts run={run} activeRun={activeRun} keptCases={run.plan?.cases.length ?? cases.length} cases={cases}/>

      <dl className="grid grid-cols-2 gap-x-6 gap-y-4 text-sm sm:grid-cols-4">
        <Fact label="Environment">
          <span className="font-mono">{run.environment ?? "—"}</span>
          {readOnly && <span className="text-muted"> · read-only</span>}
        </Fact>
        <Fact label={run.targetUrl ? "Feature URL" : "URL"}>
          {envUrl ? (
            <a href={envUrl} target="_blank" rel="noreferrer" className="break-all underline decoration-line underline-offset-2 hover:decoration-muted">
              {envUrl.replace(/^https?:\/\//, "")}
            </a>
          ) : (
            "—"
          )}
        </Fact>
        <Fact label="Tested commit">{run.headCommit ? <span className="font-mono">{shortSha(run.headCommit)}</span> : "—"}</Fact>
        <Fact label="Deployed commit">{deployedCommitLabel(run) ? <span className="font-mono">{deployedCommitLabel(run)}</span> : "—"}</Fact>
        <Fact label="Max tests">{maxTestsLabel(run.maxTests)}</Fact>
        <Fact label="Models">{stepModelsLabel(run.models)}</Fact>
        <Fact label="Pauses before">{gatesLabel(run.pauseBefore)}</Fact>
        <Fact label="Run id">
          <span className="font-mono" title={run.id}>
            {shortId(run.id)}
          </span>
        </Fact>
        <Fact label="Created">{formatDateTime(run.createdAt)}</Fact>
        <Fact label="Started">{run.startedAt ? formatDateTime(run.startedAt) : "—"}</Fact>
        <Fact label="Duration">{runDuration(run, now) ?? "—"}</Fact>
        <Fact label="Claude cost">{calls.length > 0 ? <span className="tabular-nums">{formatCost(totalCost(calls))}</span> : "—"}</Fact>
        <Fact label="Results">
          <CaseSummary counts={countByStatus(cases)}/>
        </Fact>
      </dl>

      <Section title={`Test cases (${cases.length})`} aside={canAddPassed && <AddPassedForm runId={run.id}/>}>
        {roles ? <PlanEditor key={cases.map((testCase) => testCase.id).join()} runId={run.id} cases={cases} roles={roles} readOnly={readOnly} suiteCases={suiteCases}/> : <CasesTable run={run} slug={app.slug} cases={cases} inSuite={inSuite} suiteCases={suiteCases}/>}
      </Section>

      {calls.length > 0 && (
        <Section title={`Claude calls (${calls.length})`}>
          <ClaudeCallsTable calls={calls}/>
        </Section>
      )}

      <Section title="Runner log">
        {log === null ? (
          <p className="text-sm text-muted">No log for this run.</p>
        ) : (
          <details open={run.status === "failed"} className="group rounded-lg border">
            <summary className="cursor-pointer px-4 py-2.5 text-sm text-muted select-none hover:text-foreground">
              <span className="group-open:hidden">Show log</span>
              <span className="hidden group-open:inline">Hide log</span>
            </summary>
            <pre className="max-h-96 overflow-auto border-t bg-panel p-4 font-mono text-xs leading-relaxed">{log}</pre>
          </details>
        )}
      </Section>
    </>
  );
}

function RunAlerts({ run, activeRun, keptCases, cases }: { run: Run; activeRun: { run: Run; app: App } | null; keptCases: number; cases: TestCase[] }) {
  const stoppedAt = failedStep(run);
  const retryFrom = retrySteps(run);
  const retry = retryFrom.length > 0 && <RetryRunForm runId={run.id} steps={retryFrom}/>;
  const gate = pausedGate(run);

  return (
    <>
      {run.status === "queued" && (
        <Alert tone="info" title={run.retryFrom ? `Queued to retry from ${stepLabel(run.retryFrom)}` : "Queued"}>
          {activeRun && activeRun.run.id !== run.id ? (
            <>
              Waiting for{" "}
              <Link href={`/projects/${activeRun.app.slug}/runs/${activeRun.run.id}`} className="underline underline-offset-2">
                run {shortId(activeRun.run.id)}
              </Link>{" "}
              ({activeRun.app.name}, {scenarioTitle(activeRun.run)}) to finish. This run starts automatically after it.
            </>
          ) : (
            "Starting now."
          )}
        </Alert>
      )}
      {gate && (
        <Alert tone="pause" title={`Paused before ${stepLabel(gate)}`} action={gate === "writing" ? undefined : <ContinueRunForm runId={run.id}/>}>
          {gatePrompt(gate)}
        </Alert>
      )}
      {run.foundCases !== null && run.foundCases > keptCases && keptCases > 0 && (
        <Alert tone="info" title={`Claude found ${pluralize(run.foundCases, "case")} and kept ${keptCases}`}>
          Max tests is {maxTestsLabel(run.maxTests)}, so the plan kept the top {keptCases} by risk and dropped {run.foundCases - keptCases}. Raise Max tests on the next run to keep more.
        </Alert>
      )}
      {canRepairSmoke(run, cases) && (
        <Alert tone="warning" title="Some suite tests failed" action={<RepairSmokeForm runId={run.id}/>}>
          Open a failed test to see why. If the test is wrong, have Claude repair it, then save the fix as a new version. If the behaviour is gone on purpose, retire the test from its page.
        </Alert>
      )}
      {run.envChanged && (
        <Alert tone="warning" title="The env changed during this run">
          The deployed commit went from {run.deployedCommitStart ? shortSha(run.deployedCommitStart) : "?"} to {run.deployedCommitEnd ? shortSha(run.deployedCommitEnd) : "?"}. Failures may come from that deploy, not from this feature.
        </Alert>
      )}
      {run.status === "blocked" && run.error && (
        <Alert tone="warning" title={`Blocked${stoppedAt ? ` while ${stoppedAt}` : ""}`} action={retry}>
          {stripStepPrefix(run.error)}
        </Alert>
      )}
      {run.status === "cancelled" && (
        <Alert tone="info" title={`Cancelled${stoppedAt ? (run.error?.endsWith("while paused") ? ` before ${stepLabel(stoppedAt)}` : ` while ${stoppedAt}`) : ""}`} action={retry}>
          Stopped from the dashboard. Claude calls that finished before the cancel are still billed.
        </Alert>
      )}
      {run.status === "failed" && run.error && (
        <Alert tone="danger" title={`Failed${stoppedAt ? ` while ${stoppedAt}` : ""}`} action={retry}>
          {stripStepPrefix(run.error)}
        </Alert>
      )}
    </>
  );
}

function CasesTable({ run, slug, cases, inSuite, suiteCases }: { run: Run; slug: string; cases: TestCase[]; inSuite: Set<string>; suiteCases: SuiteCaseOption[] }) {
  if (cases.length === 0) {
    const message = isActive(run.status) ? "Test cases appear once the plan step finishes." : "This run has no test cases.";
    return <p className="rounded-lg border border-dashed px-4 py-6 text-center text-sm text-muted">{message}</p>;
  }

  return (
    <div className="overflow-x-auto rounded-lg border">
      <table className="w-full min-w-[640px] text-left text-sm">
        <thead className="border-b bg-panel text-xs text-muted">
          <tr>
            <th className="px-4 py-2.5 font-medium">Status</th>
            <th className="px-4 py-2.5 font-medium">Test</th>
            <th className="px-4 py-2.5 font-medium">Role</th>
            <th className="px-4 py-2.5 font-medium">Verdict</th>
            <th className="px-4 py-2.5 text-right font-medium">Duration</th>
          </tr>
        </thead>
        <tbody className="divide-y">
          {cases.map((testCase) => (
            <tr key={testCase.id} className="relative hover:bg-hover">
              <td className="px-4 py-3 align-top">
                <CaseStatusBadge status={testCase.status}/>
              </td>
              <td className="px-4 py-3 align-top">
                <Link href={`/projects/${slug}/runs/${run.id}/tests/${testCase.id}`} className="font-medium after:absolute after:inset-0">
                  {testCase.title}
                </Link>
                {testCase.kind === "edge" && <span className="ml-2 text-xs text-muted">edge case</span>}
                <SuiteCaseChip slug={slug} option={suiteCases.find((option) => option.id === testCase.suiteCaseId)} saved={inSuite.has(testCase.id)} replay={run.scenario === "smoke"}/>
              </td>
              <td className="px-4 py-3 align-top text-muted">{testCase.role}</td>
              <td className="px-4 py-3 align-top">{testCase.verdict ? <VerdictBadge verdict={testCase.verdict}/> : <span className="text-subtle">—</span>}</td>
              <td className="px-4 py-3 text-right align-top text-muted tabular-nums">{testCase.durationMs !== null ? formatDuration(testCase.durationMs) : "—"}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function SuiteCaseChip({ slug, option, saved, replay }: { slug: string; option: SuiteCaseOption | undefined; saved: boolean; replay: boolean }) {
  if (!option) return null;
  const label = saved ? `${option.key} · in suite` : replay ? option.key : `updates ${option.key}`;
  return (
    <Link href={`/projects/${slug}/suite/${option.number}`} title={option.title} className={`relative z-10 ml-2 font-mono text-xs hover:underline ${saved ? "text-emerald-700 dark:text-emerald-400" : "text-muted"}`}>
      {label}
    </Link>
  );
}

function ClaudeCallsTable({ calls }: { calls: ClaudeCall[] }) {
  return (
    <div className="overflow-x-auto rounded-lg border">
      <table className="w-full min-w-[640px] text-left text-sm">
        <thead className="border-b bg-panel text-xs text-muted">
          <tr>
            <th className="px-4 py-2.5 font-medium">Step</th>
            <th className="px-4 py-2.5 font-medium">Call</th>
            <th className="px-4 py-2.5 font-medium">Model</th>
            <th className="px-4 py-2.5 text-right font-medium">Turns</th>
            <th className="px-4 py-2.5 text-right font-medium">Duration</th>
            <th className="px-4 py-2.5 text-right font-medium">Cost</th>
          </tr>
        </thead>
        <tbody className="divide-y">
          {calls.map((call) => (
            <tr key={call.id}>
              <td className="px-4 py-3 text-muted">{stepLabel(call.step)}</td>
              <td className="px-4 py-3">
                {call.label}
                {!call.ok && <span className="ml-2 text-xs font-medium text-red-700 dark:text-red-300">failed</span>}
              </td>
              <td className="px-4 py-3 font-mono text-xs text-muted">{call.model ?? "—"}</td>
              <td className="px-4 py-3 text-right text-muted tabular-nums">{call.turns ?? "—"}</td>
              <td className="px-4 py-3 text-right text-muted tabular-nums">{call.durationMs !== null ? formatDuration(call.durationMs) : "—"}</td>
              <td className="px-4 py-3 text-right tabular-nums">{call.costUsd !== null ? formatCost(call.costUsd) : "—"}</td>
            </tr>
          ))}
        </tbody>
        <tfoot className="border-t bg-panel">
          <tr>
            <td colSpan={5} className="px-4 py-2.5 text-xs font-medium text-muted">
              Total
            </td>
            <td className="px-4 py-2.5 text-right font-medium tabular-nums">{formatCost(totalCost(calls))}</td>
          </tr>
        </tfoot>
      </table>
    </div>
  );
}

function Fact({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex min-w-0 flex-col gap-1">
      <dt className="text-xs text-muted">{label}</dt>
      <dd className="min-w-0">{children}</dd>
    </div>
  );
}

const alertClasses: Record<"info" | "pause" | "warning" | "danger", string> = {
  info: "border-sky-500/30 bg-sky-500/10 text-sky-900 dark:text-sky-200",
  pause: "border-violet-500/30 bg-violet-500/10 text-violet-900 dark:text-violet-200",
  warning: "border-amber-500/30 bg-amber-500/10 text-amber-900 dark:text-amber-200",
  danger: "border-red-500/30 bg-red-500/10 text-red-800 dark:text-red-200"
}

function Alert({ tone, title, action, children }: { tone: keyof typeof alertClasses; title: string; action?: ReactNode; children: ReactNode }) {
  return (
    <div className={`rounded-lg border px-4 py-3 text-sm ${alertClasses[tone]}`}>
      <p className="font-medium">{title}</p>
      <p className="mt-1 break-words">{children}</p>
      {action}
    </div>
  );
}
