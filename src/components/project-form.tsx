"use client";

import Link from "next/link";

import { useActionState, useEffect, useRef, useState, useTransition, type ChangeEvent, type KeyboardEvent, type ReactNode } from "react";
import { flushSync } from "react-dom";
import { createProject, listRepoBranches, testLogin, updateProject } from "@/app/actions";
import { BranchSelect, SecretInput } from "@/components/env-fields";
import { EnvironmentDialog } from "@/components/environment-dialog";
import { Field, FormError, GateChoices, Select, Switch, inputClass } from "@/components/form";
import { PlusIcon, TrashIcon } from "@/components/icons";
import { buttonClass } from "@/components/page-header";
import { bypassSecretEnvName, defaultLoginNames, environmentDescendants, loginNames, parentBranch, projectSettingsTabs, savedSecretMask, settingsTabLabel, slugify } from "@/lib/helpers";
import type { EditableProject, EnvironmentDraft, EnvironmentRow, EnvironmentSummary, FormState, LoginRow, RoleRow, SettingsPanel, TestLoginRequest } from "@/types/dashboard.types";
import type { AppConfig, LoginCheckResult } from "@/types/shared.types";

const secondaryButtonClass = "inline-flex items-center justify-center rounded-md border px-3 py-1.5 text-sm font-medium hover:bg-hover";

const roleColumns = "sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_7rem_2rem]";

const loginColumns = "sm:grid-cols-[8rem_minmax(0,1fr)_minmax(0,1fr)_6.5rem]";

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

function environmentDepth(rows: EnvironmentRow[], row: EnvironmentRow) {
  if (row.key === rows[0].key) return 0;
  let depth = 1;
  let parent = rows.find((candidate) => candidate.key === row.parentKey);
  while (parent && parent.key !== rows[0].key && depth < rows.length) {
    depth += 1;
    parent = rows.find((candidate) => candidate.key === parent?.parentKey);
  }
  return depth;
}

function rememberTab(tab: string) {
  const url = new URL(window.location.href);
  url.searchParams.set("tab", tab);
  window.history.replaceState(null, "", url);
}

function TabPanel({ id, active, intro, children }: { id: string; active: boolean; intro?: string; children: ReactNode }) {
  return (
    <section id={`settings-panel-${id}`} role="tabpanel" aria-labelledby={`settings-tab-${id}`} data-tab={id} hidden={!active} className="flex flex-col gap-4">
      {intro && <p className="max-w-2xl text-sm text-muted">{intro}</p>}
      {children}
    </section>
  );
}

export function ProjectForm({ project, branches: initialBranches = [], initialTab, panels = [] }: { project?: EditableProject; branches?: string[]; initialTab?: string; panels?: SettingsPanel[] }) {
  const config = project?.config;
  const editing = Boolean(config);
  const savedSecrets = project?.savedSecrets ?? {};
  const [state, formAction, pending] = useActionState<FormState, FormData>(config ? updateProject.bind(null, config.slug) : createProject, {});
  const [fields, setFields] = useState({
    name: config?.name ?? "",
    repoUrl: config?.repoUrl ?? "",
    repoPath: config?.repoPath ?? ""
  });
  const tabs = [...projectSettingsTabs.map((id) => ({ id: id as string, label: settingsTabLabel(id) })), ...panels.map(({ id, label }) => ({ id, label }))];
  const [tab, setTab] = useState(() => tabs.find((candidate) => candidate.id === initialTab)?.id ?? "general");
  const [roles, setRoles] = useState<RoleRow[]>(() => initialRoles(config));
  const [environments, setEnvironments] = useState<EnvironmentRow[]>(() => initialEnvironments(initialRoles(config), project));
  const [selectedKey, setSelectedKey] = useState(0);
  const [adding, setAdding] = useState(false);
  const [branches, setBranches] = useState(initialBranches);
  const [branchNote, setBranchNote] = useState("");
  const [loadingBranches, startLoadingBranches] = useTransition();
  const formRef = useRef<HTMLFormElement>(null);
  const slug = config?.slug ?? slugify(fields.name);
  const loginRoles = roles.filter((role) => !role.skip);
  const selected = environments.find((env) => env.key === selectedKey) ?? environments[0];
  const branchOf = (key: number | null) => environments.find((env) => env.key === key)?.branch ?? "";
  const onProjectTab = projectSettingsTabs.some((id) => id === tab);

  useEffect(() => {
    const form = formRef.current;
    if (!form) return;
    let revealed = false;
    const reveal = (event: Event) => {
      const panel = event.target instanceof Element ? event.target.closest<HTMLElement>("[data-tab]")?.dataset.tab : undefined;
      if (revealed || !panel) return;
      revealed = true;
      queueMicrotask(() => {
        revealed = false;
      });
      flushSync(() => setTab(panel));
      if (editing) rememberTab(panel);
    }
    form.addEventListener("invalid", reveal, true);
    return () => form.removeEventListener("invalid", reveal, true);
  }, [editing]);

  const chooseTab = (next: string) => {
    setTab(next);
    if (editing) rememberTab(next);
  }

  const moveTab = (event: KeyboardEvent<HTMLDivElement>) => {
    const step = { ArrowRight: 1, ArrowLeft: -1 }[event.key];
    if (!step) return;
    event.preventDefault();
    const next = tabs[(tabs.findIndex((candidate) => candidate.id === tab) + step + tabs.length) % tabs.length];
    chooseTab(next.id);
    event.currentTarget.querySelector<HTMLElement>(`#settings-tab-${next.id}`)?.focus();
  }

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
    <div className="flex flex-col gap-6">
      <div role="tablist" aria-label="Project settings" onKeyDown={moveTab} className="flex flex-wrap gap-x-6 border-b">
        {tabs.map(({ id, label }) => {
          const active = id === tab;
          const count = id === "roles" ? roles.length : id === "environments" ? environments.length : null;
          const connected = panels.find((panel) => panel.id === id)?.connected;
          return (
            <button
              key={id}
              id={`settings-tab-${id}`}
              type="button"
              role="tab"
              aria-selected={active}
              aria-controls={`settings-panel-${id}`}
              tabIndex={active ? 0 : -1}
              onClick={() => chooseTab(id)}
              className={`-mb-px flex items-center gap-1.5 border-b-2 py-2.5 text-sm ${active ? "border-accent font-medium text-foreground" : "border-transparent text-muted hover:text-foreground"}`}
            >
              {label}
              {count !== null && <span className="rounded-full bg-hover px-1.5 text-[11px] font-normal text-muted tabular-nums">{count}</span>}
              {connected !== undefined && (
                <>
                  <span aria-hidden className={`size-1.5 rounded-full ${connected ? "bg-emerald-500" : "bg-zinc-400 dark:bg-zinc-500"}`}/>
                  <span className="sr-only">{connected ? "connected" : "not connected"}</span>
                </>
              )}
            </button>
          );
        })}
      </div>

      <form ref={formRef} action={formAction} hidden={!onProjectTab} className="flex flex-col gap-8">
        <TabPanel id="general" active={tab === "general"} intro="The app's name and where its code lives.">
          <div className="flex max-w-2xl flex-col gap-5 rounded-xl border p-6">
            <Field label="Name" htmlFor="name" note={slug ? <>Saved as <span className="font-mono">qa-apps/{slug}.json</span></> : undefined}>
              <input id="name" name="name" value={fields.name} onChange={setField("name")} placeholder="Synergy QMP" className={inputClass} required/>
            </Field>
            <Field label="GitHub repo" htmlFor="repoUrl" hint="Optional">
              <input id="repoUrl" name="repoUrl" type="url" value={fields.repoUrl} onChange={setField("repoUrl")} placeholder="https://github.com/org/repo" className={inputClass}/>
            </Field>
            <Field
              label="Local repo path"
              htmlFor="repoPath"
              note={
                <>
                  Where the runner reads the code. {loadingBranches ? "Fetching branches…" : branchNote || `${branches.length} branches in the local repo.`}{" "}
                  <button type="button" onClick={() => loadBranches(true)} disabled={loadingBranches || !fields.repoPath} className="underline underline-offset-2 hover:text-foreground disabled:opacity-50">
                    Fetch branches
                  </button>
                </>
              }
            >
              <input id="repoPath" name="repoPath" value={fields.repoPath} onChange={setField("repoPath")} onBlur={() => loadBranches(false)} placeholder="C:/code/synergy-qmp" className={`${inputClass} font-mono`} required/>
            </Field>
          </div>
        </TabPanel>

        <TabPanel id="roles" active={tab === "roles"} intro="Tests sign in once per role. Every environment uses the same roles.">
          <div className="max-w-3xl overflow-hidden rounded-xl border">
            <div className={`hidden gap-3 border-b bg-sidebar px-5 py-2.5 text-xs font-medium text-muted sm:grid ${roleColumns}`}>
              <span>Role</span>
              <span>Login path</span>
              <span>Public pages</span>
              <span/>
            </div>
            {roles.map((role) => (
              <div key={role.key} className={`grid gap-3 border-b px-5 py-3.5 sm:items-center ${roleColumns}`}>
                <input aria-label="Role name" value={role.name} onChange={(event) => updateRole(role.key, { name: event.target.value })} placeholder="student" className={inputClass} required/>
                <input aria-label={`${role.name || "New role"} login path`} value={role.loginUrl} onChange={(event) => updateRole(role.key, { loginUrl: event.target.value })} disabled={role.skip} className={`${inputClass} font-mono disabled:opacity-50`}/>
                <label className="flex w-fit cursor-pointer items-center gap-2 text-sm text-muted">
                  <input type="checkbox" checked={role.skip} onChange={(event) => updateRole(role.key, { skip: event.target.checked })} className="accent-accent"/>
                  No login
                </label>
                <button
                  type="button"
                  onClick={() => removeRole(role.key)}
                  disabled={roles.length === 1}
                  aria-label={`Remove ${role.name || "role"}`}
                  title="Remove role"
                  className="flex size-8 items-center justify-center rounded-md text-subtle hover:bg-hover hover:text-foreground disabled:opacity-40 disabled:hover:bg-transparent"
                >
                  <TrashIcon/>
                </button>
              </div>
            ))}
            <div className="px-5 py-3">
              <button type="button" onClick={addRole} className="inline-flex items-center gap-1.5 py-1 text-sm font-medium hover:text-accent-text">
                <PlusIcon/>
                Add role
              </button>
            </div>
          </div>
        </TabPanel>

        <TabPanel id="environments" active={tab === "environments"} intro="One per long-lived branch, under the branch it came from.">
          <div className="flex flex-col gap-6 lg:flex-row lg:items-start">
            <div className="flex flex-col gap-2 lg:w-64 lg:shrink-0">
              {treeOrder(environments).map((env) => {
                const active = env.key === selected.key;
                const depth = environmentDepth(environments, env);
                const ready = loginRoles.filter((role) => env.logins[role.key]?.email && env.logins[role.key]?.password).length;
                const loginBadge = env.copyFromKey !== null ? `logins from ${branchOf(env.copyFromKey)}` : `${ready} of ${loginRoles.length} logins`;
                const badges = [env.readOnly && "read-only", env.protectedPreview && "protected", loginRoles.length > 0 && loginBadge].filter((badge): badge is string => Boolean(badge));
                return (
                  <div key={env.key} className="flex" style={{ paddingLeft: depth > 1 ? `${(depth - 1) * 1.25}rem` : undefined }}>
                    {depth > 0 && <span aria-hidden className="mb-auto ml-3 h-8 w-3 shrink-0 rounded-bl-md border-b border-l"/>}
                    <button
                      type="button"
                      aria-current={active || undefined}
                      onClick={() => setSelectedKey(env.key)}
                      className={`flex min-w-0 flex-1 flex-col gap-1.5 rounded-lg border p-3.5 text-left ${depth > 0 ? "mt-2" : ""} ${active ? "border-accent ring-1 ring-accent" : "hover:bg-hover"}`}
                    >
                      <span className="flex items-center justify-between gap-2">
                        <span className="truncate font-mono text-sm font-medium">{env.branch || "new"}</span>
                        <span className="shrink-0 text-[11px] text-subtle">{depth === 0 ? "Main" : branchOf(env.parentKey) && `from ${branchOf(env.parentKey)}`}</span>
                      </span>
                      <span className={`truncate text-xs ${env.baseUrl ? "text-muted" : "text-amber-700 dark:text-amber-300"}`}>{env.baseUrl ? env.baseUrl.replace(/^https?:\/\//, "") : "No live URL yet"}</span>
                      {badges.length > 0 && (
                        <span className="flex flex-wrap gap-1.5">
                          {badges.map((badge) => (
                            <span key={badge} className="rounded bg-hover px-1.5 py-0.5 text-[11px] text-muted">
                              {badge}
                            </span>
                          ))}
                        </span>
                      )}
                    </button>
                  </div>
                );
              })}
              <button type="button" onClick={() => setAdding(true)} disabled={!environments[0].branch} className="flex items-center justify-center gap-1.5 rounded-lg border border-dashed p-3 text-sm font-medium text-muted hover:bg-hover hover:text-foreground disabled:opacity-50">
                <PlusIcon/>
                Add environment
              </button>
            </div>

            <div className="min-w-0 flex-1 overflow-hidden rounded-xl border">
              <div className="flex flex-wrap items-center justify-between gap-3 border-b px-6 py-4">
                <div className="flex flex-wrap items-baseline gap-x-2.5">
                  <h3 className="font-mono text-base font-medium">{selected.branch || "New environment"}</h3>
                  <span className="text-sm text-muted">{isMain ? "Main environment" : branchOf(selected.parentKey) ? `branched from ${branchOf(selected.parentKey)}` : "Branch environment"}</span>
                </div>
                {!isMain && (
                  <button type="button" onClick={() => removeEnvironment(selected)} className="rounded-md px-2.5 py-1.5 text-sm font-medium text-red-700 hover:bg-red-500/10 dark:text-red-300">
                    Remove
                  </button>
                )}
              </div>

              <div className="flex flex-col gap-5 border-b px-6 py-5">
                <div className={`grid gap-4 ${isMain ? "sm:grid-cols-[12rem_1fr]" : "sm:grid-cols-2"}`}>
                  <Field label="Branch" htmlFor={`branch-${selected.key}`}>
                    <BranchSelect id={`branch-${selected.key}`} value={selected.branch} branches={branches.filter((branch) => !taken.includes(branch))} placeholder={isMain ? "main" : "develop"} onChange={(branch) => updateEnvironment(selected.key, { branch })}/>
                  </Field>
                  {!isMain && (
                    <Field label="Parent" htmlFor={`parent-${selected.key}`}>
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
                    <Field label="Live URL" htmlFor={`url-${selected.key}`} note={isMain && !config ? undefined : "Needed before a run can use it"}>
                      <input id={`url-${selected.key}`} type="url" value={selected.baseUrl} onChange={(event) => updateEnvironment(selected.key, { baseUrl: event.target.value })} placeholder={isMain ? "https://example.com" : "https://develop.example.com"} className={inputClass} required={isMain && !config}/>
                    </Field>
                  </div>
                </div>

                <div className="flex flex-col divide-y rounded-lg border">
                  <div className="px-4 py-3.5">
                    <Switch title="Read-only" detail="Run only tests that change no data." checked={selected.readOnly} onChange={(readOnly) => updateEnvironment(selected.key, { readOnly })}/>
                  </div>
                  <div className="flex flex-col gap-3 px-4 py-3.5">
                    <Switch title="Vercel Deployment Protection" detail="Send a bypass secret with every request." checked={selected.protectedPreview} onChange={(protectedPreview) => updateEnvironment(selected.key, { protectedPreview })}/>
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
                </div>
                {selected.copyFromKey !== null && <p className="rounded-md bg-panel px-3 py-2 text-xs text-muted">When you save, any login left blank here is copied from {branchOf(selected.copyFromKey)}.</p>}
              </div>

              <div className="flex flex-col gap-3 px-6 py-5">
                <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
                  <h4 className="text-sm font-semibold">Test logins</h4>
                  <span className="text-xs text-subtle">Encrypted in the local database, never written to the project file.</span>
                </div>
                {loginRoles.length === 0 ? (
                  <p className="text-sm text-muted">Every role is public, so this environment needs no logins.</p>
                ) : (
                  <div className="overflow-hidden rounded-lg border">
                    <div className={`hidden gap-3 border-b bg-sidebar px-4 py-2.5 text-xs font-medium text-muted sm:grid ${loginColumns}`}>
                      <span>Role</span>
                      <span>Email</span>
                      <span>Password</span>
                      <span/>
                    </div>
                    {loginRoles.map((role) => {
                      const names = secretNames(selected, role);
                      const login = selected.logins[role.key] ?? { email: "", password: "" };
                      const roleName = role.name || "New role";
                      return (
                        <div key={role.key} className={`grid gap-3 border-b px-4 py-3 last:border-b-0 sm:items-center ${loginColumns}`}>
                          <div className="flex min-w-0 flex-col">
                            <span className="truncate text-sm font-medium">{roleName}</span>
                            <span className="truncate font-mono text-[11px] text-subtle">{role.loginUrl}</span>
                          </div>
                          <input
                            id={`email-${selected.key}-${role.key}`}
                            type="email"
                            aria-label={`${roleName} email`}
                            title={names.emailEnv}
                            value={login.email}
                            onChange={(event) => updateLogin(selected, role.key, { email: event.target.value })}
                            autoComplete="off"
                            placeholder={savedSecrets[names.emailEnv] ? "Saved, blank keeps it" : "Not set"}
                            className={inputClass}
                          />
                          <input
                            id={`password-${selected.key}-${role.key}`}
                            type="password"
                            aria-label={`${roleName} password`}
                            title={names.passwordEnv}
                            value={login.password}
                            onChange={(event) => updateLogin(selected, role.key, { password: event.target.value })}
                            onFocus={(event) => login.password === savedSecretMask && event.target.select()}
                            autoComplete="new-password"
                            placeholder={savedSecrets[names.passwordEnv] ? "Saved, blank keeps it" : "Not set"}
                            className={inputClass}
                          />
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
                )}
              </div>
            </div>
          </div>
        </TabPanel>

        <TabPanel id="gates" active={tab === "gates"}>
          <div className="max-w-3xl rounded-xl border p-6">
            <GateChoices defaultValue={config?.pauseBefore ?? []} hint="Default for new runs of this project; each run can change it."/>
          </div>
        </TabPanel>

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

        <input type="hidden" name="roles" value={JSON.stringify(serializedRoles)}/>
        <input type="hidden" name="environments" value={JSON.stringify(serializedEnvironments)}/>

        <div className="sticky bottom-4 z-10 flex flex-wrap items-center justify-between gap-3 rounded-xl border bg-background/95 px-4 py-3 shadow-lg shadow-black/5 backdrop-blur">
          {state.error ? <FormError message={state.error}/> : <span className="text-sm text-muted">{config ? "General, Roles, Environments and Review gates save together." : `Creates qa-apps/${slug || "<name>"}.json.`}</span>}
          <div className="flex items-center gap-2">
            {config && (
              <Link href={`/projects/${config.slug}`} className={secondaryButtonClass}>
                Cancel
              </Link>
            )}
            <button type="submit" disabled={pending} className={buttonClass}>
              {config ? (pending ? "Saving…" : "Save changes") : pending ? "Creating…" : "Create project"}
            </button>
          </div>
        </div>
      </form>

      {panels.map((panel) => (
        <TabPanel key={panel.id} id={panel.id} active={tab === panel.id}>
          {panel.content}
        </TabPanel>
      ))}
    </div>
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
    <>
      <button type="button" onClick={runCheck} disabled={pending} className="inline-flex w-fit items-center justify-center justify-self-start rounded-md border px-2.5 py-1.5 text-xs font-medium hover:bg-hover disabled:opacity-60 sm:justify-self-end">
        {pending ? "Signing in…" : "Test login"}
      </button>
      {result && !pending && <p className={`text-xs sm:col-span-4 ${result.ok ? "text-emerald-700 dark:text-emerald-400" : "text-red-700 dark:text-red-300"}`}>{result.message}</p>}
    </>
  );
}
