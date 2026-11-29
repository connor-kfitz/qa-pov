import { jiraFieldText, splitDescriptionCriteria } from "@/lib/helpers";
import type { JiraConnection, JiraIssue } from "@/types/shared.types";

const statusHints: Record<number, string> = {
  401: "check the email and API token",
  403: "the account can't see this",
  404: "no such issue, or the account can't see it"
}

async function jiraGet<T>(connection: JiraConnection, path: string) {
  const auth = connection.email ? `Basic ${Buffer.from(`${connection.email}:${connection.token}`).toString("base64")}` : `Bearer ${connection.token}`;
  const response = await fetch(new URL(path, connection.baseUrl), { headers: { Authorization: auth, Accept: "application/json" }, signal: AbortSignal.timeout(20_000) }).catch((err: unknown) => {
    throw new Error(`${connection.baseUrl} didn't respond: ${err instanceof Error ? err.message : String(err)}`);
  });
  if (!response.ok) throw new Error(`Jira returned ${response.status}${statusHints[response.status] ? ` (${statusHints[response.status]})` : ""}`);
  return (await response.json()) as T;
}

export async function checkJira(connection: JiraConnection) {
  const me = await jiraGet<{ displayName?: string; emailAddress?: string }>(connection, "/rest/api/2/myself");
  return me.displayName ?? me.emailAddress ?? "this account";
}

export async function checkJiraProject(connection: JiraConnection, key: string) {
  await jiraGet<{ key: string }>(connection, `/rest/api/2/project/${encodeURIComponent(key)}`);
}

export async function fetchJiraIssue(connection: JiraConnection, key: string): Promise<JiraIssue> {
  const issue = await jiraGet<{ key: string; fields: Record<string, unknown>; names?: Record<string, string> }>(connection, `/rest/api/2/issue/${encodeURIComponent(key)}?expand=names`);
  const criteriaFields = Object.entries(issue.names ?? {}).filter(([, name]) => /acceptance criteria/i.test(name)).map(([id]) => issue.fields[id]);
  const fieldCriteria = criteriaFields.map(jiraFieldText).filter(Boolean).join("\n\n");
  const description = jiraFieldText(issue.fields.description);
  const fromDescription = fieldCriteria ? { description, criteria: fieldCriteria } : splitDescriptionCriteria(description);
  return {
    key: issue.key,
    summary: jiraFieldText(issue.fields.summary),
    url: `${connection.baseUrl}/browse/${issue.key}`,
    description: fromDescription.description,
    acceptanceCriteria: fromDescription.criteria
  }
}
