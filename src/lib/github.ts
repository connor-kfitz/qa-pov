import { execFile } from "node:child_process";
import { promisify } from "node:util";
import type { PullRequestInfo } from "@/types/shared.types";

const run = promisify(execFile);
const prFields = "number,title,url,body,headRefName";

async function gh<T>(repoPath: string, args: string[]) {
  const { stdout } = await run("gh", args, { cwd: repoPath, timeout: 30_000, maxBuffer: 10 * 1024 * 1024 });
  return JSON.parse(stdout) as T;
}

export async function findPullRequest(repoPath: string, featureRef: string): Promise<PullRequestInfo | null> {
  const number = featureRef.match(/^#?(\d+)$/)?.[1];
  if (number) return gh<PullRequestInfo>(repoPath, ["pr", "view", number, "--json", prFields]);

  const head = (featureRef.includes("..") ? featureRef.split(/\.{2,3}/)[1] : featureRef).replace(/^origin\//, "");
  if (!head || /^[0-9a-f]{7,40}$/i.test(head)) return null;
  const [found] = await gh<PullRequestInfo[]>(repoPath, ["pr", "list", "--head", head, "--state", "all", "--json", prFields, "--limit", "1"]);
  return found ?? null;
}
