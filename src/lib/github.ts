import { decrypt } from "./crypto";
import { query } from "./db";
import { UserError } from "./errors";

const LIMIT = 60_000;
export type Target = { api: string; label: string; raw?: boolean } | { repo: string; ref?: string };

export function parseGitHubUrl(link: string): Target {
  let url: URL;
  try { url = new URL(link); } catch { throw new UserError("That isn't a full link. Copy it from your browser's address bar."); }
  const [owner, name, type, ...rest] = url.pathname.split("/").filter(Boolean).map(decodeURIComponent);
  if (!/^(www\.)?github\.com$/.test(url.hostname) || !owner || !name) throw new UserError("Use a link to a GitHub pull request, commit, branch, file or repository.");
  const repo = `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(name.replace(/\.git$/, ""))}`;
  const tail = rest.map(encodeURIComponent).join("/");
  if (type === "pull" && /^\d+$/.test(rest[0] ?? "")) return { api: `${repo}/pulls/${rest[0]}`, label: `Pull request ${rest[0]}` };
  if (type === "commit" && rest[0]) return { api: `${repo}/commits/${encodeURIComponent(rest[0])}`, label: `Commit ${rest[0].slice(0, 7)}` };
  if (type === "compare" && rest[0]) return { api: `${repo}/compare/${tail}`, label: "Comparison" };
  if (type === "blob" && rest.length > 1) return { api: `${repo}/contents/${rest.slice(1).map(encodeURIComponent).join("/")}?ref=${encodeURIComponent(rest[0])}`, label: rest.slice(1).join("/"), raw: true };
  if (type === "tree" && rest[0]) return { repo, ref: rest.join("/") };
  if (!type) return { repo };
  throw new UserError("Use a link to a GitHub pull request, commit, branch, file or repository.");
}

/** Reads the work behind a GitHub link as a diff, or as the file itself. */
export async function readGitHub(link: string) {
  const target = parseGitHubUrl(link);
  const [settings] = await query(`select github_token from settings`);
  const token = settings?.github_token ? decrypt(settings.github_token) : undefined;
  const call = async (api: string, accept: string) => {
    let r: Response;
    try {
      r = await fetch(`https://api.github.com${api}`, {
        headers: { Accept: accept, "User-Agent": "ai-tutor", "X-GitHub-Api-Version": "2022-11-28", ...(token ? { Authorization: `Bearer ${token}` } : {}) },
        signal: AbortSignal.timeout(20_000),
      });
    } catch { throw new UserError("Couldn't reach GitHub. Try again, or paste your code instead.", 502); }
    if (r.status === 401) throw new UserError("GitHub rejected your access token. Replace it in Settings.");
    if (r.status === 404 || r.status === 409) throw new UserError(token ? "GitHub couldn't find that. Check the link, and that your token can read this repository." : "GitHub couldn't find that. If the repository is private, add a GitHub token in Settings.");
    if (r.status === 403 || r.status === 429) throw new UserError("GitHub is limiting requests. Add a GitHub token in Settings, or try again later.");
    if (!r.ok) throw new UserError(`GitHub returned an error (${r.status}). Paste your code instead.`, 502);
    return r;
  };

  let text: string, label: string;
  if ("api" in target) {
    text = await (await call(target.api, target.raw ? "application/vnd.github.raw+json" : "application/vnd.github.diff")).text();
    label = target.label;
  } else {
    // A whole repository or branch: review its latest few commits together.
    const commits: any[] = await (await call(`${target.repo}/commits?per_page=6${target.ref ? `&sha=${encodeURIComponent(target.ref)}` : ""}`, "application/vnd.github+json")).json();
    if (!commits.length) throw new UserError("That repository has no commits yet.");
    const newest = commits[0].sha, oldest = commits[commits.length - 1].sha;
    text = await (await call(commits.length > 1 ? `${target.repo}/compare/${oldest}...${newest}` : `${target.repo}/commits/${newest}`, "application/vnd.github.diff")).text();
    label = commits.length > 1 ? `Latest ${commits.length - 1} commits` : "Latest commit";
  }
  if (!text.trim()) throw new UserError("There are no changes behind that link yet.");
  return { label, text: text.length > LIMIT ? `${text.slice(0, LIMIT)}\n\n[Cut off here: only the first part of a large change is shown.]` : text };
}
