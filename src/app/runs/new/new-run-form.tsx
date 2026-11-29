"use client";

import { useActionState, useState, useTransition } from "react";
import { Choice, Field, FormError, GateChoices, Select, inputClass } from "@/components/form";
import { buttonClass } from "@/components/page-header";
import { EnvironmentDialog } from "@/components/environment-dialog";
import { RefCombobox } from "@/components/ref-combobox";
import { detectParent, startRun } from "@/app/actions";
import { claudeSteps, defaultMaxTests, defaultStepModels, draftFromForm, estimateRun, formatCost, modelChoices, modelLabel, newEnvironmentValue, pluralize, stepLabel, testScopeDetail, testScopeLabel, testScopes } from "@/lib/helpers";
import type { AppOption, EnvironmentDraft, FormState, ParentGuess, RunCostSample, RunDraft, RunEstimate } from "@/types/dashboard.types";
import type { Scenario } from "@/types/shared.types";

export function NewRunForm({ apps, initialApp, initialScenario, initialEnvironment, costSamples }: { apps: AppOption[]; initialApp?: string; initialScenario?: Scenario; initialEnvironment?: string; costSamples: RunCostSample[] }) {
  const [state, formAction, pending] = useActionState<FormState, FormData>(startRun, {});
  const [appSlug, setAppSlug] = useState(apps.find((option) => option.slug === initialApp)?.slug ?? apps[0]?.slug ?? "");
  const [scenario, setScenario] = useState<Scenario>(initialScenario ?? "codebase");
  const [draft, setDraft] = useState<Pick<RunDraft, "depth" | "maxTests" | "models">>({ depth: "base", maxTests: null, models: defaultStepModels });
  const app = apps.find((option) => option.slug === appSlug);
  const estimate = estimateRun(costSamples, { app: appSlug, scenario, ...draft });

  if (apps.length === 0 || !app) {
    return <p className="text-sm text-muted">No projects yet. Add one first.</p>;
  }

  return (
    <form action={formAction} onChange={(event) => setDraft(draftFromForm(new FormData(event.currentTarget)))} className="flex max-w-2xl flex-col gap-8">
      <Field label="Project" htmlFor="app">
        <Select id="app" name="app" value={appSlug} onChange={(event) => setAppSlug(event.target.value)}>
          {apps.map((option) => (
            <option key={option.slug} value={option.slug}>
              {option.name}
            </option>
          ))}
        </Select>
        <p className="text-xs text-muted">Tests sign in as {app.roles.join(", ")}.</p>
      </Field>

      <fieldset className="flex flex-col gap-2">
        <legend className="mb-2 text-sm font-medium">What to test</legend>
        <div className="grid gap-3 sm:grid-cols-3">
          <Choice name="scenario" value="codebase" checked={scenario === "codebase"} onChange={() => setScenario("codebase")} title="Entire branch" detail="All code on one environment. Core flows first."/>
          <Choice name="scenario" value="feature" checked={scenario === "feature"} onChange={() => setScenario("feature")} title="A feature" detail="A branch, PR or commit range, tested on its parent environment."/>
          <Choice name="scenario" value="smoke" checked={scenario === "smoke"} onChange={() => setScenario("smoke")} title="Smoke" detail="Replay the suite tests merged into one environment. No Claude cost."/>
        </div>
      </fieldset>

      <fieldset className="flex flex-col gap-2">
        <legend className="mb-2 text-sm font-medium">Tests</legend>
        <div className="grid gap-3 sm:grid-cols-3">
          {testScopes.map((scope) => (
            <Choice key={scope} name="testScope" value={scope} defaultChecked={scope === "both"} title={testScopeLabel(scope)} detail={testScopeDetail(scope, scenario)}/>
          ))}
        </div>
      </fieldset>

      {scenario === "codebase" && <EntireBranchFields key={appSlug} app={app} initialEnvironment={initialEnvironment}/>}
      {scenario === "feature" && <FeatureFields key={appSlug} app={app}/>}
      {scenario === "smoke" && (
        <Field label="Environment" htmlFor="environment" hint="Suite tests whose commits are merged into this branch">
          <EnvironmentSelect key={appSlug} app={app} defaultValue={initialEnvironment}/>
        </Field>
      )}

      {scenario !== "smoke" && (
        <>
          <fieldset className="flex flex-col gap-2">
            <legend className="mb-2 text-sm font-medium">Depth</legend>
            <div className="grid gap-3 sm:grid-cols-2">
              <Choice name="depth" value="base" defaultChecked title="Base cases" detail="The main path each change is meant to support."/>
              <Choice name="depth" value="base_edge" title="Base + edge cases" detail="Adds invalid input, empty states, permissions and errors."/>
            </div>
          </fieldset>

          <Field label="Max tests" htmlFor="maxTests" hint={`Claude ranks cases by risk and keeps the top N (default ${defaultMaxTests})`}>
            <input id="maxTests" name="maxTests" type="number" min={1} max={100} placeholder={String(defaultMaxTests)} className={`${inputClass} sm:max-w-40`}/>
          </Field>

          <fieldset className="flex flex-col gap-2">
            <legend className="mb-2 text-sm font-medium">
              Models
              <span className="ml-2 font-normal text-muted">Write runs the longest, so it drives most of the cost</span>
            </legend>
            <div className="grid gap-4 sm:grid-cols-3">
              {claudeSteps.map((step) => (
                <Field key={step} label={stepLabel(step)} htmlFor={`model-${step}`}>
                  <Select id={`model-${step}`} name={step} defaultValue={defaultStepModels[step] ?? "default"}>
                    {modelChoices.map((choice) => (
                      <option key={choice} value={choice}>
                        {modelLabel(choice)}
                      </option>
                    ))}
                    <option value="default">{modelLabel(undefined)}</option>
                  </Select>
                </Field>
              ))}
            </div>
          </fieldset>

          <GateChoices key={appSlug} defaultValue={app.pauseBefore} hint="Pause before these steps to check the work, then press Continue. Before Write you can edit the plan."/>

          <EstimateNote estimate={estimate}/>
        </>
      )}

      <FormError message={state.error}/>

      <div>
        <button type="submit" disabled={pending} className={buttonClass}>
          {pending ? "Starting…" : "Start run"}
        </button>
      </div>
    </form>
  );
}

function environmentLabel(env: AppOption["environments"][number], mainBranch: string) {
  const notes = [env.branch === mainBranch ? "main" : null, env.readOnly ? "read-only" : null, env.baseUrl ? null : "no URL yet"].filter(Boolean);
  return notes.length > 0 ? `${env.branch} (${notes.join(", ")})` : env.branch;
}

function startingEnvironment(app: AppOption, requested?: string) {
  if (app.environments.some((env) => env.branch === requested)) return requested!;
  const main = app.environments.find((env) => env.branch === app.mainBranch);
  return main?.baseUrl ? main.branch : (app.environments.find((env) => env.baseUrl)?.branch ?? app.mainBranch);
}

function EnvironmentSelect({ app, defaultValue, value, onChange, allowNew, newLabel }: { app: AppOption; defaultValue?: string; value?: string; onChange?: (value: string) => void; allowNew?: boolean; newLabel?: string }) {
  const fallback = startingEnvironment(app, defaultValue);
  return (
    <Select id="environment" name="environment" {...(value === undefined ? { defaultValue: fallback } : { value })} onChange={(event) => onChange?.(event.target.value)}>
      {app.environments.map((env) => (
        <option key={env.branch} value={env.branch}>
          {environmentLabel(env, app.mainBranch)}
        </option>
      ))}
      {allowNew && <option value={newEnvironmentValue}>{newLabel ?? "Add a branch environment…"}</option>}
    </Select>
  );
}

function EntireBranchFields({ app, initialEnvironment }: { app: AppOption; initialEnvironment?: string }) {
  const [environment, setEnvironment] = useState(startingEnvironment(app, initialEnvironment));
  const [previous, setPrevious] = useState(environment);
  const [draft, setDraft] = useState<EnvironmentDraft | null>(null);
  const [dialogOpen, setDialogOpen] = useState(false);
  const selected = app.environments.find((env) => env.branch === environment);
  const serialized = draft && { ...draft, logins: draft.copyFrom ? [] : app.loginRoles.map((role) => ({ role, email: draft.logins[role]?.email ?? "", password: draft.logins[role]?.password ?? "" })) }

  const choose = (value: string) => {
    if (value !== newEnvironmentValue) setPrevious(value);
    setEnvironment(value);
    if (value === newEnvironmentValue && !draft) setDialogOpen(true);
  }

  return (
    <>
      <Field label="Environment" htmlFor="environment" hint="Whose code and URL get tested">
        <EnvironmentSelect app={app} value={environment} onChange={choose} allowNew newLabel={draft ? `${draft.branch} (new, from ${draft.parent})` : undefined}/>
        {selected && <p className="text-xs text-muted">{selected.baseUrl ? <>Tests run against <span className="font-mono">{selected.baseUrl}</span>.</> : "This environment has no URL yet. Add it on the project's edit page."}</p>}
        {environment === newEnvironmentValue && draft && (
          <p className="text-xs text-muted">
            Saved to the project when the run starts. Tests run against <span className="font-mono">{draft.baseUrl}</span>.{" "}
            <button type="button" onClick={() => setDialogOpen(true)} className="underline underline-offset-2 hover:text-foreground">
              Edit
            </button>
          </p>
        )}
      </Field>
      {serialized && environment === newEnvironmentValue && <input type="hidden" name="newEnvironment" value={JSON.stringify(serialized)}/>}
      {dialogOpen && (
        <EnvironmentDialog
          title="Add a branch environment"
          submitLabel={draft ? "Save" : "Add environment"}
          repoPath={app.repoPath}
          branches={app.branches.filter((branch) => !app.environments.some((env) => env.branch === branch))}
          environments={app.environments}
          mainBranch={app.mainBranch}
          loginRoles={app.loginRoles}
          urlRequired
          initial={draft ?? undefined}
          onSave={(saved) => {
            setDraft(saved);
            setDialogOpen(false);
          }}
          onClose={() => {
            setDialogOpen(false);
            if (!draft) setEnvironment(previous);
          }}
        />
      )}
    </>
  );
}

function FeatureFields({ app }: { app: AppOption }) {
  const [parent, setParent] = useState(app.defaultParent);
  const [guess, setGuess] = useState<ParentGuess | null>(null);
  const [checked, setChecked] = useState("");
  const [detecting, startDetect] = useTransition();
  const selected = app.environments.find((env) => env.branch === parent);

  const onSettle = (value: string) => {
    if (value.trim() === checked) return;
    setChecked(value.trim());
    startDetect(async () => {
      const result = await detectParent(app.slug, value);
      setGuess(result);
      if (result.branch) setParent(result.branch);
    });
  }

  return (
    <>
      <Field label="Feature" htmlFor="featureRef" hint="Branch, PR number or commit range">
        <RefCombobox id="featureRef" name="featureRef" branches={app.branches} commits={app.commits} commitBranch={app.defaultParent} exclude={app.environments.map((env) => env.branch)} onSettle={onSettle}/>
      </Field>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Parent environment" htmlFor="environment" hint="Diff base, URL and logins">
          <EnvironmentSelect app={app} value={parent} onChange={setParent}/>
          <p className="text-xs text-muted">{detecting ? "Finding the closest parent…" : guess?.message || "Picked from git once you choose the feature."}</p>
        </Field>
        <Field label="Feature URL" htmlFor="targetUrl" hint="Optional">
          <input id="targetUrl" name="targetUrl" type="url" placeholder={selected?.baseUrl ?? "https://my-feature.example.com"} className={inputClass}/>
          <p className="text-xs text-muted">Leave blank to test the parent URL. It only has the feature once the feature is merged there.</p>
        </Field>
      </div>
      <Field label="Acceptance criteria" htmlFor="criteriaInput" hint="Optional">
        <textarea id="criteriaInput" name="criteriaInput" rows={4} placeholder={"One per line, e.g.\n- An admin can save a review with only a rating"} className={inputClass}/>
        <p className="text-xs text-muted">The pull request&apos;s description and any Jira tickets it mentions are read automatically. Plan checks each criterion against the diff and plans tests for them first.</p>
      </Field>
    </>
  );
}

function EstimateNote({ estimate }: { estimate: RunEstimate }) {
  const tests = `${estimate.testsFromHistory ? "About" : "Up to"} ${pluralize(estimate.tests, "test")}`;
  const source = `${pluralize(estimate.sampleRuns, "past run")} ${estimate.sameProject ? "of this project" : "across all projects"}`;

  return (
    <div className="flex flex-col gap-1 rounded-lg border bg-panel px-4 py-3 text-sm">
      <p className="font-medium">
        {tests}
        {estimate.costUsd !== null && <span className="tabular-nums"> · roughly {formatCost(estimate.costUsd)}</span>}
      </p>
      <p className="text-xs text-muted">
        {estimate.costUsd === null
          ? "No finished runs with cost data yet, so there's no cost estimate."
          : `Based on ${source}.${estimate.modelsMatched ? "" : " None used these exact models, so treat the cost as a loose guide."}`}
        {!estimate.testsFromHistory && " Claude plans up to the max; the real count is often lower."}
      </p>
    </div>
  );
}
