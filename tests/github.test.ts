import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { after, before, beforeEach, test } from "node:test";

process.env.DATA_DIR = mkdtempSync(path.join(tmpdir(), "tutor-"));
const { query, system } = await import("../src/lib/db");
const { runAs } = await import("../src/lib/context");
const { checkToken, cleanDiff, lookUp, readGitHub } = await import("../src/lib/github");
const { readRequests } = await import("../src/lib/github-request");
const { parseReply } = await import("../src/lib/proposal");
const { streamReply } = await import("../src/lib/ai");

const ann = "aaaaaaaa-0000-4000-8000-000000000001";
const real = globalThis.fetch;
let answers: Record<string, unknown> = {}, asked: string[] = [], replies: string[] = [], prompts: any[] = [];
before(async () => {
  await system.query(`insert into accounts (id) values ($1)`, [ann]); await system.query(`insert into settings (user_id, active_provider) values ($1, 'custom')`, [ann]);
  await runAs(ann, () => query(`insert into connections (provider, base_url, model) values ('custom', 'http://ai.test/v1', 'm')`));
  globalThis.fetch = (async (input: any, init: any) => {
    const url = String(input?.url ?? input);
    if (url.startsWith("http://ai.test")) {
      prompts.push(JSON.parse(init.body));
      const words = replies.shift()!.match(/[\s\S]{1,7}/g)!;
      return new Response(words.map((w) => `data: ${JSON.stringify({ id: "1", object: "chat.completion.chunk", created: 1, model: "m", choices: [{ index: 0, delta: { content: w }, finish_reason: null }] })}\n\n`).join("") + `data: ${JSON.stringify({ id: "1", object: "chat.completion.chunk", created: 1, model: "m", choices: [{ index: 0, delta: {}, finish_reason: "stop" }] })}\n\n` + "data: [DONE]\n\n", { headers: { "Content-Type": "text/event-stream" } });
    }
    const api = url.replace("https://api.github.com", "") + (init.headers.Accept.includes("diff") ? " diff" : "");
    asked.push(api);
    if (init.headers.Authorization === "Bearer wrong") return new Response("{}", { status: 401 });
    const found = answers[api];
    return found === undefined ? new Response("{}", { status: 404 }) : new Response(typeof found === "string" ? found : JSON.stringify(found));
  }) as typeof fetch;
});
beforeEach(() => { answers = {}; asked = []; replies = []; prompts = []; });
after(() => { globalThis.fetch = real; });
const as = <T,>(work: () => Promise<T>) => runAs(ann, work);

test("requests can't reach anything but the repository they name", () => {
  assert.deepEqual(readRequests('{"repo":"https://github.com/a/b.git","read":["./src/x.ts"]}'), [{ repo: "a/b", ref: undefined, read: ["src/x.ts"] }]);
  assert.equal(readRequests('{"repos":true}\n{"repo":"a/b","pull":3}')?.length, 2);
  for (const bad of ['{"repo":"a"}', '{"repo":"../user"}', '{"repo":"a/.."}', '{"repo":"a/b","read":["../../../user"]}', '{"repo":"a/b","read":["x/../../y"]}', '{"repo":"a/b","ref":"../x"}', '{"repo":"a/b","commit":".."}', '{"repo":"a/b","pull":"1/../2"}', '{"repo":"a/b?x","read":["y"]}', "[]", "{oops"])
    assert.equal(readRequests(bad), undefined, bad);
});

test("secrets are never opened and lock files don't crowd out code", async () => {
  answers["/repos/a/b/contents/.env.example"] = "KEY=";
  const found = await as(() => lookUp('{"repo":"a/b","read":[".env","config/.env.local","certs/site.pem",".env.example","gone.ts"]}'));
  assert.deepEqual(asked.sort(), ["/repos/a/b/contents/.env.example", "/repos/a/b/contents/gone.ts"]);
  assert.equal(found.match(/Not opened/g)?.length, 3); assert.match(found, /KEY=/); assert.match(found, /gone\.ts in a\/b\n\(Couldn't be read/);
  const part = (name: string, line: string) => `diff --git a/${name} b/${name}\nindex 1..2\n--- a/${name}\n+++ b/${name}\n@@ -1 +1 @@\n+${line}\n`;
  const diff = cleanDiff(part("src/a.ts", "good") + part(".env", "PASSWORD=hunter2") + part("package-lock.json", "noise"));
  assert.match(diff, /\+good/); assert.doesNotMatch(diff, /hunter2|noise/); assert.match(diff, /b\/\.env\n\[Not opened/);
});

test("a repository link reads the files as they are now, the first commit's too", async () => {
  const commit = (sha: string) => ({ sha, commit: { message: `made ${sha}`, author: { date: "2026-12-23T00:00:00Z" } } });
  Object.assign(answers, {
    "/repos/a/b": { default_branch: "main" }, "/repos/a/b/commits?per_page=6&sha=main": [commit("bbbbbbbbb"), commit("aaaaaaaaa")], "/repos/a/b/compare/aaaaaaaaa...bbbbbbbbb": { files: [{ filename: "src/new.ts" }] },
    "/repos/a/b/git/trees/bbbbbbbbb?recursive=1": { tree: [["src/new.ts", 9], ["first.ts", 9], ["package-lock.json", 900000], ["huge.ts", 90000000], [".env", 5]].map(([path, size]) => ({ path, size, type: "blob" })) },
    "/repos/a/b/contents/src/new.ts?ref=bbbbbbbbb": "NEW", "/repos/a/b/contents/first.ts?ref=bbbbbbbbb": "FIRST", "/repos/a/b/contents/huge.ts?ref=bbbbbbbbb": "x".repeat(90_000),
  });
  const { text, label } = await as(() => readGitHub("https://github.com/a/b"));
  assert.ok(text.indexOf("NEW") < text.indexOf("FIRST")); assert.match(text, /\.env\n\[Not opened/); assert.match(text, /NOT SHOWN[\s\S]+package-lock\.json/); assert.match(text, /Cut off here/);
  assert.equal(label, "4 of 5 files in a/b, at commit bbbbbbb");
  await assert.rejects(as(() => readGitHub("https://github.com/a/b/blob/main/.env")), /passwords or keys/);
});

test("the model stops when it asks, sees the answer, and carries on", async () => {
  answers["/repos/a/b/contents/x.ts"] = "const secretOfTheFile = 42";
  replies = ['Let me look.\n\n```github\n{"repo":"a/b","read":["x.ts"]}\n```\n\nIt surely says 7.', "It says 42."];
  let saved = "", whole = false;
  const text = await as(async () => (await streamReply("s", [{ role: "user", content: "check" }], async (t, complete) => { saved = t; whole = complete; }, { tools: { github: lookUp } })).text());
  assert.equal(text, saved); assert.equal(whole, true); assert.doesNotMatch(text, /surely|secretOfTheFile/);
  assert.match(JSON.stringify(prompts[1].messages), /secretOfTheFile = 42/);
  const read = parseReply(text);
  assert.equal(read.text.replace(/\n+/g, " "), "Let me look. It says 42."); assert.deepEqual(read.looked, [{ kind: "github", text: "x.ts" }]); assert.equal(read.looking, undefined);
  assert.equal(parseReply(text.slice(0, text.indexOf("It says"))).looking?.length, 1);
});

test("it can't go on asking forever, and forgetting to close the block is fine", async () => {
  replies = Array.from({ length: 30 }, () => 'Again.\n```github\n{"repo":"a/b","read":["x.ts"]}');
  const text = await as(async () => (await streamReply("s", [{ role: "user", content: "check" }], async () => {}, { tools: { github: lookUp } })).text());
  assert.equal(prompts.length, 9); assert.match(parseReply(text).text, /smaller part of it\.$/);
});

test("a wrong token is refused when it's saved", async () => {
  await assert.rejects(as(() => checkToken("wrong")), /didn't accept/);
  await as(() => checkToken("fine"));
});

test("stopping while it reads keeps the message once, right away", async () => {
  replies = ['Let me look.\n```github\n{"repo":"a/b"}\n```'];
  const saves: [string, boolean][] = [], left = new AbortController();
  await as(async () => {
    const reader = (await streamReply("s", [{ role: "user", content: "check" }], async (t, complete) => { saves.push([t, complete]); }, { disconnected: left.signal, tools: { github: () => new Promise(() => {}) } })).body!.getReader();
    let text = "";
    while (!parseReply(text).looking) text += new TextDecoder().decode((await reader.read()).value);
    left.abort(); await reader.cancel();
    await new Promise((r) => setTimeout(r, 100));
  });
  assert.equal(saves.length, 1); assert.equal(saves[0][1], false); assert.match(saves[0][0], /^Let me look\./); assert.equal(prompts.length, 1);
});
