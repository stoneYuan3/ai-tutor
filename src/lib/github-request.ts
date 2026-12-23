/**
 * How the tutor asks to see something on GitHub: a fenced "github" block in its reply. The app fetches it and the
 * tutor carries on. Like plans, it's plain text, so it works with every model.
 */
export type GitHubRequest =
  | { repos: true }
  | { repo: string; ref?: string; read?: string[] }
  | { repo: string; commit: string } | { repo: string; pull: number } | { repo: string; issue: number } | { repo: string; compare: string };

const MAX_REQUESTS = 8, MAX_FILES = 12;
const REPO = /^(?!\.{1,2}\/)[\w.-]{1,100}\/(?!\.{1,2}$)[\w.-]{1,100}$/;
/** Names of branches, commits and files. Never ".." or an empty part, which would lead somewhere else in GitHub's API. */
const safe = (value: unknown): value is string => typeof value === "string" && value.length > 0 && value.length < 400 && !/[\0-\x1f]/.test(value) && value.split("/").every((part) => part && part !== "." && part !== "..");
const count = (value: unknown) => (Number.isInteger(Number(value)) && Number(value) > 0 ? Number(value) : undefined);

function readRequest(data: any): GitHubRequest | undefined {
  if (data?.repos === true) return { repos: true };
  const repo = String(data?.repo ?? "").replace(/^https?:\/\/github\.com\//, "").replace(/\.git$|\/$/, "");
  if (!REPO.test(repo)) return;
  if (data.commit !== undefined) return safe(data.commit) ? { repo, commit: data.commit } : undefined;
  if (data.compare !== undefined) return safe(data.compare) && data.compare.includes("...") ? { repo, compare: data.compare } : undefined;
  if (data.pull !== undefined) { const pull = count(data.pull); return pull ? { repo, pull } : undefined; }
  if (data.issue !== undefined) { const issue = count(data.issue); return issue ? { repo, issue } : undefined; }
  if (data.ref !== undefined && data.ref !== null && !safe(data.ref)) return;
  const ref = data.ref ?? undefined;
  if (data.read === undefined) return { repo, ref };
  const read = (Array.isArray(data.read) ? data.read : [data.read]).map((p: unknown) => (typeof p === "string" ? p.replace(/^\.?\/+/, "") : p));
  return read.length && read.length <= MAX_FILES && read.every(safe) ? { repo, ref, read } : undefined;
}

/** One JSON object, a list of them, or one on each line. */
export function readJsonList(body: string): unknown[] | undefined {
  try { const data = JSON.parse(body); return Array.isArray(data) ? data : [data]; } catch {
    try { return body.split("\n").filter((line) => line.trim()).map((line) => JSON.parse(line)); } catch { return; }
  }
}

export function readRequests(body: string): GitHubRequest[] | undefined {
  const requests = readJsonList(body)?.map(readRequest);
  return requests?.length && requests.length <= MAX_REQUESTS && requests.every((r) => r) ? (requests as GitHubRequest[]) : undefined;
}

export function describeRequest(r: GitHubRequest): string[] {
  if ("repos" in r) return ["your repositories"];
  if ("commit" in r) return [`commit ${r.commit.slice(0, 7)} in ${r.repo}`];
  if ("pull" in r) return [`pull request ${r.pull} in ${r.repo}`];
  if ("issue" in r) return [`issue ${r.issue} in ${r.repo}`];
  if ("compare" in r) return [`${r.compare} in ${r.repo}`];
  return r.read ?? [r.repo];
}
