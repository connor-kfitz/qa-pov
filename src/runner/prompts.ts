import { shortId, shortSha } from "@/lib/helpers";
import type { PromptTarget, RepairTarget, RunContext, SpecTarget, SuitePromptCase } from "@/types/runner.types";
import type { AppConfig, Run } from "@/types/shared.types";

const readOnlyRule = "This environment is production and read-only. Nothing may create, change or delete data: no saves, submits, uploads, deletes or sign-ups. Only open pages, search, filter and read.";

export function buildPlanPrompt(run: Run, app: AppConfig, target: PromptTarget, context: RunContext, maxTests: number, suite: SuitePromptCase[], requirements: string | null) {
  const roles = Object.entries(app.roles).map(([name, role]) => ("skip" in role ? `- ${name}: not signed in (public pages only)` : `- ${name}: signed in as a ${name} user`));
  const allowedKinds = run.depth === "base" ? '"base" only' : '"base" and "edge"';

  const scope =
    context.scenario === "feature"
      ? [
          `## What to test: one feature`,
          ``,
          `The feature is ${context.head.label} (${shortSha(context.head.sha)}), compared with ${context.base?.label} (${shortSha(context.base?.sha ?? "")}).`,
          `Plan tests for what this change does for users, plus the flows it could break. Don't plan tests for code the diff doesn't touch.`,
          ``,
          `Changed files:`,
          context.diffStat,
          ``,
          `Diff${context.diffTruncated ? " (truncated; the full diff is in .qa-pov-diff.patch)" : ""}:`,
          "```diff",
          context.diff,
          "```"
        ]
      : [
          `## What to test: the whole app on ${context.head.label}`,
          ``,
          `Find the user-facing pages and flows in the code (routes, pages, forms, actions).`,
          `Prioritise: signing in and the core flows each role relies on first, then secondary pages. Cover each role.`
        ];

  const suiteSection =
    suite.length > 0
      ? [
          `## Tests that already exist (the suite)`,
          ``,
          `These cases are already in the project's suite and replay on every smoke run, so the flows they check are covered. Each has a fixed key:`,
          ``,
          ...suite.flatMap((entry) => [`- ${entry.key} (${entry.role}, ${entry.mutates ? "changes data" : "read-only"}): ${entry.title}`, `    Steps: ${entry.steps.join(" → ")}`, `    Expected: ${entry.expected}`]),
          ``,
          context.scenario === "feature"
            ? `Don't plan a check a suite case already makes. If this change alters what a suite case checks or how a user does it, plan the updated case in full and set "suiteCase" to that case's key; the suite keeps it as a new version under the same key.`
            : `Plan the flows the suite doesn't cover yet. If the code no longer matches what a suite case checks, plan the updated case in full and set "suiteCase" to that case's key; the suite keeps it as a new version under the same key.`,
          `Leave "suiteCase" out of a new check. Only use a key listed here, keep that case's role, and never give two cases the same key.`,
          ``
        ]
      : [];

  const requirementsSection = requirements
    ? [
        `## Requirements for this change`,
        ``,
        `What the change is meant to do, from its pull request and any acceptance criteria someone pasted:`,
        ``,
        "<<<",
        requirements,
        ">>>",
        ``,
        `List each acceptance criterion these requirements state or clearly imply, one short sentence each, in "criteria". Judge each one against the diff and your plan:`,
        `- "tested": the diff implements it and a planned case checks it. Put those cases' numbers in "cases" (1 = the first case in "cases").`,
        `- "untested": the diff implements it but no planned case checks it, for example because the test cap ran out.`,
        `- "not_in_diff": nothing in the diff implements it. Say in "note" what looks missing, and don't plan a case for it.`,
        `- "untestable": a browser test can't check it (backend-only, copy sign-off, email content). Say why in "note".`,
        `Plan cases for the criteria first, then the other risky flows, within the cap.`,
        ``
      ]
    : [];

  return [
    `You are planning end-to-end browser tests for a deployed web app. You only plan; another step writes and runs the tests.`,
    ``,
    `## The app`,
    ``,
    `- Name: ${app.name}`,
    `- Live URL: ${target.baseUrl} (${target.readOnly ? "production" : "a shared environment"}, deployed from ${target.branch})`,
    `- The code for ${context.head.label} at ${shortSha(context.head.sha)} is in the current directory. Read whatever you need with Read, Glob and Grep before planning.`,
    ``,
    `Roles (each test runs as exactly one; the session is already signed in, so never plan a login step):`,
    ...roles,
    ``,
    ...scope,
    ``,
    ...requirementsSection,
    ...suiteSection,
    `## Depth`,
    ``,
    run.depth === "base"
      ? `Base cases only: the main path each feature is meant to support.`
      : `Base cases (the main path each feature supports) plus edge cases: invalid input, empty states, permissions (a role that must not see or do something), and error handling.`,
    ``,
    `## Safety rules (the environment is shared and sends real email)`,
    ``,
    `- Never submit the contact form.`,
    `- Never trigger an email to anyone except the signed-in test user. No password resets, invites or notifications for other accounts.`,
    `- If a test must create a user or record, describe its email as "a new qa-${shortId(run.id)}-<n>-… @example.com address" (and any name the same way), never one fixed value: each test runs several times and the app may not allow deleting what it creates, so the test makes the value unique each time it runs.`,
    `- Forms that create users may send an email by default (a "send welcome email" or "notify" option). Plan a step that turns it off before saving.`,
    `- Only change data the test itself creates. Never edit or delete existing records, and never change the signed-in test account's password, email or role.`,
    `- No payments, exports to third parties, or anything irreversible outside this app.`,
    `- Skip a flow entirely if it can't be tested within these rules.`,
    ...(target.readOnly ? [`- ${readOnlyRule} Plan only cases with "mutates": false.`] : []),
    ``,
    `## Output`,
    ``,
    `Plan at most ${maxTests} test cases, ordered by risk (most valuable first). Each case is one focused check.`,
    `Write steps as plain-language user actions on the live site (what to click, type or open), not code.`,
    `"expected" is what a user would see if the app works.`,
    `"mutates" is true if the test creates, changes or deletes any data (even data it cleans up after), and false if it only opens pages and reads.`,
    ``,
    `Reply with only this JSON, no prose before or after:`,
    "```json",
    `{"cases": [{"title": "Short name of the check", "role": "${Object.keys(app.roles)[0]}", "kind": "base", "mutates": true, "steps": ["Open /some/page", "Click Save"], "expected": "A confirmation message appears and the list shows the new item."}]}`,
    "```",
    `"role" must be one of: ${Object.keys(app.roles).join(", ")}. "kind" may be ${allowedKinds}.`,
    ...(suite.length > 0 ? [`Add "suiteCase": "${suite[0].key}" to a case only when it updates that suite case.`] : []),
    ...(requirements ? [`Add "criteria" beside "cases": [{"criterion": "A rating-only review can be saved", "status": "tested", "cases": [1], "note": ""}].`] : [])
  ].join("\n");
}

export function buildPlanRetryPrompt(prompt: string, error: string) {
  return `${prompt}\n\n## Fix your previous answer\n\nYour previous answer was rejected: ${error}\nReply again with only the corrected JSON.`;
}

export function buildWritePrompt(run: Run, app: AppConfig, target: Pick<PromptTarget, "baseUrl" | "readOnly">, role: string, targets: SpecTarget[], context: RunContext | null, paths: { fixtureImport: string; verifyCommand: string }) {
  const cases = targets.flatMap((target, i) => [
    `### ${i + 1}. ${target.file}`,
    ``,
    `- Title: ${target.title}`,
    `- Kind: ${target.kind}`,
    `- Steps:`,
    ...target.steps.map((step) => `    - ${step}`),
    `- Expected: ${target.expected}`,
    ``
  ]);

  return [
    `You write Playwright end-to-end tests for ${app.name}, a deployed web app, and check that each one runs.`,
    ``,
    `## Setup`,
    ``,
    `- Live URL: ${target.baseUrl}. Tests use relative paths (page.goto("/admin/reviews")); baseURL is set.`,
    ...(target.readOnly ? [`- ${readOnlyRule} This applies to the tests and to your own browsing.`] : []),
    `- Every test here runs as the "${role}" role. The session is already signed in, so never log in or out.`,
    `- You have a Playwright browser (the playwright MCP tools) that is signed in as ${role} on the live URL. Use it to open the pages each case touches and find real, stable selectors before you write. Don't guess selectors from the code alone.`,
    context ? `- The app's code (${context.head.label} at ${shortSha(context.head.sha)}) is in ${context.codeDir.split("\\").join("/")} if you need to read it.` : `- The app's code isn't available; rely on the browser.`,
    `- Write each test to the exact file name given below, in the current directory.`,
    ``,
    `## Test cases`,
    ``,
    ...cases,
    `## How to write each file`,
    ``,
    `- Import only from the shared fixture: import { expect, test } from "${paths.fixtureImport}"; never from "@playwright/test" directly.`,
    `- One test per file. Its title is exactly the case title.`,
    `- Wrap each planned step in await test.step("<step text>", async () => { ... }).`,
    `- Locate elements with getByRole, getByLabel, getByText or getByTestId. Use CSS or XPath only when nothing else works. Never use waitForTimeout; rely on auto-waiting and expect.`,
    `- Assert the expected result exactly as planned. If the app doesn't do what the case expects, keep the assertion: that may be a real bug. Never weaken or delete an assertion to make a test pass.`,
    `- Each test runs several times (your checks here, the run step, re-runs after repair), and the app may not let it delete what it creates. So build every email and name the test creates at runtime, unique to that one execution, never hardcoded: e.g. const suffix = Date.now().toString(36) and the email qa-${shortId(run.id)}-1-\${suffix}@example.com.`,
    `- Anything a test creates must be removed in test.afterEach (or try/finally), so cleanup runs even when an assertion fails. Find it by that unique value. If the app can't delete it, deactivate it.`,
    `- Style: TypeScript, double quotes, no semicolon directly after a closing brace, no trailing commas, no comments.`,
    ``,
    `## Safety rules (shared environment that sends real email)`,
    ``,
    `These apply to your own browsing as well as to the tests.`,
    ``,
    `- Only do what the planned steps need. Don't click other buttons that save, send, publish or delete.`,
    `- Never submit the contact form or trigger an email to anyone except the signed-in test user.`,
    `- Forms that create users may send an email by default (a "send welcome email" or "notify" option). Turn it off before you save, both in tests and when you try steps by hand.`,
    `- Any user or record with an email address uses qa-${shortId(run.id)}-<n>-<unique suffix>@example.com, never a fixed address.`,
    `- Only change data that you or the test created; never edit or delete existing records or the test account itself.`,
    `- Remove anything you create while exploring before you finish (deactivate it if the app can't delete it).`,
    `- Never read, print or write passwords, secrets or .env files.`,
    ``,
    `## Check each test`,
    ``,
    `After writing a file, run it once with exactly:`,
    ``,
    `    ${paths.verifyCommand} <file name>`,
    ``,
    `If it fails because the test is wrong (selector, timing, navigation), fix the test and run it again, up to 3 tries.`,
    `If it fails because the app behaves differently from the expected result, stop fixing and report it as failed.`,
    ``,
    `## Output`,
    ``,
    `When every file is written and checked, reply with only this JSON:`,
    "```json",
    `{"cases": [{"file": "${targets[0]?.file ?? "01-example.${role}.spec.ts"}", "status": "passed", "note": "One sentence: what the test checks, or why it fails."}]}`,
    "```",
    `"status" is the result of your last run of that file: "passed" or "failed".`
  ].join("\n");
}

export function buildRepairPrompt(run: Run, app: AppConfig, baseUrl: string, role: string, targets: RepairTarget[], paths: { fixtureImport: string; verifyCommand: string }) {
  const cases = targets.flatMap((target, i) => [
    `### ${i + 1}. ${target.file}`,
    ``,
    `- Title: ${target.title}`,
    `- Planned steps:`,
    ...target.steps.map((step) => `    - ${step}`),
    `- Expected (from the plan, not negotiable): ${target.expected}`,
    `- Error from the failed run:`,
    "```",
    target.error,
    "```",
    target.evidence.length > 0 ? `- Evidence from the failure (read these): ${target.evidence.join(", ")}` : `- No screenshot or page snapshot was saved.`,
    ``
  ]);

  return [
    `Some Playwright tests for ${app.name} failed. Decide why each one failed, fix the ones where the test itself is wrong, and report a verdict for every one.`,
    ``,
    `## Setup`,
    ``,
    `- Live URL: ${baseUrl}. The tests run as the "${role}" role and are already signed in.`,
    `- The test files are in the current directory. They import from "${paths.fixtureImport}"; keep that.`,
    `- You have a Playwright browser (the playwright MCP tools) signed in as ${role}. Use it to see what the page really does.`,
    ``,
    `## Failed tests`,
    ``,
    ...cases,
    `## Verdicts`,
    ``,
    `- bad_test: the test is wrong (a selector that doesn't match, timing, the wrong page or button) while the app does what the plan expects. Fix the test.`,
    `  This includes a test that trips over data left by its own earlier runs (e.g. "email already in use" for its own qa- address): make every email and name it creates unique per execution, built at runtime (e.g. with Date.now().toString(36)), then re-run it.`,
    `- app_bug: the app doesn't do what the expected result says. Don't change the test.`,
    `- env_problem: the environment failed (server errors, pages that don't load, a lost session, records made by other people or other tests getting in the way). Don't change the test.`,
    ``,
    `## Rules for fixes`,
    ``,
    `- Never weaken, loosen or delete an assertion about the expected result, and never change expected text to match what the app shows. If the app's behaviour differs from the plan, that's app_bug.`,
    `- Keep every test.step and the cleanup in test.afterEach. Change only what's needed to make the test follow the planned steps correctly.`,
    `- Locate elements with getByRole, getByLabel, getByText or getByTestId; no waitForTimeout.`,
    `- After fixing a file, run it with exactly: ${paths.verifyCommand} <file name>`,
    `- At most 2 fix attempts per test. If it still fails, report your best verdict with fixed false.`,
    ``,
    `## Safety rules (shared environment that sends real email)`,
    ``,
    `- Only do what the planned steps need in the browser. Don't click other buttons that save, send, publish or delete.`,
    `- Never submit the contact form or trigger an email to anyone except the signed-in test user.`,
    `- Forms that create users may send an email by default (a "send welcome email" or "notify" option). Turn it off before you save, both in tests and when you try steps by hand.`,
    `- Any user or record with an email address uses qa-${shortId(run.id)}-<n>-<unique suffix>@example.com, never a fixed address.`,
    `- Only change data that you or the tests created; remove anything you create while investigating (deactivate it if the app can't delete it).`,
    `- Never read, print or write passwords, secrets or .env files.`,
    ``,
    `## Output`,
    ``,
    `Reply with only this JSON, one entry per failed test:`,
    "```json",
    `{"cases": [{"file": "${targets[0]?.file ?? "01-example.spec.ts"}", "verdict": "bad_test", "fixed": true, "notes": "One or two sentences: what went wrong and what you changed, or what the app does instead of the expected result."}]}`,
    "```",
    `"fixed" is true only if you changed the test and your last run of it passed.`
  ].join("\n");
}
