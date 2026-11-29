import { eq } from "drizzle-orm";
import { db, schema } from "@/db";
import { findPullRequest } from "@/lib/github";
import { buildRequirementsText, inJiraProjects, jiraConnection, jiraKeys } from "@/lib/helpers";
import { fetchJiraIssue } from "@/lib/jira";
import type { AppConfig, JiraConnection, JiraIssue, PullRequestInfo, Requirements, Run } from "@/types/shared.types";

const maxJiraIssues = 10;

export async function gatherRequirements(run: Run, app: AppConfig, secrets: Record<string, string>): Promise<Requirements> {
  const notes: string[] = [];
  let pullRequest: PullRequestInfo | null = null;
  try {
    pullRequest = await findPullRequest(app.repoPath, run.featureRef ?? "");
    if (!pullRequest) notes.push(`No pull request found for ${run.featureRef}.`);
  } catch (err) {
    const detail = (err as { stderr?: string }).stderr?.trim() || (err instanceof Error ? err.message : String(err));
    notes.push(`Couldn't read the pull request with gh: ${detail.split("\n")[0]}`);
  }

  const connection = jiraConnection(app.slug, secrets);
  const keys = inJiraProjects(jiraKeys([run.featureRef, pullRequest?.headRefName, pullRequest?.title, pullRequest?.body, run.criteriaInput].filter(Boolean).join(" ")), connection?.projects ?? []);
  const issues = await readJiraIssues(connection, keys, notes);

  const requirements: Requirements = {
    text: buildRequirementsText(pullRequest, run.criteriaInput, issues),
    pullRequest: pullRequest ? { number: pullRequest.number, title: pullRequest.title, url: pullRequest.url } : null,
    pasted: Boolean(run.criteriaInput?.trim()),
    jiraKeys: keys,
    jiraIssues: issues.map(({ key, summary, url }) => ({ key, summary, url })),
    notes
  }
  await db.update(schema.runs).set({ requirements, criteria: null }).where(eq(schema.runs.id, run.id));
  const sources = [...issues.map((issue) => `Jira ${issue.key}`), pullRequest ? `PR #${pullRequest.number}` : null, requirements.pasted ? "pasted criteria" : null].filter(Boolean);
  console.log(sources.length > 0 ? `Requirements: ${sources.join(" + ")}` : "Requirements: none, Plan works from the diff");
  for (const note of notes) console.log(note);
  return requirements;
}

async function readJiraIssues(connection: JiraConnection | null, keys: string[], notes: string[]) {
  if (keys.length === 0) return [];
  if (!connection) {
    notes.push(`Mentions ${keys.join(", ")}, but Jira isn't connected for this project, so the ticket wasn't read. Connect it on the project's edit page.`);
    return [];
  }
  if (keys.length > maxJiraIssues) notes.push(`Mentions ${keys.length} Jira keys; read the first ${maxJiraIssues}.`);

  const issues: JiraIssue[] = [];
  for (const key of keys.slice(0, maxJiraIssues)) {
    try {
      issues.push(await fetchJiraIssue(connection, key));
    } catch (err) {
      notes.push(`Couldn't read ${key} from Jira: ${err instanceof Error ? err.message : String(err)}`);
    }
  }
  return issues;
}
