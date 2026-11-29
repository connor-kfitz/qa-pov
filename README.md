# qa-pov

Proof of concept for an AI QA tool. Claude reads a codebase (or a feature's
diff), plans test cases, writes Playwright specs against a live deployed env
(develop or main), runs them, and stores every result in Postgres for a
dashboard to browse. No app is built per run.

Plan: [QA App Plan Review](https://claude.ai/artifact/XWZi3GomHJMzTEJXZttHN4)

## Stack

- **Dashboard:** Next.js (App Router), Tailwind
- **DB:** Postgres 17 in Docker, Drizzle ORM + drizzle-kit migrations
- **Runner:** Node + TypeScript via `tsx` (`src/runner/`)
- **AI:** local Claude Code headless (`claude -p`), with the Playwright MCP
  server for browser access. Each project picks how it reaches Claude (see
  Claude connection below).
- **Tests:** Playwright Test with video, screenshots, traces, JSON report
- **Validation:** Zod for app configs, test plans and repair verdicts
- **Queue (later):** pg-boss, on the same Postgres

## Setup

```bash
pnpm install
pnpm exec playwright install chromium
cp .env.example .env        # DATABASE_URL; logins are added in the dashboard
pnpm db:up                  # Postgres on localhost:5433
pnpm db:generate && pnpm db:migrate
```

Then edit `qa-apps/synergy-qmp.json` with the real URLs and repo path, or use
the project's edit page.

## Environments and the suite

A project has a main environment (its main branch, URL and logins) and any
number of branch environments, such as develop. Each environment has its own
URL, logins, bypass secret and a read-only flag; read-only environments only
plan and run tests that change no data. Add a branch environment on the edit
page, or from New run → Entire branch → "Add a branch environment".

A feature run tests on its parent environment: the one whose branch it left
most recently, found from git and shown on the form. It uses the parent's URL
unless you give a feature URL.

Passed tests can be added to the project's suite from the run or test page.
Each suite case gets a fixed key (S1, S2, …) and a saved ID that never comes
from Claude's titles, and holds one or more versions of its spec. A version is
tied to the commit it was written for, and an environment runs a case's newest
version once that commit is merged into its branch, so changes go up from a
feature to develop to main with the code. A case can be retired at a commit.

Plan sees the suite cases that apply to the run's commit with their keys. It
skips checks the suite already makes, and marks a case that updates one with
its key (`"suiteCase": "S3"`), so adding it to the suite saves a new version of
S3 instead of a duplicate. The key can be changed at the gate before Write.
Every run's test case links to its suite case, and the case's page
(`/projects/<slug>/suite/<n>`) lists its results across runs. The suite lives
only in Postgres; nothing is committed to the target repo.

A feature run also reads what the change is meant to do: the pull request's
description (found with `gh` from a PR number or the branch's PR) plus any
acceptance criteria pasted on the New run form or passed with `--criteria`.
With Jira connected on the project's edit page (site URL, email, API token and
project keys, stored encrypted; leave the email blank for a Data Center
personal access token), it also reads up to 10 tickets from those projects
whose keys appear in the branch, PR or pasted criteria: summary, description
and any "Acceptance criteria" field. Other `ABC-123` shapes (`UTF-8`) are ignored.
Without a connection the keys are only noted. Plan lists
each criterion as tested, not tested, not in the diff, or can't be tested in
the browser, and plans the criteria first. The run page shows the table and
warns about criteria the diff doesn't implement. Pausing before Plan lets you
edit the requirements first.

A smoke run replays an environment's suite (Prepare → Run → Save) with no
Claude cost; Repair only runs when started from the run page. Every run starts
by hand.

## UI and API tests

Every test case is either a UI test (a browser drives the live site) or an API
test (Playwright's `request` fixture calls the app's HTTP endpoints, no
browser). Plan tags each case, the tag can be changed at the gate before Write,
and it carries into the suite, so a suite case keeps one type across versions.

A run's Tests choice (New run form, or `--tests both|ui|api`) limits what it
covers: Both lets Plan pick per case, UI or API keeps only that type. A smoke
run with UI or API replays only that part of the suite. Plan only proposes API
tests for route handlers (such as `app/**/route.ts`); Next.js server actions
have no stable URL. On a read-only environment API tests may only send GET or
HEAD.

API specs are named `*.api.<role>.spec.ts` and run in a `<role>-api` Playwright
project with the role's saved session (including the Vercel bypass cookie), no
video and no screenshots; the trace records each request and response. Write
and Repair handle them without a browser.

## Claude connection

Plan, Write and Repair run `claude -p`. Each project's edit page sets how
those runs reach Claude:

| Connection | What Claude Code gets | Billing |
|---|---|---|
| Claude login (default) | Nothing extra; uses the account signed in to Claude Code on this machine | That account's plan |
| API key | `ANTHROPIC_API_KEY` | Per token, to the key's Claude Console organization |
| Company gateway | `ANTHROPIC_BASE_URL` plus the key as `ANTHROPIC_AUTH_TOKEN` (Bearer) or `ANTHROPIC_API_KEY` (`x-api-key`), and optional `ANTHROPIC_DEFAULT_OPUS_MODEL` / `_SONNET_` / `_HAIKU_` names | Whoever owns the gateway's upstream credential |

The gateway must expose the Anthropic Messages API (`/v1/messages`). Keys,
the gateway URL and model names are stored encrypted in `project_secrets`,
never in `qa-apps/`. Both keys stay saved, so a project can switch between
them. Any `ANTHROPIC_*` credential in the shell that starts the runner is
ignored, so a run always uses the project's choice; the runner log says which.
Test connection sends one short Haiku request with one retry. Claude costs on
the run page are Claude Code's estimate at Anthropic's list prices, so a
gateway's real bill can differ. Playwright tests only get the environment's
logins and bypass secret, never the Claude or Jira keys.

## Running

```bash
# Feature run: base cases, cap 5, on its parent environment
pnpm qa --app synergy-qmp --scenario feature --feature <branch> --env develop --max 5

# Entire-branch run on one environment
pnpm qa --app synergy-qmp --scenario codebase --env develop --max 10

# API tests only for a feature
pnpm qa --app synergy-qmp --scenario feature --feature <branch> --env develop --tests api

# Smoke run: replay the develop suite
pnpm qa --app synergy-qmp --scenario smoke --env develop

# Retry a run from a step
pnpm qa --run <run id> --from writing

# Run a run's generated specs directly
QA_APP=synergy-qmp QA_ENV=develop QA_RUN_DIR=runs/<run id> pnpm pw

pnpm dev                    # dashboard on localhost:3000
```

Starting a run from the dashboard queues it and launches the runner in the
background (`pnpm qa --run <id>`), logging to `runs/<run id>/runner.log`.

Only one run executes at a time (a Postgres advisory lock), since parallel runs
would overwrite each other's saved sign-ins. A run started while another is in
progress stays queued; when a run finishes, its runner launches the oldest
queued run. Failed or blocked runs can be retried from the run page, from the
step that failed or any earlier one.

## Layout

| Path | What |
|---|---|
| `qa-apps/<slug>.json` | Per-app config: repo, main branch, roles, environments. No secrets; each environment names the stored logins it uses. |
| `src/db/schema.ts` | Tables: `apps`, `project_secrets`, `runs`, `test_cases`, `suite_cases` (keys), `suite_tests` (their versions), `claude_calls`, `artifacts` |
| `src/app/` | Dashboard: projects (side nav), runs as a tree per project (`/projects/<slug>`), run and test detail, new run; `/artifacts/<id>` serves videos, screenshots, traces |
| `src/lib/` | Config and plan schemas (Zod), run queries, runner launcher; pure helpers in `helpers.ts` |
| `src/types/` | All named types: `shared.types.ts`, `dashboard.types.ts`, `runner.types.ts` |
| `src/runner/cli.ts` | Run orchestrator: prepare → plan → write → run → repair → save |
| `src/runner/claude.ts` | `claude -p` wrapper |
| `playwright/auth.setup.ts` | Signs in once per role, saves to `.auth/<slug>/<environment>/<role>.json` |
| `runs/<run id>/` | Generated specs (`*.<role>.spec.ts`, `*.api.<role>.spec.ts`), report, results (gitignored) |

Claude never sees passwords: prompts name a role ("as admin") and specs load
the saved session for that role.

Test logins and Vercel bypass secrets are entered on a project's edit page and
stored in `project_secrets`, encrypted with AES-256-GCM (a random nonce per
value, bound to its project and name). The key is `QA_SECRET_KEY` in `.env`,
generated the first time a login is saved; keep it, or the saved logins can't
be decrypted. The runner decrypts them only to sign in. Logins left in `.env`
from before this can be moved with `pnpm secrets:import`.
