import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { after, before, beforeEach, test } from "node:test";
import type { Drafted, Puzzle } from "../src/lib/puzzle";

process.env.DATA_DIR = mkdtempSync(path.join(tmpdir(), "tutor-"));
const { finishPuzzle, isPuzzle, lint, mark, openPuzzle, plain } = await import("../src/lib/puzzle");
const { query, system } = await import("../src/lib/db");
const { runAs } = await import("../src/lib/context");
const { judge, makePuzzles, play } = await import("../src/lib/puzzles");
const { checkAnswer } = await import("../src/lib/tutor");
const { getTask } = await import("../src/lib/data");
const { shareDone, starCount } = await import("../src/lib/progress");
const { loadSkills } = await import("../src/lib/skills");
const { MIGRATIONS } = await import("../src/lib/migrations");

/** Terms in [brackets], verbs in {braces}, connectors between bars. */
function draft(start: string, sentence: string, marked: string, decoys: [string, "term" | "verb"][] = []): Drafted {
  const blocks = marked.split("|").map((b) => b.trim()).map((b) => (b[0] === "[" ? { text: b.slice(1, -1), kind: "term" as const } : b[0] === "{" ? { text: b.slice(1, -1), kind: "verb" as const } : { text: b, kind: "connector" as const }));
  return { question: "Q?", start, sentence, blocks, decoys: decoys.map(([text, kind]) => ({ text, kind, tempting: "t", wrong: "w" })), also: [], explain: "Why?" };
}
const samples = [
  draft("The", "The client sends the token with every request, and the server verifies it.", "[client]|{sends}|the|[token]|with every|[request]|and the|[server]|{verifies}|it", [["remembers", "verb"]]),
  draft("The", "The API authenticates the user but denies the action, so it returns 403 instead of 401.", "[API]|{authenticates}|the|[user]|but|{denies}|the|[action]|so it|{returns}|[403]|instead of|[401]"),
  draft("The", "The salt gives the same password a different hash, so the attacker can’t reuse the rainbow table.", "[salt]|{gives}|the same|[password]|a different|[hash]|so the|[attacker]|{can't reuse}|the|[rainbow table]", [["encryption key", "term"]]),
  draft("", "Git keeps the file in its history, so the developer must rotate each secret.", "[Git]|{keeps}|the|[file]|in its|[history]|so the|[developer]|{must rotate}|each|[secret]", [["must encrypt", "verb"]]),
  draft("", "PUT replaces the whole resource, so repeating the request leaves the server in the same state.", "[PUT]|{replaces}|the whole|[resource]|so|{repeating}|the|[request]|{leaves}|the|[server]|in the same|[state]", [["POST", "term"]]),
  draft("", "Prisma sends the user input as a parameter, so the database never runs it as code.", "[Prisma]|{sends}|the|[user input]|as a|[parameter]|so the|[database]|{never runs}|it|as|[code]", [["escapes", "verb"]]),
  draft("The", "The index speeds up each read, but the database must update it on each write.", "[index]|{speeds up}|each|[read]|but the|[database]|{must update}|it|on each|[write]", [["must rebuild", "verb"]]),
  draft("The", "The client sends the saved ETag, and the server sends 304 without the response body.", "[client]|{sends}|the saved|[ETag]|and the|[server]|{sends}|[304]|without the|[response body]", [["200", "term"]]),
  draft("", "When the server fails the health check, the load balancer sends the next request to another server.", "When the|[server]|{fails}|the|[health check]|the|[load balancer]|{sends}|the next|[request]|to another|[server]"),
  draft("The", "The stolen access token expires quickly, while the refresh token lets the client get a new access token.", "stolen|[access token]|{expires}|quickly|while the|[refresh token]|{lets}|the|[client]|{get}|a new|[access token]"),
];

test("the samples all pass the checks", () => { for (const s of samples) assert.deepEqual(lint(s).problems, [], s.sentence); });

test("blocks that break the rules are rejected", () => {
  const change = (from: string, to: string, i = 0) => { const d = structuredClone(samples[i]); d.blocks = d.blocks.map((b) => (b.text === from ? { ...b, text: to } : b)); return lint(d).problems.join(" "); };
  assert.match(change("token", "the token"), /contains a connector word/); assert.match(change("sends", "sends the"), /verb block "sends the"/);
  assert.match(change("with every", "with every request"), /contains the term "request"/); assert.match(change("sends", "drops"), /must spell the sentence/);
  assert.match(lint({ ...samples[0], decoys: [{ text: "banana", kind: "term", tempting: "", wrong: "" }] }).problems.join(), /Say why the decoy "banana"/);
  assert.match(lint({ ...samples[0], decoys: [{ text: "server", kind: "term", tempting: "t", wrong: "w" }] }).problems.join(), /also in the sentence/);
  assert.match(lint(draft("", "HTTP uses TCP.", "[HTTP]|{uses}|[TCP]")).problems.join(), /There are 3 blocks/);
  assert.equal(lint(samples[8]).puzzle.blocks[0].text, "when the", "a capital would show which block is first");
});

test("marking says how far it's right, and shows the answer only after three tries or once solved", () => {
  const p = finishPuzzle(lint(samples[0]).puzzle), answer = p.accepted[0];
  assert.deepEqual([...p.blocks].sort(), [...answer, "remembers"].sort());
  assert.equal(mark(p, answer).correct, true); assert.deepEqual(mark(p, answer.slice(0, 4)), { correct: false, right: 4, short: true, decoys: [] });
  const wrong = answer.map((b) => (b === "verifies" ? "remembers" : b)); assert.equal(mark(p, wrong).right, 8); assert.equal(mark(p, wrong).decoys[0].text, "remembers");
  assert.equal(openPuzzle(p, { tries: 2 }).sentence, undefined); assert.ok(openPuzzle(p, { tries: 3 }).sentence); assert.equal(JSON.stringify(openPuzzle(p)).includes("accepted"), false);
});

test("a blind solve decides whether a puzzle is good", () => {
  const d = lint(samples[0]).puzzle, p = finishPuzzle(d), answer = p.accepted[0];
  const by = (sentences: string[][], problem = "", last = false) => judge(d, p, { sentences, problem }, last);
  assert.equal(by([answer]), p); assert.equal(by([["The", ...answer]]), p, "repeating the given word is fine");
  assert.match((by([["client", "verifies", "it"]]) as string[])[0], /didn't find the sentence/);
  const trueDecoy = ["server", "remembers", "the", "token"];
  assert.match((by([answer, trueDecoy]) as string[])[0], /can also be defended/);
  const saved = by([answer, trueDecoy], "", true) as Puzzle; assert.equal(saved.decoys.length, 0); assert.equal(saved.blocks.includes("remembers"), false);
  const other = ["client", "sends", "with every", "request", "the", "token", "and the", "server", "verifies", "it"];
  assert.equal((by([answer, other], "", true) as Puzzle).accepted.length, 2);
});

const ann = "aaaaaaaa-0000-4000-8000-000000000001", bob = "bbbbbbbb-0000-4000-8000-000000000002";
const real = globalThis.fetch;
let replies: ((prompt: string) => unknown)[] = [], prompts: string[] = [];
const as = <T,>(work: () => Promise<T>) => runAs(ann, work);
before(async () => {
  for (const id of [ann, bob]) { await system.query(`insert into accounts (id) values ($1)`, [id]); await system.query(`insert into settings (user_id, active_provider) values ($1, 'custom')`, [id]); }
  await as(() => query(`insert into connections (provider, base_url, model) values ('custom', 'http://ai.test/v1', 'm')`));
  globalThis.fetch = (async (_: any, init: any) => {
    const prompt = JSON.stringify(JSON.parse(init.body).messages); prompts.push(prompt);
    const next = replies.shift(); if (!next) throw new Error("unexpected call");
    return new Response(JSON.stringify({ id: "1", object: "chat.completion", created: 1, model: "m", choices: [{ index: 0, message: { role: "assistant", content: JSON.stringify(next(prompt)) }, finish_reason: "stop" }] }), { headers: { "Content-Type": "application/json" } });
  }) as typeof fetch;
});
after(() => { globalThis.fetch = real; });
beforeEach(() => { replies = []; prompts = []; });
async function make(kind = "read", questions = ["Why A?", "Why B?"], extra: Record<string, unknown> = {}) {
  const [plan] = await query(`insert into plans (title, summary, minutes_per_day, weekdays) values ('P', 'S', 30, '[1]') returning id`);
  const [day] = await query(`insert into days (plan_id, position, title, objective) values ($1, 0, 'D', 'o') returning id`, [plan.id]);
  const [task] = await query(`insert into tasks (day_id, position, kind, device, title, minutes, brief, questions) values ($1, 0, $2, 'any', 'T', 10, 'b', $3::jsonb) returning id`, [day.id, kind, JSON.stringify(questions)]);
  for (const [k, v] of Object.entries(extra)) await query(`update tasks set ${k} = $2::jsonb where id = $1`, [task.id, JSON.stringify(v)]);
  return { id: task.id as string, get: async () => (await getTask(task.id))!.task };
}
const author = (...list: [number, Drafted][]) => () => ({ puzzles: list.map(([index, d]) => ({ index, ...d })) });
const solver = (...list: [number, Drafted][]) => () => ({ puzzles: list.map(([index, d]) => ({ index, sentences: [d.blocks.map((b) => b.text)], problem: "" })) });
const answerOf = (d: Drafted) => finishPuzzle(lint(d).puzzle).accepted[0];

test("puzzles are made, solved for two stars each, and finish the reading", () => as(async () => {
  const { id, get } = await make();
  replies = [author([0, samples[0]], [1, samples[4]]), solver([0, samples[0]], [1, samples[4]])];
  assert.deepEqual(await makePuzzles(id), { left: 0, made: 2 });
  assert.match(prompts[0], /block of its own/); assert.doesNotMatch(prompts[1], /and the server verifies it\./, "the solver never sees the answer");
  const order = answerOf(samples[0]);
  const miss = await play(id, 0, [...order].reverse(), false); assert.equal(miss.correct, false); assert.equal(miss.puzzle.sentence, undefined);
  assert.equal((await play(id, 0, order, false)).correct, true);
  let t = await get(); assert.deepEqual(t.stars, { 0: 2 }); assert.equal(shareDone(t), 0.5); assert.equal(t.done_at, null);
  await play(id, 1, answerOf(samples[4]), false);
  t = await get(); assert.ok(t.done_at); assert.deepEqual(starCount(t), { got: 4, of: 6 });
  // The third star can still be earned, and isn't lost again.
  const check = (verdict: string) => () => ({ verdict, comment: "c", improve: "", skills: [] });
  replies = [check("pass"), check("revise")];
  await checkAnswer(id, 0, "Because a stolen token works until it expires."); assert.match(prompts.at(-1)!, /only repeats or rewords it/); assert.match(prompts.at(-1)!, /Question: Why\?/);
  assert.equal((await get()).stars[0], 3); await checkAnswer(id, 0, "hm"); assert.equal((await get()).stars[0], 3);
  await assert.rejects(play(id, 0, ["nonsense"], false), /don't belong/);
  await runAs(bob, () => assert.rejects(play(id, 0, order, false), /no longer exists/));
}));

test("explaining first earns all three stars without the puzzle", () => as(async () => {
  const { id, get } = await make("read", ["Why A?"]);
  replies = [author([0, samples[0]]), solver([0, samples[0]]), () => ({ verdict: "pass", comment: "c", improve: "", skills: [] })];
  await makePuzzles(id); await checkAnswer(id, 0, "my words");
  const t = await get(); assert.equal(t.stars[0], 3); assert.ok(t.done_at);
}));

test("a bad puzzle gets one more try with the reasons, then stays a typed question", () => as(async () => {
  const { id, get } = await make("read", ["Why A?"]);
  const bad = structuredClone(samples[0]); bad.blocks[3].text = "the token"; bad.blocks[2].text = "";
  replies = [author([0, bad])];
  assert.deepEqual(await makePuzzles(id), { left: 1, made: 0 });
  replies = [author([0, samples[0]]), () => ({ puzzles: [{ index: 0, sentences: [["server", "sends", "it"]], problem: "unclear" }] })];
  assert.deepEqual(await makePuzzles(id), { left: 0, made: 0 }); assert.match(prompts[1], /contains a connector word/);
  assert.equal(isPuzzle((await get()).puzzles[0]), false);
  replies = [() => ({ verdict: "pass", comment: "c", improve: "", skills: [] })]; await checkAnswer(id, 0, "x"); assert.equal((await get()).stars[0], 3);
}));

test("what they already wrote or earned is respected", () => as(async () => {
  const typed = await make("read", ["Why A?", "Why B?"], { draft: { answers: ["half an answer", ""] }, stars: { 1: 3 } });
  replies = [author([0, samples[0]]), solver([0, samples[0]])];
  await makePuzzles(typed.id);
  const t = await typed.get(); assert.equal((t.puzzles[0] as Puzzle).explain, "Why A?", "their text answers the original question"); assert.equal(t.puzzles[1], undefined);
  const build = await make("build"); assert.deepEqual(await makePuzzles(build.id), { left: 0, made: 0 });
}));

test("two pages asking at once make the puzzles once, and an appeal can be right", () => as(async () => {
  const { id, get } = await make("read", ["Why A?"]);
  replies = [author([0, samples[0]]), solver([0, samples[0]])];
  const both = await Promise.all([makePuzzles(id), makePuzzles(id)]); assert.equal(prompts.length, 2); assert.equal(both.filter((b) => b.busy).length, 1);
  const order = ["client", "sends", "with every", "request", "the", "token", "and the", "server", "verifies", "it"];
  replies = [() => ({ correct: false, why: "no" }), () => ({ correct: true, why: "Yes" })];
  assert.equal((await play(id, 0, order, true)).correct, false); assert.equal((await play(id, 0, order, true)).correct, true);
  assert.equal(((await get()).puzzles[0] as Puzzle).accepted.length, 2); assert.equal((await play(id, 0, order, false)).correct, true); assert.equal((await get()).stars[0], 2);
}));

test("answers from before there were stars keep their worth", () => as(async () => {
  const step = MIGRATIONS.at(-1)!.split(";").find((s) => s.includes("update tasks"))!;
  const a = await make("read", ["A", "B"], { feedback: { verdict: "pass" } }), b = await make("read", ["A", "B"], { checks: { 1: { verdict: "pass" }, 0: { verdict: "revise" } } }), c = await make("read", ["A"]), d = await make("build", ["A"], { checks: { 0: { verdict: "pass" } } });
  await query(step);
  assert.deepEqual([(await a.get()).stars, (await b.get()).stars, (await c.get()).stars, (await d.get()).stars], [{ 0: 3, 1: 3 }, { 1: 3 }, {}, {}]);
}));

test("the puzzle skill stays out of normal chats", async () => {
  const all = await loadSkills({}); assert.match(all, /name="tutoring"/); assert.doesNotMatch(all, /name="puzzles"/); assert.match(await loadSkills({}, "puzzles"), /block of its own/);
  assert.equal(plain(["Hi,", "there."]), "hi there");
});
