"use client";

import { useActionState, useState, useTransition } from "react";
import { saveJiraSettings, testJiraConnection } from "@/app/actions";
import { Field, FormError, inputClass } from "@/components/form";
import { buttonClass, panelClass, secondaryButtonClass } from "@/components/page-header";
import { savedSecretMask } from "@/lib/helpers";
import type { FormState, JiraSettingsData } from "@/types/dashboard.types";
import type { LoginCheckResult } from "@/types/shared.types";

export function JiraSettings({ data }: { data: JiraSettingsData }) {
  const [state, formAction, pending] = useActionState<FormState, FormData>(saveJiraSettings, {});
  const [baseUrl, setBaseUrl] = useState(data.baseUrl);
  const [email, setEmail] = useState(data.email);
  const [projects, setProjects] = useState(data.projects);
  const [token, setToken] = useState(data.tokenSaved ? savedSecretMask : "");
  const [result, setResult] = useState<LoginCheckResult | null>(null);
  const [testing, startTest] = useTransition();
  const connected = Boolean(data.baseUrl) && data.tokenSaved;

  const test = () =>
    startTest(async () => {
      setResult(await testJiraConnection({ slug: data.slug, baseUrl, email, token, projects }));
    });

  return (
    <form action={formAction} className={`${panelClass} flex max-w-2xl flex-col gap-4 p-4 text-sm`}>
      <input type="hidden" name="slug" value={data.slug}/>
      <div className="flex flex-col gap-1">
        <p className="font-medium">
          Jira <span className="font-normal text-muted">· {connected ? "connected" : "not connected"}</span>
        </p>
        <p className="text-muted">Feature runs read the tickets their branch, PR or pasted criteria mention (like QMP-123) from the projects listed here, and give Plan the description and acceptance criteria. Use your Atlassian email with an API token, or leave the email blank for a Jira Data Center personal access token. All of these are stored encrypted.</p>
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Site URL" htmlFor="jira-url">
          <input id="jira-url" name="baseUrl" type="url" autoComplete="off" value={baseUrl} onChange={(event) => setBaseUrl(event.target.value)} placeholder="https://acme.atlassian.net" className={inputClass}/>
        </Field>
        <Field label="Email" htmlFor="jira-email" hint="Optional">
          <input id="jira-email" name="email" type="email" autoComplete="off" value={email} onChange={(event) => setEmail(event.target.value)} placeholder="you@company.com" className={inputClass}/>
        </Field>
        <Field label="Project keys" htmlFor="jira-projects" hint="Comma-separated">
          <input id="jira-projects" name="projects" autoComplete="off" value={projects} onChange={(event) => setProjects(event.target.value)} placeholder="QMP, OPS" className={`${inputClass} font-mono`}/>
        </Field>
        <Field label="API token" htmlFor="jira-token">
          <input id="jira-token" name="token" type="password" autoComplete="new-password" value={token} onFocus={() => token === savedSecretMask && setToken("")} onBlur={() => !token && data.tokenSaved && setToken(savedSecretMask)} onChange={(event) => setToken(event.target.value)} className={inputClass}/>
        </Field>
      </div>
      <FormError message={state.error}/>
      {result && <p className={`text-xs ${result.ok ? "text-emerald-700 dark:text-emerald-400" : "text-red-700 dark:text-red-300"}`}>{result.message}</p>}
      <div className="flex flex-wrap items-center justify-end gap-2">
        {connected && (
          <button type="submit" name="intent" value="remove" disabled={pending} className={`${secondaryButtonClass} py-1.5`}>
            Remove
          </button>
        )}
        <button type="button" onClick={test} disabled={testing || !baseUrl || !token || !projects.trim()} className={`${secondaryButtonClass} py-1.5 disabled:opacity-50`}>
          {testing ? "Testing…" : "Test connection"}
        </button>
        <button type="submit" name="intent" value="save" disabled={pending} className={`${buttonClass} py-1.5`}>
          {pending ? "Saving…" : "Save Jira"}
        </button>
      </div>
    </form>
  );
}
