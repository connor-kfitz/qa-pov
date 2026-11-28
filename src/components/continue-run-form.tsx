"use client";

import { useActionState } from "react";
import { continueRun } from "@/app/actions";
import { FormError } from "@/components/form";
import { buttonClass } from "@/components/page-header";
import type { FormState } from "@/types/dashboard.types";

export function ContinueRunForm({ runId }: { runId: string }) {
  const [state, formAction, pending] = useActionState<FormState, FormData>(continueRun, {});

  return (
    <form action={formAction} className="mt-3 flex flex-col gap-2">
      <input type="hidden" name="runId" value={runId}/>
      <div>
        <button type="submit" disabled={pending} className={`${buttonClass} py-1.5`}>
          {pending ? "Continuing…" : "Continue"}
        </button>
      </div>
      <FormError message={state.error}/>
    </form>
  );
}
