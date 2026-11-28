"use client";

import Link from "next/link";

import { useActionState, useState, useTransition, type ChangeEvent } from "react";
import { createProject, listRepoBranches, testLogin, updateProject } from "@/app/actions";
import { BranchSelect, SecretInput } from "@/components/env-fields";
import { EnvironmentDialog } from "@/components/environment-dialog";
import { Field, FormError, GateChoices, Select, inputClass } from "@/components/form";
import { buttonClass } from "@/components/page-header";
import { bypassSecretEnvName, defaultLoginNames, environmentDescendants, loginNames, parentBranch, savedSecretMask, slugify } from "@/lib/helpers";
import type { EditableProject, EnvironmentDraft, EnvironmentRow, EnvironmentSummary, FormState, LoginRow, RoleRow, TestLoginRequest } from "@/types/dashboard.types";
import type { AppConfig, LoginCheckResult } from "@/types/shared.types";

const secondaryButtonClass = "inline-flex items-center justify-center rounded-md border px-3 py-1.5 text-sm font-medium hover:bg-hover";

function initialRoles(config?: AppConfig): RoleRow[] {
  if (!config) return [{ key: 0, name: "admin", loginUrl: "/login", skip: false }];
  return Object.entries(config.roles).map(([name, role], key) => ({ key, originalName: name, name, loginUrl: "skip" in role ? "/login" : role.loginUrl, skip: "skip" in role }));
}

function initialEnvironments(roles: RoleRow[], project?: EditableProject): EnvironmentRow[] {
  const config = project?.config;
  if (!config) return [{ key: 0, branch: "main", parentKey: null, parentTouched: false, copyFromKey: null, baseUrl: "", readOnly: true, protectedPreview: false, bypassSecret: "", logins: {} }];

  const ordered = [...config.environments].sort((a, b) => Number(b.branch === config.mainBranch) - Number(a.branch === config.mainBranch));
  const keyOf = (branch: string | null) => (branch === null ? null : ordered.findIndex((env) => env.branch === branch));
  return ordered.map((env, key) => ({
    key,
    originalBranch: env.branch,
    branch: env.branch,
    parentKey: keyOf(parentBranch(env, config.mainBranch)),
    parentTouched: true,
    copyFromKey: null,
    baseUrl: env.baseUrl ?? "",
    readOnly: env.readOnly,
    protectedPreview: Boolean(env.bypassSecretEnv),
    bypassSecret: env.bypassSecretEnv && project.savedSecrets[env.bypassSecretEnv] ? savedSecretMask : "",
    logins: Object.fromEntries(
      roles
        .filter((role) => !role.skip)
        .map((role) => {
          const names = loginNames(config.slug, env, role.name);
          return [role.key, { email: project.emails[names.emailEnv] ?? "", password: project.savedSecrets[names.passwordEnv] ? savedSecretMask : "" }];
        })
    )
  }));
}

function keyTree(rows: EnvironmentRow[]) {
  return rows.map((row, i) => ({ branch: `k${row.key}`, parent: i === 0 || row.parentKey === null ? undefined : `k${row.parentKey}` }));
}

function parentChoices(rows: EnvironmentRow[], row: EnvironmentRow) {
  const below = environmentDescendants(keyTree(rows), `k${rows[0].key}`, `k${row.key}`);
  return rows.filter((candidate) => candidate.key !== row.key && !below.has(`k${candidate.key}`));
}

function treeOrder(rows: EnvironmentRow[]) {
  const ordered: EnvironmentRow[] = [];
  const visit = (row: EnvironmentRow) => {
    if (ordered.includes(row)) return;
    ordered.push(row);
    rows.filter((child) => child.key !== rows[0].key && child.parentKey === row.key).forEach(visit);
  }
  visit(rows[0]);
  return [...ordered, ...rows.filter((row) => !ordered.includes(row))];
}

export function ProjectForm({ project, branches: initialBranches = [] }: { project?: EditableProject; branches?: string[] }) {
  const config = project?.config;
  const savedSecrets = project?.savedSecrets ?? {};
  const [state, formAction, pending] = useActionState<FormState, FormData>(config ? updateProject.bind(null, config.slug) : createProject, {});
  const [fields, setFields] = useState({
    name: config?.name ?? "",
    repoUrl: config?.repoUrl ?? "",
    repoPath: config?.repoPath ?? ""
  });
  const [roles, setRoles] = useState<RoleRow[]>(() => initialRoles(config));
  const [environments, setEnvironments] = useState<EnvironmentRow[]>(() => initialEnvironments(initialRoles(config), project));
  const [selectedKey, setSelectedKey] = useState(0);
  const [adding, setAdding] = useState(false);
  const [branches, setBranches] = useState(initialBranches);
  const [branchNote, setBranchNote] = useState("");
  const [loadingBranches, startLoadingBranches] = useTransition();
  const slug = config?.slug ?? slugify(fields.name);
  const loginRoles = roles.filter((role) => !role.skip);
  const selected = environments.find((env) => env.key === selectedKey) ?? environments[0];
  const branchOf = (key: number | null) => environments.find((env) => env.key === key)?.branch ?? "";

  const setField = (field: keyof typeof fields) => (event: ChangeEvent<HTMLInputElement>) => setFields({ ...fields, [field]: event.target.value });
  const updateRole = (key: number, patch: Partial<RoleRow>) => setRoles(roles.map((role) => (role.key === key ? { ...role, ...patch } : role)));
  const addRole = () => setRoles([...roles, { key: Math.max(-1, ...roles.map((role) => role.key)) + 1, name: "", loginUrl: "/login", skip: false }]);
  const removeRole = (key: number) => setRoles(roles.filter((role) => role.key !== key));
  const updateEnvironment = (key: number, patch: Partial<EnvironmentRow>) => setEnvironments((rows) => rows.map((env) => (env.key === key ? { ...env, ...patch } : env)));
  const updateLogin = (env: EnvironmentRow, roleKey: number, patch: Partial<LoginRow>) => updateEnvironment(env.key, { logins: { ...env.logins, [roleKey]: { ...(env.logins[roleKey] ?? { email: "", password: "" }), ...patch } } });
  const removeEnvironment = (removed: EnvironmentRow) => {
    setEnvironments((rows) => rows.filter((env) => env.key !== removed.key).map((env) => ({ ...env, parentKey: env.parentKey === removed.key ? removed.parentKey : env.parentKey, copyFromKey: env.copyFromKey === removed.key ? null : env.copyFromKey })));
    setSelectedKey(removed.parentKey ?? environments[0].key);
  }

  const summaries: EnvironmentSummary[] = environments.filter((env) => env.branch).map((env, i) => ({ branch: env.branch, parent: i === 0 ? null : branchOf(env.parentKey) || null, baseUrl: env.baseUrl || null, readOnly: env.readOnly }));

  const addEnvironment = (draft: EnvironmentDraft) => {
    const key = Math.max(-1, ...environments.map((env) => env.key)) + 1;
    const keyFor = (branch: string) => environments.find((env) => env.branch === branch)?.key ?? null;
    const logins = Object.fromEntries(loginRoles.flatMap((role) => (draft.logins[role.name] ? [[role.key, draft.logins[role.name]]] : [])));
    setEnvironments((rows) => [...rows, { key, branch: draft.branch, parentKey: keyFor(draft.parent), parentTouched: true, copyFromKey: draft.copyFrom ? keyFor(draft.copyFrom) : null, baseUrl: draft.baseUrl, readOnly: draft.readOnly, protectedPreview: draft.protectedPreview, bypassSecret: draft.bypassSecret, logins }]);
    setSelectedKey(key);
    setAdding(false);
  }

  const loadBranches = (fetch: boolean) =>
    startLoadingBranches(async () => {
      const result = await listRepoBranches(fields.repoPath, fetch);
      setBranches(result.branches);
      setBranchNote(result.message || (fetch ? `Fetched ${result.branches.length} branches.` : ""));
    });

  const secretNames = (env: EnvironmentRow, role: RoleRow) => {
    const previous = env.originalBranch ? config?.environments.find((candidate) => candidate.branch === env.originalBranch) : undefined;
    const kept = previous && role.originalName ? previous.logins[role.originalName] : undefined;
    return kept ?? defaultLoginNames(slug || "project", env.branch || "branch", role.name || "role");
  }
  const bypassName = (env: EnvironmentRow) => config?.environments.find((candidate) => candidate.branch === env.originalBranch)?.bypassSecretEnv ?? bypassSecretEnvName(slug || "project", env.branch || "branch");

  const serializedRoles = roles.map(({ originalName, name, loginUrl, skip }) => ({ originalName, name, loginUrl, skip }));
  const serializedEnvironments = environments.map((env) => ({
    originalBranch: env.originalBranch,
    branch: env.branch,
    parent: branchOf(env.parentKey),
    copyFrom: branchOf(env.copyFromKey),
    baseUrl: env.baseUrl,
    readOnly: env.readOnly,
    protectedPreview: env.protectedPreview,
    bypassSecret: env.bypassSecret,
    logins: loginRoles.map((role) => ({ role: role.name, email: env.logins[role.key]?.email ?? "", password: env.logins[role.key]?.password ?? "" }))
  }));

  const isMain = selected.key === environments[0].key;
  const taken = environments.filter((other) => other.key !== selected.key).map((other) => other.branch);

  return (
    <form action={formAction} className="flex max-w-2xl flex-col gap-8">
      <Field label="Name" htmlFor="name" hint={slug ? `Saved as qa-apps/${slug}.json` : undefined}>
        <input id="name" name="name" value={fields.name} onChange={setField("name")} placeholder="Synergy QMP" className={inputClass} required/>
      </Field>

      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="GitHub repo" htmlFor="repoUrl" hint="Optional">
          <input id="repoUrl" name="repoUrl" type="url" value={fields.repoUrl} onChange={setField("repoUrl")} placeholder="https://github.com/org/repo" className={inputClass}/>
        </Field>
        <Field label="Local repo path" htmlFor="repoPath" hint="Where the runner reads the code">
          <input id="repoPath" name="repoPath" value={fields.repoPath} onChange={setField("repoPath")} onBlur={() => loadBranches(false)} placeholder="C:/code/synergy-qmp" className={`${inputClass} font-mono`} required/>
        </Field>
      </div>

      <fieldset className="flex flex-col gap-3">
        <legend className="mb-1 text-sm font-medium">
          Roles
          <span className="ml-2 font-normal text-muted">Tests sign in once per role. Every environment uses the same roles.</span>
        </legend>
        {roles.map((role) => (
          <div key={role.key} className="grid gap-3 rounded-lg border p-3 sm:grid-cols-[1fr_1fr_auto] sm:items-end">
            <Field label="Role" htmlFor={`role-${role.key}`}>
              <input id={`role-${role.key}`} value={role.name} onChange={(event) => updateRole(role.key, { name: event.target.value })} placeholder="student" className={inputClass} required/>
            </Field>
            <Field label="Login path" htmlFor={`login-${role.key}`}>
              <input id={`login-${role.key}`} value={role.loginUrl} onChange={(event) => updateRole(role.key, { loginUrl: event.target.value })} disabled={role.skip} className={`${inputClass} disabled:opacity-50`}/>
            </Field>
            <button type="button" onClick={() => removeRole(role.key)} disabled={roles.length === 1} className={`${secondaryButtonClass} disabled:opacity-40`}>
              Remove
            </button>
            <label className="flex w-fit cursor-pointer items-center gap-2 text-xs text-muted sm:col-span-3">
              <input type="checkbox" checked={role.skip} onChange={(event) => updateRole(role.key, { skip: event.target.checked })} className="accent-foreground"/>
              No login (public pages)
            </label>
          </div>
        ))}
        <div>
          <button type="button" onClick={addRole} className={secondaryButtonClass}>
            Add role
          </button>
        </div>
      </fieldset>

      <fieldset className="flex flex-col gap-3">
        <legend className="mb-1 text-sm font-medium">
          Environments
          <span className="ml-2 font-normal text-muted">One per long-lived branch, under the branch it came from. Logins are encrypted in the local database, never written to the project file.</span>
        </legend>

        <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
          <div role="tablist" aria-label="Environments" className="flex flex-wrap gap-1 rounded-lg border bg-panel p-1">
            {treeOrder(environments).map((env) => {
              const active = env.key === selected.key;
              return (
                <button
                  key={env.key}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => setSelectedKey(env.key)}
                  className={`rounded-md px-3 py-1.5 font-mono text-sm ${active ? "bg-background font-medium text-foreground shadow-sm ring-1 ring-line" : "text-muted hover:text-foreground"}`}
                >
                  {env.branch || "new"}
                </button>
              );
            })}
          </div>
          <button type="button" onClick={() => setAdding(true)} disabled={!environments[0].branch} className={`${secondaryButtonClass} disabled:opacity-50`}>
            Add environment
          </button>
        </div>

        <div role="tabpanel" className="flex flex-col gap-4 rounded-lg border p-4">
          <div className="flex items-center justify-between gap-3">
            <p className="text-sm font-medium">
              {isMain ? "Main environment" : "Branch environment"}
              {!isMain && branchOf(selected.parentKey) && <span className="font-normal text-muted"> · branched from {branchOf(selected.parentKey)}</span>}
            </p>
            {!isMain && (
              <button type="button" onClick={() => removeEnvironment(selected)} className={secondaryButtonClass}>
                Remove
              </button>
            )}
          </div>
          <div className={`grid gap-3 ${isMain ? "sm:grid-cols-[12rem_1fr]" : "sm:grid-cols-2"}`}>
            <Field label="Branch" htmlFor={`branch-${selected.key}`}>
              <BranchSelect id={`branch-${selected.key}`} value={selected.branch} branches={branches.filter((branch) => !taken.includes(branch))} placeholder={isMain ? "main" : "develop"} onChange={(branch) => updateEnvironment(selected.key, { branch })}/>
            </Field>
            {!isMain && (
              <Field label="Parent" htmlFor={`parent-${selected.key}`} hint="The environment it branched from">
                <Select id={`parent-${selected.key}`} value={selected.parentKey ?? ""} onChange={(event) => updateEnvironment(selected.key, { parentKey: Number(event.target.value), parentTouched: true })}>
                  {parentChoices(environments, selected).map((choice) => (
                    <option key={choice.key} value={choice.key}>
                      {choice.branch || "(no branch yet)"}
                    </option>
                  ))}
                </Select>
              </Field>
            )}
            <div className={isMain ? "" : "sm:col-span-2"}>
              <Field label="Live URL" htmlFor={`url-${selected.key}`} hint={isMain && !config ? undefined : "Needed before a run can use it"}>
                <input id={`url-${selected.key}`} type="url" value={selected.baseUrl} onChange={(event) => updateEnvironment(selected.key, { baseUrl: event.target.value })} placeholder={isMain ? "https://example.com" : "https://develop.example.com"} className={inputClass} required={isMain && !config}/>
              </Field>
            </div>
          </div>
          <div className="flex flex-col gap-2">
            <label className="flex w-fit cursor-pointer items-center gap-2 text-xs text-muted">
              <input type="checkbox" checked={selected.readOnly} onChange={(event) => updateEnvironment(selected.key, { readOnly: event.target.checked })} className="accent-foreground"/>
              Read-only: run only tests that change no data
            </label>
            <label className="flex w-fit cursor-pointer items-center gap-2 text-xs text-muted">
              <input type="checkbox" checked={selected.protectedPreview} onChange={(event) => updateEnvironment(selected.key, { protectedPreview: event.target.checked })} className="accent-foreground"/>
              Behind Vercel Deployment Protection
            </label>
            {selected.protectedPreview && (
              <SecretInput
                id={`bypass-${selected.key}`}
                label="Bypass secret"
                envName={bypassName(selected)}
                saved={savedSecrets[bypassName(selected)] ?? false}
                value={selected.bypassSecret}
                onChange={(bypassSecret) => updateEnvironment(selected.key, { bypassSecret })}
              />
            )}
          </div>
          {selected.copyFromKey !== null && <p className="rounded-md bg-panel px-3 py-2 text-xs text-muted">When you save, any login left blank here is copied from {branchOf(selected.copyFromKey)}.</p>}
          {loginRoles.map((role) => {
            const names = secretNames(selected, role);
            const login = selected.logins[role.key] ?? { email: "", password: "" };
            return (
              <div key={role.key} className="flex flex-col gap-3 border-t pt-3">
                <p className="text-xs font-medium text-muted">{role.name || "New role"} login</p>
                <div className="grid gap-3 sm:grid-cols-2">
                  <SecretInput id={`email-${selected.key}-${role.key}`} label="Login email" type="email" envName={names.emailEnv} saved={savedSecrets[names.emailEnv] ?? false} value={login.email} onChange={(email) => updateLogin(selected, role.key, { email })}/>
                  <SecretInput id={`password-${selected.key}-${role.key}`} label="Password" envName={names.passwordEnv} saved={savedSecrets[names.passwordEnv] ?? false} value={login.password} onChange={(password) => updateLogin(selected, role.key, { password })}/>
                </div>
                <TestLoginButton
                  request={{
                    slug: config?.slug ?? null,
                    originalBranch: selected.originalBranch ?? null,
                    originalRole: role.originalName ?? null,
                    baseUrl: selected.baseUrl,
                    loginUrl: role.loginUrl,
                    email: login.email,
                    password: login.password,
                    protectedPreview: selected.protectedPreview,
                    bypassSecret: selected.bypassSecret
                  }}
                />
              </div>
            );
          })}
        </div>
        <p className="text-xs text-muted">{loadingBranches ? "Fetching branches…" : branchNote || `${branches.length} branches in the local repo.`}{" "}
          <button type="button" onClick={() => loadBranches(true)} disabled={loadingBranches || !fields.repoPath} className="underline underline-offset-2 hover:text-foreground disabled:opacity-50">
            Fetch branches
          </button>
        </p>
      </fieldset>

      {adding && (
        <EnvironmentDialog
          title="Add an environment"
          submitLabel="Add environment"
          repoPath={fields.repoPath}
          branches={branches.filter((branch) => !environments.some((env) => env.branch === branch))}
          environments={summaries}
          mainBranch={environments[0].branch}
          loginRoles={loginRoles.map((role) => role.name).filter(Boolean)}
          urlRequired={false}
          onSave={addEnvironment}
          onClose={() => setAdding(false)}
        />
      )}

      <GateChoices defaultValue={config?.pauseBefore ?? []} hint="Default for new runs of this project; each run can change it."/>

      <input type="hidden" name="roles" value={JSON.stringify(serializedRoles)}/>
      <input type="hidden" name="environments" value={JSON.stringify(serializedEnvironments)}/>

      <FormError message={state.error}/>

      <div className="flex items-center gap-3">
        <button type="submit" disabled={pending} className={buttonClass}>
          {config ? (pending ? "Saving…" : "Save changes") : pending ? "Creating…" : "Create project"}
        </button>
        {config && (
          <Link href={`/projects/${config.slug}`} className={secondaryButtonClass}>
            Cancel
          </Link>
        )}
      </div>
    </form>
  );
}

export function TestLoginButton({ request }: { request: TestLoginRequest }) {
  const [checked, setChecked] = useState<{ request: string; result: LoginCheckResult } | null>(null);
  const [pending, startTransition] = useTransition();
  const current = JSON.stringify(request);
  const result = checked?.request === current ? checked.result : null;

  const runCheck = () =>
    startTransition(async () => {
      const outcome = await testLogin(request);
      setChecked({ request: current, result: outcome });
    });

  return (
    <div className="flex flex-wrap items-center justify-end gap-3">
      {result && !pending && <span className={`text-xs ${result.ok ? "text-emerald-700 dark:text-emerald-400" : "text-red-700 dark:text-red-300"}`}>{result.message}</span>}
      <button type="button" onClick={runCheck} disabled={pending} className={`${secondaryButtonClass} disabled:opacity-60`}>
        {pending ? "Signing in…" : "Test login"}
      </button>
    </div>
  );
}
