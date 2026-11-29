"use client";

import Link from "next/link";

import { useActionState, useState } from "react";
import { addPassedToSuite, addToSuite, repairSmokeRun, restoreTest, retireTest } from "@/app/actions";
import { FormError, Select, inputClass } from "@/components/form";
import { buttonClass, secondaryButtonClass } from "@/components/page-header";
import { shortSha, suiteCaseOptionLabel } from "@/lib/helpers";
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
  const caseLink = (number: number, key: string) => (
    <Link href={`/projects/${slug}/suite/${number}`} className="font-mono text-foreground underline underline-offset-2">
      {key}
    </Link>
  );

  return (
    <div className="flex flex-col gap-4 rounded-lg border bg-panel px-4 py-3 text-sm">
      <div className="flex items-center justify-between gap-3">
        <p className="font-medium">Suite</p>
        <Link href={`/projects/${slug}#suite`} className="text-xs text-muted underline underline-offset-2 hover:text-foreground">
          Open the suite
        </Link>
      </div>
      {data.inSuite ? (
        <p className="text-muted">
          Saved as {caseLink(data.inSuite.number, data.inSuite.key)} v{data.inSuite.version} from commit <span className="font-mono">{shortSha(data.inSuite.sourceCommit)}</span>. It runs on every environment that has merged that commit.
        </p>
      ) : (
        <>
          {data.linked && (
            <p className="text-muted">
              {data.replay ? "This case replays" : "Plan matched this case to"} {caseLink(data.linked.number, data.linked.key)}, “{data.linked.title}”.
            </p>
          )}
          {data.replay && data.linked && <SuiteCaseRetireForm suiteCaseId={data.linked.id} retiredAtCommit={data.linked.retiredAtCommit} defaultCommit={data.headCommit}/>}
          {data.replay && !data.repaired ? null : data.passed ? <AddToSuiteForm data={data}/> : <p className="text-muted">Only passed tests can go into the suite.</p>}
        </>
      )}
    </div>
  );
}

function AddToSuiteForm({ data }: { data: SuitePanelData }) {
  const [state, formAction, pending] = useActionState<FormState, FormData>(addToSuite, {});
  const [target, setTarget] = useState(data.linked?.id ?? "");
  const options = data.linked && !data.candidates.some((option) => option.id === data.linked?.id) ? [data.linked, ...data.candidates] : data.candidates;
  const targetKey = options.find((option) => option.id === target)?.key;

  return (
    <form action={formAction} className="flex flex-col gap-3">
      <input type="hidden" name="caseId" value={data.caseId}/>
      <p className="text-muted">The test joins the suite at this run&apos;s commit{data.headCommit ? <> (<span className="font-mono">{shortSha(data.headCommit)}</span>)</> : ""}. Environments get it when they merge that commit.</p>
      <div className="grid gap-3 sm:grid-cols-[1fr_auto] sm:items-end">
        <div className="flex flex-col gap-1.5">
          <label htmlFor="suiteCaseId" className="text-xs font-medium">
            Suite case
          </label>
          <Select id="suiteCaseId" name="suiteCaseId" value={target} onChange={(event) => setTarget(event.target.value)}>
            <option value="">New case</option>
            {options.map((option) => (
              <option key={option.id} value={option.id}>
                {suiteCaseOptionLabel(option)}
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
          {pending ? "Adding…" : targetKey ? `Save as a new version of ${targetKey}` : "Add to suite"}
        </button>
      </div>
      <FormError message={state.error}/>
    </form>
  );
}

export function SuiteCaseRetireForm({ suiteCaseId, retiredAtCommit, defaultCommit }: { suiteCaseId: string; retiredAtCommit: string | null; defaultCommit: string | null }) {
  const [retireState, retireAction, retiring] = useActionState<FormState, FormData>(retireTest, {});
  const [restoreState, restoreAction, restoring] = useActionState<FormState, FormData>(restoreTest, {});

  if (retiredAtCommit) {
    return (
      <form action={restoreAction} className="flex flex-col gap-2">
        <input type="hidden" name="suiteCaseId" value={suiteCaseId}/>
        <p className="text-muted">
          This suite case is retired at commit <span className="font-mono">{shortSha(retiredAtCommit)}</span>. Environments that have merged that commit skip it.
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
      <input type="hidden" name="suiteCaseId" value={suiteCaseId}/>
      <p className="text-muted">If the behaviour this case checks is gone on purpose, retire it at the commit where it stopped.</p>
      <div className="flex flex-wrap items-end gap-2">
        <div className="flex flex-col gap-1.5">
          <label htmlFor="retire-commit" className="text-xs font-medium">
            Retire at commit
          </label>
          <input id="retire-commit" name="commit" defaultValue={defaultCommit ?? ""} className={`${inputClass} w-48 font-mono`}/>
        </div>
        <button type="submit" disabled={retiring} className={`${secondaryButtonClass} py-2`}>
          {retiring ? "Retiring…" : "Retire"}
        </button>
      </div>
      <FormError message={retireState.error}/>
    </form>
  );
}
