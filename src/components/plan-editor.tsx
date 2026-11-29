"use client";

import { useActionState, useState } from "react";
import { saveCasePlan } from "@/app/actions";
import { Field, FormError, Select, inputClass } from "@/components/form";
import { buttonClass, secondaryButtonClass } from "@/components/page-header";
import { caseDrafts, draftToCase, inTestScope, pluralize, suiteCaseOptionLabel, testTypeLabel } from "@/lib/helpers";
import type { CaseDraft, FormState, SuiteCaseOption } from "@/types/dashboard.types";
import type { TestCase, TestScope, TestType } from "@/types/shared.types";

const testTypes: TestType[] = ["ui", "api"];

export function PlanEditor({ runId, cases, roles, readOnly, scope, suiteCases }: { runId: string; cases: TestCase[]; roles: string[]; readOnly: boolean; scope: TestScope; suiteCases: SuiteCaseOption[] }) {
  const [state, formAction, pending] = useActionState<FormState, FormData>(saveCasePlan, {});
  const saved = caseDrafts(cases);
  const [drafts, setDrafts] = useState<CaseDraft[]>(saved);
  const [nextKey, setNextKey] = useState(0);
  const edited = drafts.map(draftToCase);
  const dirty = JSON.stringify(edited) !== JSON.stringify(saved.map(draftToCase));
  const allowedTypes = testTypes.filter((type) => inTestScope(scope, type));

  const update = (key: string, patch: Partial<CaseDraft>) => setDrafts(drafts.map((draft) => (draft.key === key ? { ...draft, ...patch } : draft)));
  const remove = (key: string) => setDrafts(drafts.filter((draft) => draft.key !== key));
  const add = () => {
    setDrafts([...drafts, { key: `new-${nextKey}`, title: "", role: roles[0] ?? "", kind: "base", type: allowedTypes[0], mutates: !readOnly, suiteCaseId: null, steps: "", expected: "" }]);
    setNextKey(nextKey + 1);
  }

  return (
    <form action={formAction} className="flex flex-col gap-3">
      <input type="hidden" name="runId" value={runId}/>
      <input type="hidden" name="cases" value={JSON.stringify(edited)}/>

      {drafts.length === 0 && <p className="rounded-lg border border-dashed px-4 py-6 text-center text-sm text-muted">No cases left. Add one so there&apos;s something to write.</p>}

      {drafts.map((draft, i) => (
        <div key={draft.key} className="flex flex-col gap-3 rounded-lg border p-4">
          <div className="flex items-start gap-3">
            <span className="pt-2 text-xs text-muted tabular-nums">{String(i + 1).padStart(2, "0")}</span>
            <div className="grid flex-1 gap-3 sm:grid-cols-[1fr_9rem_9rem_9rem]">
              <Field label="Title" htmlFor={`title-${draft.key}`}>
                <input id={`title-${draft.key}`} value={draft.title} onChange={(event) => update(draft.key, { title: event.target.value })} className={inputClass}/>
              </Field>
              <Field label="Role" htmlFor={`role-${draft.key}`}>
                <Select id={`role-${draft.key}`} value={draft.role} onChange={(event) => update(draft.key, { role: event.target.value })}>
                  {!roles.includes(draft.role) && <option value={draft.role}>{draft.role || "Pick a role"}</option>}
                  {roles.map((role) => (
                    <option key={role} value={role}>
                      {role}
                    </option>
                  ))}
                </Select>
              </Field>
              <Field label="Kind" htmlFor={`kind-${draft.key}`}>
                <Select id={`kind-${draft.key}`} value={draft.kind} onChange={(event) => update(draft.key, { kind: event.target.value === "edge" ? "edge" : "base" })}>
                  <option value="base">Base case</option>
                  <option value="edge">Edge case</option>
                </Select>
              </Field>
              <Field label="Type" htmlFor={`type-${draft.key}`}>
                <Select id={`type-${draft.key}`} value={draft.type} disabled={allowedTypes.length === 1} onChange={(event) => update(draft.key, { type: event.target.value === "api" ? "api" : "ui" })}>
                  {testTypes.filter((type) => allowedTypes.includes(type) || type === draft.type).map((type) => (
                    <option key={type} value={type}>
                      {testTypeLabel(type)}
                    </option>
                  ))}
                </Select>
              </Field>
            </div>
          </div>
          <div className="grid gap-3 pl-8 sm:grid-cols-2">
            <Field label="Steps" htmlFor={`steps-${draft.key}`} hint="One per line">
              <textarea id={`steps-${draft.key}`} value={draft.steps} onChange={(event) => update(draft.key, { steps: event.target.value })} rows={Math.max(3, draft.steps.split("\n").length)} className={inputClass}/>
            </Field>
            <Field label="Expected" htmlFor={`expected-${draft.key}`}>
              <textarea id={`expected-${draft.key}`} value={draft.expected} onChange={(event) => update(draft.key, { expected: event.target.value })} rows={3} className={inputClass}/>
            </Field>
          </div>
          <div className="flex flex-wrap items-center justify-between gap-3 pl-8">
            <div className="flex flex-wrap items-center gap-4">
              {suiteCases.length > 0 && (
                <label className="flex items-center gap-2 text-xs text-muted">
                  Suite case
                  <Select value={draft.suiteCaseId ?? ""} onChange={(event) => update(draft.key, { suiteCaseId: event.target.value || null })} className="w-64 py-1 text-xs">
                    <option value="">New case</option>
                    {suiteCases.filter((option) => option.type === draft.type).map((option) => (
                      <option key={option.id} value={option.id}>
                        Updates {suiteCaseOptionLabel(option)}
                      </option>
                    ))}
                  </Select>
                </label>
              )}
              <label className="flex cursor-pointer items-center gap-2 text-xs text-muted">
                <input type="checkbox" checked={draft.mutates} onChange={(event) => update(draft.key, { mutates: event.target.checked })} className="accent-foreground"/>
                Changes data{readOnly && draft.mutates && <span className="text-red-700 dark:text-red-300"> (not allowed on this read-only environment)</span>}
              </label>
            </div>
            <button type="button" onClick={() => remove(draft.key)} className={`${secondaryButtonClass} py-1.5`}>
              Delete case
            </button>
          </div>
        </div>
      ))}

      <div>
        <button type="button" onClick={add} className={`${secondaryButtonClass} py-1.5`}>
          Add case
        </button>
      </div>

      <FormError message={state.error}/>

      <div className="sticky bottom-0 flex flex-wrap items-center justify-between gap-3 rounded-lg border bg-background px-4 py-3">
        <span className="text-sm text-muted">
          {pluralize(drafts.length, "case")}
          {dirty ? " · Unsaved changes" : " · Saved"}
        </span>
        <div className="flex items-center gap-2">
          <button type="submit" name="intent" value="save" disabled={pending || !dirty} className={`${secondaryButtonClass} py-1.5 disabled:opacity-50`}>
            Save
          </button>
          <button type="submit" name="intent" value="continue" disabled={pending} className={`${buttonClass} py-1.5`}>
            {pending ? "Saving…" : dirty ? "Save and continue" : "Continue"}
          </button>
        </div>
      </div>
    </form>
  );
}
