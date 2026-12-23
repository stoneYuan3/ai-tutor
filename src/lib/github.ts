import { decrypt } from "./crypto";
import { query } from "./db";
import { UserError } from "./errors";
import { readRequests, type GitHubRequest } from "./github-request";

const LIMIT = 100_000, FILE_LIMIT = 40_000;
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

const JSON_TYPE = "application/vnd.github+json", DIFF = "application/vnd.github.diff", RAW = "application/vnd.github.raw+json";

/** A connection to GitHub, with their token if they added one. It only ever reads. */
async function connect(given?: string) {
  const [settings] = given ? [] : await query(`select github_token from settings`);
  const token: string | undefined = given ?? (settings?.github_token ? decrypt(settings.github_token) : undefined);
  const call = async (api: string, accept = JSON_TYPE) => {
    let r: Response;
    try {
      r = await fetch(`https://api.github.com${api}`, {
        headers: { Accept: accept, "User-Agent": "ai-tutor", "X-GitHub-Api-Version": "2022-11-28", ...(token ? { Authorization: `Bearer ${token}` } : {}) },
        signal: AbortSignal.timeout(20_000),
      });
    } catch { throw new UserError("Couldn't reach GitHub. Try again, or paste your code instead.", 502); }
    if (r.ok) return r;
    if (r.status === 401) throw new UserError("GitHub rejected your access token. Replace it in Settings.");
    if (r.status === 404 || r.status === 409 || r.status === 422) throw new UserError(token ? "GitHub couldn't find that. Check the link, and that your token can read this repository." : "GitHub couldn't find that. If the repository is private, add a GitHub token in Settings.");
    if (r.status === 429 || (r.status === 403 && (r.headers.get("x-ratelimit-remaining") === "0" || !token))) throw new UserError(token ? "GitHub is limiting requests. Try again later." : "GitHub is limiting requests. Add a GitHub token in Settings, or try again later.");
    if (r.status === 403) throw new UserError("Your GitHub token isn't allowed to read that. It needs read-only access to Contents, Pull requests, Issues and Actions.");
    throw new UserError(`GitHub returned an error (${r.status}). Paste your code instead.`, 502);
  };
  return { token, call, json: async (api: string): Promise<any> => (await call(api)).json(), text: async (api: string, accept: string) => (await call(api, accept)).text() };
}
type GitHub = Awaited<ReturnType<typeof connect>>;

/** Fails only if GitHub says the token is wrong. */
export async function checkToken(token: string) {
  await (await connect(token)).call("/user").catch((e) => { if (e.message.includes("rejected")) throw new UserError("GitHub didn't accept this token. Copy it again, or create a new one."); });
}

/** Files that machines write. They'd crowd out the code that matters. */
const generated = (path: string) => /(^|\/)(node_modules|\.next|\.git|dist|coverage|vendor|__pycache__|\.venv|venv)\//.test(path)
  || /(^|\/)(package-lock\.json|npm-shrinkwrap\.json|yarn\.lock|pnpm-lock\.yaml|bun\.lockb?|composer\.lock|Gemfile\.lock|poetry\.lock|uv\.lock|Cargo\.lock|go\.sum)$/.test(path)
  || /\.(min\.(js|css)|map|snap|png|jpe?g|gif|webp|avif|ico|svg|pdf|zip|gz|woff2?|ttf|otf|mp[34]|mov|webm|wasm|sqlite|db)$/i.test(path);
/** Files that usually hold passwords or keys. Their contents are never sent to an AI provider. */
const secret = (path: string) => {
  const name = path.split("/").at(-1)!.toLowerCase();
  return (/^\.env(\.|$)/.test(name) && !/\.(example|sample|template|dist)$/.test(name)) || /\.(pem|key|p12|pfx|keystore|jks)$/.test(name) || /^(id_(rsa|dsa|ecdsa|ed25519)|\.npmrc|\.netrc|\.pgpass|credentials(\.json)?)$/.test(name);
};
const SECRET_NOTE = "[Not opened, because files like this usually hold passwords or keys. If it's committed, that's a problem worth raising: remove it from the repository, ignore it, and change every secret that was in it.]";

const cut = (text: string, limit: number) => (text.length > limit ? `${text.slice(0, limit)}\n\n[Cut off here: only the first part is shown.]` : text);
const inRepo = (repo: string) => `/repos/${repo.split("/").map(encodeURIComponent).join("/")}`;
const withRef = (ref?: string) => (ref ? `?ref=${encodeURIComponent(ref)}` : "");

/** A diff without generated files or secrets, so the real changes fit. */
export function cleanDiff(diff: string) {
  return diff.split(/^(?=diff --git )/m).map((part) => {
    const path = part.match(/^\+\+\+ b\/(.+)$/m)?.[1] ?? part.match(/^--- a\/(.+)$/m)?.[1] ?? part.match(/^diff --git a\/.+ b\/(.+)$/m)?.[1];
    if (!path || !part.startsWith("diff --git ")) return part;
    const title = part.slice(0, part.indexOf("\n") + 1);
    return secret(path) ? `${title}${SECRET_NOTE}\n` : generated(path) ? `${title}[Generated or binary file, not shown.]\n` : part;
  }).join("");
}

async function readFile(hub: GitHub, repo: string, path: string, ref?: string) {
  if (secret(path)) return SECRET_NOTE;
  const text = await hub.text(`${repo}/contents/${path.split("/").map(encodeURIComponent).join("/")}${withRef(ref)}`, RAW);
  return text.includes("\0") ? "[This is a binary file.]" : cut(text, FILE_LIMIT);
}

async function listFiles(hub: GitHub, repo: string, ref: string) {
  const { tree = [], truncated } = await hub.json(`${repo}/git/trees/${encodeURIComponent(ref)}?recursive=1`);
  return { files: (tree as any[]).filter((f) => f.type === "blob").map((f) => ({ path: f.path as string, size: (f.size ?? 0) as number })), truncated: !!truncated };
}

/** The current files of a repository or branch, starting with what changed most recently, until there's no room left. */
async function readRepository(hub: GitHub, name: string, wanted?: string) {
  const repo = inRepo(name);
  const ref: string = wanted ?? (await hub.json(repo)).default_branch;
  const commits: any[] = await hub.json(`${repo}/commits?per_page=6&sha=${encodeURIComponent(ref)}`);
  if (!commits.length) throw new UserError("That repository has no commits yet.");
  const sha: string = commits[0].sha; // everything is read from one commit, even if they push meanwhile
  const recent: string[] = commits.length > 1 ? ((await hub.json(`${repo}/compare/${commits.at(-1).sha}...${sha}`)).files ?? []).map((f: any) => f.filename) : [];
  const { files } = await listFiles(hub, repo, sha);
  const rank = (path: string) => (recent.includes(path) ? 0 : 1) * 100 + (/(^|\/)(readme[^/]*|package\.json)$/i.test(path) ? 0 : path.split("/").length);
  const readable = files.filter((f) => !generated(f.path)).sort((a, b) => rank(a.path) - rank(b.path) || a.size - b.size);
  const chosen: typeof readable = [];
  let room = LIMIT;
  for (const f of readable) {
    const size = secret(f.path) ? 0 : Math.min(f.size, FILE_LIMIT);
    if (chosen.length < (hub.token ? 40 : 20) && size <= room) { chosen.push(f); room -= size; }
  }
  const parts: string[] = [];
  for (let i = 0; i < chosen.length; i += 8) parts.push(...await Promise.all(chosen.slice(i, i + 8).map(async (f) => `=== ${f.path}\n${await readFile(hub, repo, f.path, sha)}`)));
  const left = files.filter((f) => !chosen.includes(f)).map((f) => f.path);
  return {
    label: `${chosen.length} of ${files.length} files in ${name}, at commit ${sha.slice(0, 7)}`,
    text: `LATEST COMMITS\n${commits.map(describeCommit).join("\n")}\n\nFILES AS THEY ARE NOW\n${parts.join("\n\n")}${left.length ? `\n\nALSO IN THE REPOSITORY, NOT SHOWN TO YOU (don't assume anything about what's in them)\n${left.slice(0, 300).join("\n")}` : ""}`,
  };
}

const describeCommit = (c: any) => `${c.sha.slice(0, 7)} ${c.commit.author?.date?.slice(0, 10) ?? ""}: ${String(c.commit.message).split("\n")[0].slice(0, 160)}`;
const describeRun = (r: any) => `${r.name}: ${r.conclusion ?? r.status} (${r.head_branch}, ${String(r.head_sha).slice(0, 7)})`;

/** Reads the work behind a GitHub link: the files as they are now, or what a commit or pull request changed. */
export async function readGitHub(link: string) {
  const target = parseGitHubUrl(link);
  const hub = await connect();
  if (!("api" in target)) return readRepository(hub, target.repo.split("/").slice(2).map(decodeURIComponent).join("/"), target.ref);
  if (target.raw && secret(target.label)) throw new UserError("That file usually holds passwords or keys, so it wasn't opened. If it's on GitHub, remove it and change the secrets in it.");
  const text = target.raw ? await hub.text(target.api, RAW) : cleanDiff(await hub.text(target.api, DIFF));
  if (!text.trim()) throw new UserError("There are no changes behind that link yet.");
  return { label: target.label, text: cut(text, LIMIT) };
}

async function overview(hub: GitHub, name: string, wanted?: string) {
  const repo = inRepo(name);
  const info = await hub.json(repo);
  const ref = wanted ?? info.default_branch;
  // Some of these need extra permissions, and an empty repository has no files. Show what there is.
  const maybe = <T,>(work: Promise<T>) => work.catch((e: Error) => e);
  const [commits, tree, open, runs, branches] = await Promise.all([
    maybe(hub.json(`${repo}/commits?per_page=10&sha=${encodeURIComponent(ref)}`)), maybe(listFiles(hub, repo, ref)),
    maybe(hub.json(`${repo}/issues?state=open&per_page=20`)), maybe(hub.json(`${repo}/actions/runs?per_page=5${wanted ? `&branch=${encodeURIComponent(ref)}` : ""}`)), maybe(hub.json(`${repo}/branches?per_page=20`)),
  ]);
  const show = (title: string, value: any, lines: (value: any) => string[]) => `${title}\n${value instanceof Error ? `(couldn't be read: ${value.message})` : lines(value).join("\n") || "(none)"}`;
  return [
    `${info.full_name}${info.private ? " (private)" : ""}${info.description ? `: ${info.description}` : ""}\nShowing branch ${ref}`,
    show("LATEST COMMITS", commits, (c) => c.map(describeCommit)),
    show("BRANCHES", branches, (b) => b.map((x: any) => x.name)),
    show("OPEN PULL REQUESTS AND ISSUES", open, (o) => o.map((i: any) => `${i.pull_request ? "Pull request" : "Issue"} ${i.number}: ${i.title}`)),
    show("RECENT TEST AND BUILD RUNS", runs, (r) => (r.workflow_runs ?? []).map(describeRun)),
    show("FILES", tree, (t) => { const kept = t.files.filter((f: any) => !/(^|\/)node_modules\//.test(f.path)); return [...kept.slice(0, 500).map((f: any) => f.path), ...(kept.length > 500 || t.truncated ? ["[More files not listed]"] : [])]; }),
  ].join("\n\n");
}

async function answer(hub: GitHub, r: GitHubRequest): Promise<string> {
  if ("repos" in r) {
    if (!hub.token) throw new UserError("They haven't added a GitHub token in Settings, so their repositories can't be listed. Ask for a link instead.");
    const repos: any[] = await hub.json("/user/repos?sort=pushed&per_page=40");
    return `THEIR REPOSITORIES\n${repos.map((x) => `${x.full_name}${x.private ? " (private)" : ""}, pushed ${x.pushed_at?.slice(0, 10)}${x.description ? `: ${x.description}` : ""}`).join("\n") || "(none this token can read)"}`;
  }
  const repo = inRepo(r.repo);
  if ("commit" in r) {
    const api = `${repo}/commits/${encodeURIComponent(r.commit)}`;
    const [info, diff] = await Promise.all([hub.json(api), hub.text(api, DIFF)]);
    return `COMMIT ${info.sha} in ${r.repo}\n${info.commit.message}\n\n${cut(cleanDiff(diff), LIMIT)}`;
  }
  if ("compare" in r) return `CHANGES ${r.compare} in ${r.repo}\n${cut(cleanDiff(await hub.text(`${repo}/compare/${encodeURIComponent(r.compare)}`, DIFF)), LIMIT)}`;
  if ("pull" in r) {
    const [info, diff] = await Promise.all([hub.json(`${repo}/pulls/${r.pull}`), hub.text(`${repo}/pulls/${r.pull}`, DIFF)]);
    const runs = await hub.json(`${repo}/actions/runs?per_page=10&head_sha=${encodeURIComponent(info.head.sha)}`).then((x) => (x.workflow_runs ?? []).map(describeRun).join("\n") || "(none)", (e) => `(couldn't be read: ${e.message})`);
    return `PULL REQUEST ${r.pull} in ${r.repo}: ${info.title} (${info.merged ? "merged" : info.state}, ${info.head.ref} into ${info.base.ref})\n${cut(info.body ?? "", 5000)}\n\nTEST AND BUILD RUNS\n${runs}\n\n${cut(cleanDiff(diff), LIMIT)}`;
  }
  if ("issue" in r) {
    const info = await hub.json(`${repo}/issues/${r.issue}`);
    return `ISSUE ${r.issue} in ${r.repo}: ${info.title} (${info.state})\n${cut(info.body ?? "", 10_000)}`;
  }
  if (!r.read) return overview(hub, r.repo, r.ref);
  return (await Promise.all(r.read.map(async (path) => `=== ${path} in ${r.repo}${r.ref ? ` at ${r.ref}` : ""}\n${await readFile(hub, repo, path, r.ref).catch((e) => problem(e))}`))).join("\n\n");
}

const problem = (e: unknown) => {
  if (!(e instanceof UserError)) console.error("[github]", e);
  return `(Couldn't be read. ${e instanceof UserError ? e.message : "Something went wrong."})`;
};

/** Fetches what the tutor asked to see. Problems become part of the answer, so it can explain them. */
export async function lookUp(body: string) {
  const requests = readRequests(body);
  if (!requests) return "That request couldn't be understood, so nothing was opened. Check the format and names, and send it again.";
  const hub = await connect().catch((e) => { console.error("[github]", e); return undefined; });
  if (!hub) return "GitHub couldn't be reached.";
  return cut((await Promise.all(requests.map((r) => answer(hub, r).catch(problem)))).join("\n\n----------\n\n"), LIMIT);
}

/** What the tutor is told about its access, for the skill's instructions. */
export async function githubAccess() {
  const [settings] = await query(`select github_token is not null as token from settings`);
  return settings?.token ? "They connected their account, so you can open public repositories and the private ones they allowed."
    : "They haven't connected an account, so you can open public repositories only and can't list theirs. For a private one, they can add a token in Settings.";
}
