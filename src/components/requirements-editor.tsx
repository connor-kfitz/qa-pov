"use client";

import { useActionState, useState } from "react";
import { saveRequirements } from "@/app/actions";
import { FormError, inputClass } from "@/components/form";
import { buttonClass, secondaryButtonClass } from "@/components/page-header";
import type { FormState } from "@/types/dashboard.types";

export function RequirementsEditor({ runId, text }: { runId: string; text: string }) {
  const [state, formAction, pending] = useActionState<FormState, FormData>(saveRequirements, {});
  const [draft, setDraft] = useState(text);
  const dirty = draft !== text;

  return (
    <form action={formAction} className="flex flex-col gap-3">
      <input type="hidden" name="runId" value={runId}/>
      <textarea name="text" value={draft} onChange={(event) => setDraft(event.target.value)} rows={Math.min(20, Math.max(6, draft.split("\n").length + 1))} placeholder="Paste acceptance criteria, one per line, or leave empty to plan from the diff only." className={`${inputClass} font-mono text-xs`}/>
      <FormError message={state.error}/>
      <div className="flex flex-wrap items-center justify-end gap-2">
        <button type="submit" name="intent" value="save" disabled={pending || !dirty} className={`${secondaryButtonClass} py-1.5 disabled:opacity-50`}>
          Save
        </button>
        <button type="submit" name="intent" value="continue" disabled={pending} className={`${buttonClass} py-1.5`}>
          {pending ? "Saving…" : dirty ? "Save and continue" : "Continue"}
        </button>
      </div>
    </form>
  );
}
