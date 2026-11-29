"use client";

import { useActionState } from "react";
import { startRun } from "@/app/actions";
import { secondaryButtonClass } from "@/components/page-header";
import type { FormState } from "@/types/dashboard.types";

export function SmokeRunButton({ slug, branch, disabledReason }: { slug: string; branch: string; disabledReason: string | null }) {
  const [state, formAction, pending] = useActionState<FormState, FormData>(startRun, {});

  return (
    <form action={formAction} className="flex flex-col gap-1.5">
      <input type="hidden" name="app" value={slug}/>
      <input type="hidden" name="scenario" value="smoke"/>
      <input type="hidden" name="environment" value={branch}/>
      <div>
        <button type="submit" disabled={pending || disabledReason !== null} title={disabledReason ?? `Replay the ${branch} suite now`} className={`${secondaryButtonClass} py-1 text-xs disabled:opacity-50`}>
          {pending ? "Starting…" : "Smoke run"}
        </button>
      </div>
      {state.error && <p className="text-xs text-red-700 dark:text-red-300">{state.error}</p>}
    </form>
  );
}
