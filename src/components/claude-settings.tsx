"use client";

import { useActionState, useState, useTransition } from "react";
import { saveClaudeSettings, testClaudeConnection } from "@/app/actions";
import { Choice, Field, FormError, Select, inputClass } from "@/components/form";
import { buttonClass, panelClass, secondaryButtonClass } from "@/components/page-header";
import { claudeModeLabel, modelChoices, modelLabel, savedSecretMask } from "@/lib/helpers";
import type { ClaudeSettingsData, FormState } from "@/types/dashboard.types";
import type { ClaudeMode, GatewayAuth, GatewayModels, LoginCheckResult } from "@/types/shared.types";

const modeDetails: Record<ClaudeMode, string> = {
  login: "The account signed in to Claude Code on this machine.",
  api_key: "A Claude Console API key, billed per token to its organization.",
  gateway: "Your organization's LLM gateway, with the key it issued you."
}

function SecretInput({ id, name, saved, value, onChange }: { id: string; name: string; saved: boolean; value: string; onChange: (value: string) => void }) {
  return (
    <input id={id} name={name} type="password" autoComplete="new-password" value={value} onFocus={() => value === savedSecretMask && onChange("")} onBlur={() => !value && saved && onChange(savedSecretMask)} onChange={(event) => onChange(event.target.value)} className={inputClass}/>
  );
}

export function ClaudeSettings({ data }: { data: ClaudeSettingsData }) {
  const [state, formAction, pending] = useActionState<FormState, FormData>(saveClaudeSettings, {});
  const [mode, setMode] = useState<ClaudeMode>(data.mode);
  const [apiKey, setApiKey] = useState(data.apiKeySaved ? savedSecretMask : "");
  const [baseUrl, setBaseUrl] = useState(data.baseUrl);
  const [gatewayKey, setGatewayKey] = useState(data.gatewayKeySaved ? savedSecretMask : "");
  const [auth, setAuth] = useState<GatewayAuth>(data.auth);
  const [models, setModels] = useState<GatewayModels>(data.models);
  const [result, setResult] = useState<LoginCheckResult | null>(null);
  const [testing, startTest] = useTransition();
  const anySaved = data.apiKeySaved || data.gatewayKeySaved;
  const ready = mode === "login" || (mode === "api_key" ? Boolean(apiKey) : Boolean(baseUrl && gatewayKey));

  const test = () =>
    startTest(async () => {
      setResult(null);
      setResult(await testClaudeConnection({ slug: data.slug, mode, apiKey, baseUrl, gatewayKey, auth, opus: models.opus ?? "", sonnet: models.sonnet ?? "", haiku: models.haiku ?? "" }));
    });

  return (
    <form action={formAction} className={`${panelClass} flex max-w-2xl flex-col gap-4 p-4 text-sm`}>
      <input type="hidden" name="slug" value={data.slug}/>
      <div className="flex flex-col gap-1">
        <p className="font-medium">
          Claude connection <span className="font-normal text-muted">· {claudeModeLabel(data.mode)}</span>
        </p>
        <p className="text-muted">How Plan, Write and Repair reach Claude for this project. Keys are stored encrypted, and both stay saved, so you can switch between them. Test runs one short Haiku request.</p>
      </div>

      <fieldset className="grid gap-3 sm:grid-cols-3">
        {(["login", "api_key", "gateway"] as const).map((option) => (
          <Choice key={option} name="mode" value={option} checked={mode === option} onChange={() => setMode(option)} title={claudeModeLabel(option)} detail={modeDetails[option]}/>
        ))}
      </fieldset>

      {mode === "api_key" && (
        <Field label="API key" htmlFor="claude-api-key" hint="From platform.claude.com">
          <SecretInput id="claude-api-key" name="apiKey" saved={data.apiKeySaved} value={apiKey} onChange={setApiKey}/>
        </Field>
      )}

      {mode === "gateway" && (
        <>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Gateway URL" htmlFor="claude-gateway-url">
              <input id="claude-gateway-url" name="baseUrl" type="url" autoComplete="off" value={baseUrl} onChange={(event) => setBaseUrl(event.target.value)} placeholder="https://llm-gateway.example.com" className={inputClass}/>
            </Field>
            <Field label="Gateway key" htmlFor="claude-gateway-key">
              <SecretInput id="claude-gateway-key" name="gatewayKey" saved={data.gatewayKeySaved} value={gatewayKey} onChange={setGatewayKey}/>
            </Field>
            <Field label="Key header" htmlFor="claude-gateway-auth" hint="Ask your gateway team">
              <Select id="claude-gateway-auth" name="auth" value={auth} onChange={(event) => setAuth(event.target.value === "x-api-key" ? "x-api-key" : "bearer")}>
                <option value="bearer">Authorization: Bearer</option>
                <option value="x-api-key">x-api-key</option>
              </Select>
            </Field>
          </div>
          <div className="flex flex-col gap-2">
            <p className="text-xs text-muted">Model names, only if your gateway renames them. Blank uses Claude Code&apos;s own model for that choice.</p>
            <div className="grid gap-4 sm:grid-cols-3">
              {modelChoices.map((choice) => (
                <Field key={choice} label={modelLabel(choice)} htmlFor={`claude-model-${choice}`}>
                  <input id={`claude-model-${choice}`} name={choice} autoComplete="off" value={models[choice] ?? ""} onChange={(event) => setModels({ ...models, [choice]: event.target.value })} className={`${inputClass} font-mono`}/>
                </Field>
              ))}
            </div>
          </div>
        </>
      )}

      <FormError message={state.error}/>
      {result && <p className={`text-xs ${result.ok ? "text-emerald-700 dark:text-emerald-400" : "text-red-700 dark:text-red-300"}`}>{result.message}</p>}
      <div className="flex flex-wrap items-center justify-end gap-2">
        {anySaved && (
          <button type="submit" name="intent" value="remove" disabled={pending} className={`${secondaryButtonClass} py-1.5`}>
            Remove keys
          </button>
        )}
        <button type="button" onClick={test} disabled={testing || !ready} className={`${secondaryButtonClass} py-1.5 disabled:opacity-50`}>
          {testing ? "Testing…" : "Test connection"}
        </button>
        <button type="submit" name="intent" value="save" disabled={pending} className={`${buttonClass} py-1.5`}>
          {pending ? "Saving…" : "Save connection"}
        </button>
      </div>
    </form>
  );
}
