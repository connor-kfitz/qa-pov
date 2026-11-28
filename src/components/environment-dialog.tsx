"use client";

import { useEffect, useRef, useState } from "react";
import { suggestEnvironmentParent } from "@/app/actions";
import { Field, FormError, Select, inputClass } from "@/components/form";
import { buttonClass, secondaryButtonClass } from "@/components/page-header";
import { BranchSelect, SecretInput } from "@/components/env-fields";
import { environmentDepths } from "@/lib/helpers";
import type { EnvironmentDialogProps, EnvironmentDraft, LoginRow } from "@/types/dashboard.types";

export function EnvironmentDialog({ title, submitLabel, repoPath, branches, environments, mainBranch, loginRoles, urlRequired, initial, onSave, onClose }: EnvironmentDialogProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const [draft, setDraft] = useState<EnvironmentDraft>(initial ?? { branch: "", parent: mainBranch, baseUrl: "", readOnly: false, protectedPreview: false, bypassSecret: "", copyFrom: mainBranch, logins: {} });
  const [copyTouched, setCopyTouched] = useState(Boolean(initial));
  const [parentTouched, setParentTouched] = useState(Boolean(initial));
  const [parentNote, setParentNote] = useState("");
  const [error, setError] = useState("");

  useEffect(() => {
    dialogRef.current?.showModal();
  }, []);

  const set = (patch: Partial<EnvironmentDraft>) => setDraft((current) => ({ ...current, ...patch }));
  const setLogin = (role: string, patch: Partial<LoginRow>) => setDraft((current) => ({ ...current, logins: { ...current.logins, [role]: { ...(current.logins[role] ?? { email: "", password: "" }), ...patch } } }));
  const chooseParent = (parent: string, byHand: boolean) => {
    if (byHand) setParentTouched(true);
    setDraft((current) => ({ ...current, parent, copyFrom: copyTouched ? current.copyFrom : parent }));
  }

  const chooseBranch = (branch: string) => {
    set({ branch });
    setParentNote("");
    if (!branch || parentTouched) return;
    const depths = environmentDepths(environments.map((env) => ({ branch: env.branch, parent: env.parent ?? undefined })), mainBranch);
    void suggestEnvironmentParent(repoPath, branch, [...depths].map(([candidate, depth]) => ({ branch: candidate, depth }))).then((guess) => {
      setParentNote(guess.message);
      if (guess.branch) chooseParent(guess.branch, false);
    });
  }

  const save = () => {
    const branch = draft.branch.trim();
    if (!branch) return setError("Pick a branch.");
    if (environments.some((env) => env.branch === branch)) return setError(`${branch} already has an environment.`);
    if (!environments.some((env) => env.branch === draft.parent)) return setError("Pick a parent environment.");
    if (urlRequired && !draft.baseUrl.trim()) return setError("Add the live URL.");
    if (draft.baseUrl.trim() && !URL.canParse(draft.baseUrl.trim())) return setError("The live URL must be a full URL, like https://develop.example.com.");
    onSave({ ...draft, branch, baseUrl: draft.baseUrl.trim() });
  }

  return (
    <dialog
      ref={dialogRef}
      onClose={onClose}
      onKeyDown={(event) => {
        if (event.key !== "Enter" || !(event.target instanceof HTMLInputElement)) return;
        event.preventDefault();
        save();
      }}
      className="m-auto w-[min(36rem,calc(100vw-2rem))] rounded-lg border bg-background p-0 text-foreground backdrop:bg-black/50">
      <div className="flex max-h-[85vh] flex-col">
        <div className="border-b px-5 py-4">
          <p className="font-medium">{title}</p>
          <p className="mt-0.5 text-xs text-muted">A long-lived branch with its own URL and logins. It sits under the environment it branched from.</p>
        </div>

        <div className="flex flex-col gap-4 overflow-y-auto px-5 py-4">
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Branch" htmlFor="dialog-branch">
              <BranchSelect id="dialog-branch" value={draft.branch} branches={branches} placeholder="develop" onChange={chooseBranch} required={false}/>
            </Field>
            <Field label="Parent" htmlFor="dialog-parent">
              <Select id="dialog-parent" value={draft.parent} onChange={(event) => chooseParent(event.target.value, true)}>
                {environments.map((env) => (
                  <option key={env.branch} value={env.branch}>
                    {env.branch}
                  </option>
                ))}
              </Select>
              <p className="text-xs text-muted">{parentNote || "Filled in from git once you pick the branch."}</p>
            </Field>
          </div>

          <Field label="Live URL" htmlFor="dialog-url" hint={urlRequired ? undefined : "Needed before a run can use it"}>
            <input id="dialog-url" type="url" value={draft.baseUrl} onChange={(event) => set({ baseUrl: event.target.value })} placeholder="https://develop.example.com" className={inputClass}/>
          </Field>

          <div className="flex flex-col gap-2">
            <label className="flex w-fit cursor-pointer items-center gap-2 text-xs text-muted">
              <input type="checkbox" checked={draft.readOnly} onChange={(event) => set({ readOnly: event.target.checked })} className="accent-foreground"/>
              Read-only: run only tests that change no data
            </label>
            <label className="flex w-fit cursor-pointer items-center gap-2 text-xs text-muted">
              <input type="checkbox" checked={draft.protectedPreview} onChange={(event) => set({ protectedPreview: event.target.checked })} className="accent-foreground"/>
              Behind Vercel Deployment Protection
            </label>
            {draft.protectedPreview && <SecretInput id="dialog-bypass" label="Bypass secret" saved={false} value={draft.bypassSecret} onChange={(bypassSecret) => set({ bypassSecret })}/>}
          </div>

          {loginRoles.length > 0 && (
            <Field label="Logins" htmlFor="dialog-copy-from" hint="Reuse another environment's saved logins, or type new ones">
              <Select
                id="dialog-copy-from"
                value={draft.copyFrom}
                onChange={(event) => {
                  setCopyTouched(true);
                  set({ copyFrom: event.target.value });
                }}
              >
                {environments.map((env) => (
                  <option key={env.branch} value={env.branch}>
                    Copy from {env.branch}
                  </option>
                ))}
                <option value="">Type new logins</option>
              </Select>
            </Field>
          )}
          {!draft.copyFrom &&
            loginRoles.map((role) => (
              <div key={role} className="grid gap-3 sm:grid-cols-2">
                <SecretInput id={`dialog-email-${role}`} label={`${role} email`} type="email" saved={false} value={draft.logins[role]?.email ?? ""} onChange={(email) => setLogin(role, { email })}/>
                <SecretInput id={`dialog-password-${role}`} label={`${role} password`} saved={false} value={draft.logins[role]?.password ?? ""} onChange={(password) => setLogin(role, { password })}/>
              </div>
            ))}

          <FormError message={error}/>
        </div>

        <div className="flex justify-end gap-2 border-t px-5 py-3">
          <button type="button" onClick={() => dialogRef.current?.close()} className={`${secondaryButtonClass} py-1.5`}>
            Cancel
          </button>
          <button type="button" onClick={save} className={`${buttonClass} py-1.5`}>
            {submitLabel}
          </button>
        </div>
      </div>
    </dialog>
  );
}
