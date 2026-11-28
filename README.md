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
  server for browser access. Swaps for the Claude API when hosted.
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

Passed tests can be added to the project's suite from the run or test page. A
suite test is tied to the commit it was written for, and an environment runs it
once that commit is merged into its branch, so tests go up from a feature to
develop to main with the code. A later test can replace an older one as a new
version, and a test can be retired at a commit. A smoke run replays an
environment's suite (Prepare → Run → Save) with no Claude cost; Repair only runs
when started from the run page. Every run starts by hand.

## Running

```bash
# Feature run: base cases, cap 5, on its parent environment
pnpm qa --app synergy-qmp --scenario feature --feature <branch> --env develop --max 5

# Entire-branch run on one environment
pnpm qa --app synergy-qmp --scenario codebase --env develop --max 10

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
| `src/db/schema.ts` | Tables: `apps`, `project_secrets`, `runs`, `test_cases`, `suite_tests`, `claude_calls`, `artifacts` |
| `src/app/` | Dashboard: projects (side nav), runs as a tree per project (`/projects/<slug>`), run and test detail, new run; `/artifacts/<id>` serves videos, screenshots, traces |
| `src/lib/` | Config and plan schemas (Zod), run queries, runner launcher; pure helpers in `helpers.ts` |
| `src/types/` | All named types: `shared.types.ts`, `dashboard.types.ts`, `runner.types.ts` |
| `src/runner/cli.ts` | Run orchestrator: prepare → plan → write → run → repair → save |
| `src/runner/claude.ts` | `claude -p` wrapper |
| `playwright/auth.setup.ts` | Signs in once per role, saves to `.auth/<slug>/<environment>/<role>.json` |
| `runs/<run id>/` | Generated specs (`*.<role>.spec.ts`), report, results (gitignored) |

Claude never sees passwords: prompts name a role ("as admin") and specs load
the saved session for that role.

Test logins and Vercel bypass secrets are entered on a project's edit page and
stored in `project_secrets`, encrypted with AES-256-GCM (a random nonce per
value, bound to its project and name). The key is `QA_SECRET_KEY` in `.env`,
generated the first time a login is saved; keep it, or the saved logins can't
be decrypted. The runner decrypts them only to sign in. Logins left in `.env`
from before this can be moved with `pnpm secrets:import`.
