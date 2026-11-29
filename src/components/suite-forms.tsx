"use client";

import Link from "next/link";

import { useActionState } from "react";
import { addPassedToSuite, addToSuite, repairSmokeRun, restoreTest, retireTest } from "@/app/actions";
import { FormError, Select, inputClass } from "@/components/form";
import { buttonClass, secondaryButtonClass } from "@/components/page-header";
import { shortSha } from "@/lib/helpers";
import type { FormState, SuitePanelData } from "@/types/dashboard.types";

export function AddPassedForm({ runId }: { runId: string }) {
  const [state, formAction, pending] = useActionState<FormState, FormData>(addPassedToSuite, {});

  return (
    <form action={formAction} className="flex items-center gap-2">
      <input type="hidden" name="runId" value={runId}/>
      {state.error && <span className="text-xs text-red-700 dark:text-red-300">{state.error}</span>}
      <button type="submit" disabled={pending} className={`${secondaryButtonClass} py-1 text-xs`}>
        {pending ? "Adding…" : "Add passed tests to suite"}
      </button>
    </form>
  );
}

export function RepairSmokeForm({ runId }: { runId: string }) {
  const [state, formAction, pending] = useActionState<FormState, FormData>(repairSmokeRun, {});

  return (
    <form action={formAction} className="mt-3 flex flex-col gap-2">
      <input type="hidden" name="runId" value={runId}/>
      <div>
        <button type="submit" disabled={pending} className={`${buttonClass} py-1.5`}>
          {pending ? "Queuing…" : "Repair failed tests"}
        </button>
      </div>
      <FormError message={state.error}/>
    </form>
  );
}

export function SuitePanel({ data, slug }: { data: SuitePanelData; slug: string }) {
  return (
    <div className="flex flex-col gap-4 rounded-lg border bg-panel px-4 py-3 text-sm">
      <div className="flex items-center justify-between gap-3">
        <p className="font-medium">Suite</p>
        <Link href={`/projects/${slug}#suite`} className="text-xs text-muted underline underline-offset-2 hover:text-foreground">
          Open the suite
        </Link>
      </div>
      {data.replaces && <LinkedSuiteTest data={data}/>}
      {data.inSuite ? (
        <p className="text-muted">
          In the suite from commit <span className="font-mono">{shortSha(data.inSuite.sourceCommit)}</span>
          {data.inSuite.supersedesId ? " as a new version of an earlier test" : ""}. It runs on every environment that has merged that commit.
        </p>
      ) : data.replaces && !data.repaired ? null : data.passed ? (
        <AddToSuiteForm data={data}/>
      ) : (
        <p className="text-muted">Only passed tests can go into the suite.</p>
      )}
    </div>
  );
}

function AddToSuiteForm({ data }: { data: SuitePanelData }) {
  const [state, formAction, pending] = useActionState<FormState, FormData>(addToSuite, {});
  const defaultReplaces = data.replaces?.id ?? "";

  return (
    <form action={formAction} className="flex flex-col gap-3">
      <input type="hidden" name="caseId" value={data.caseId}/>
      <p className="text-muted">The test joins the suite at this run&apos;s commit{data.headCommit ? <> (<span className="font-mono">{shortSha(data.headCommit)}</span>)</> : ""}. Environments get it when they merge that commit.</p>
      <div className="grid gap-3 sm:grid-cols-[1fr_auto] sm:items-end">
        <div className="flex flex-col gap-1.5">
          <label htmlFor="supersedesId" className="text-xs font-medium">
            Replaces
          </label>
          <Select id="supersedesId" name="supersedesId" defaultValue={defaultReplaces}>
            <option value="">Nothing: a new test</option>
            {data.replaces && !data.candidates.some((test) => test.id === data.replaces?.id) && <option value={data.replaces.id}>{data.replaces.title}</option>}
            {data.candidates.map((test) => (
              <option key={test.id} value={test.id}>
                {test.title}
              </option>
            ))}
          </Select>
        </div>
        <label className="flex cursor-pointer items-center gap-2 pb-2 text-xs text-muted">
          <input type="checkbox" name="mutates" defaultChecked={data.mutates} className="accent-foreground"/>
          Changes data
        </label>
      </div>
      <div>
        <button type="submit" disabled={pending} className={`${buttonClass} py-1.5`}>
          {pending ? "Adding…" : defaultReplaces ? "Save as new version" : "Add to suite"}
        </button>
      </div>
      <FormError message={state.error}/>
    </form>
  );
}

function LinkedSuiteTest({ data }: { data: SuitePanelData }) {
  const [retireState, retireAction, retiring] = useActionState<FormState, FormData>(retireTest, {});
  const [restoreState, restoreAction, restoring] = useActionState<FormState, FormData>(restoreTest, {});
  const test = data.replaces!;

  if (test.retiredAtCommit) {
    return (
      <form action={restoreAction} className="flex flex-col gap-2">
        <input type="hidden" name="suiteTestId" value={test.id}/>
        <p className="text-muted">
          This suite test is retired at commit <span className="font-mono">{shortSha(test.retiredAtCommit)}</span>. Environments that have merged that commit skip it.
        </p>
        <div>
          <button type="submit" disabled={restoring} className={`${secondaryButtonClass} py-1.5`}>
            {restoring ? "Restoring…" : "Restore"}
          </button>
        </div>
        <FormError message={restoreState.error}/>
      </form>
    );
  }

  return (
    <form action={retireAction} className="flex flex-col gap-2">
      <input type="hidden" name="suiteTestId" value={test.id}/>
      <p className="text-muted">This case replays a suite test. If the behaviour it checks is gone on purpose, retire it at the commit where it stopped.</p>
      <div className="flex flex-wrap items-end gap-2">
        <div className="flex flex-col gap-1.5">
          <label htmlFor="retire-commit" className="text-xs font-medium">
            Retire at commit
          </label>
          <input id="retire-commit" name="commit" defaultValue={data.headCommit ?? ""} className={`${inputClass} w-48 font-mono`}/>
        </div>
        <button type="submit" disabled={retiring} className={`${secondaryButtonClass} py-2`}>
          {retiring ? "Retiring…" : "Retire"}
        </button>
      </div>
      <FormError message={retireState.error}/>
    </form>
  );
}
