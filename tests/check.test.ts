import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { after, before, test } from "node:test";

process.env.DATA_DIR = mkdtempSync(path.join(tmpdir(), "tutor-"));
const { query, system } = await import("../src/lib/db");
const { runAs } = await import("../src/lib/context");
const { checkAnswer, submitTask } = await import("../src/lib/tutor");
const { getTask } = await import("../src/lib/data");
const { partLabel, shareDone } = await import("../src/lib/progress");

const ann = "aaaaaaaa-0000-4000-8000-000000000001", bob = "bbbbbbbb-0000-4000-8000-000000000002";
const real = globalThis.fetch;
let verdict = "pass", fail = false, prompt = "";
before(async () => {
  for (const id of [ann, bob]) { await system.query(`insert into accounts (id) values ($1)`, [id]); await system.query(`insert into settings (user_id, active_provider) values ($1, 'custom')`, [id]); }
  await as(() => query(`insert into connections (provider, base_url, model) values ('custom', 'http://ai.test/v1', 'm')`));
  globalThis.fetch = (async (_: any, init: any) => {
    prompt = init.body;
    if (fail) return new Response("{}", { status: 401 });
    const content = JSON.stringify({ verdict, comment: `${verdict} comment`, improve: "", summary: "s", next_step: "n", skills: [{ name: "HTTP", level: 3, evidence: "said so" }] });
    return new Response(JSON.stringify({ id: "1", object: "chat.completion", created: 1, model: "m", choices: [{ index: 0, message: { role: "assistant", content }, finish_reason: "stop" }] }), { headers: { "Content-Type": "application/json" } });
  }) as typeof fetch;
});
after(() => { globalThis.fetch = real; });
const as = <T,>(work: () => Promise<T>) => runAs(ann, work);
async function make(kind: string) {
  const [plan] = await query(`insert into plans (title, summary, minutes_per_day, weekdays) values ('P', 'S', 30, '[1]') returning id`);
  const [day] = await query(`insert into days (plan_id, position, title, objective) values ($1, 0, 'D', 'o') returning id`, [plan.id]);
  const [task] = await query(`insert into tasks (day_id, position, kind, device, title, minutes, brief, questions) values ($1, 0, $2, 'any', 'T', 10, 'b', '["Why DNS?","Why stateless?"]') returning id`, [day.id, kind]);
  return { id: task.id as string, get: async () => (await getTask(task.id))!.task };
}

test("a reading is partly done after one answer passes, and done after all of them", () => as(async () => {
  const { id, get } = await make("read");
  verdict = "revise"; await checkAnswer(id, 0, "because");
  let t = await get(); assert.equal(shareDone(t), 0); assert.equal(partLabel(t), ""); assert.equal(t.done_at, null);
  verdict = "pass"; await checkAnswer(id, 0, " to find the address ");
  assert.match(prompt, /PREVIOUS FEEDBACK[\s\S]+because/);
  t = await get(); assert.equal(shareDone(t), 0.5); assert.equal(partLabel(t), "1 of 2 questions done"); assert.equal(t.done_at, null);
  assert.equal(t.checks[0].answer, "to find the address");
  await checkAnswer(id, 1, "no memory");
  t = await get(); assert.ok(t.done_at); assert.equal(shareDone(t), 1);
  assert.deepEqual(t.draft.answers, [" to find the address ", "no memory"], "the final answers are kept");
  const [skill] = await query(`select level from skills where name = 'HTTP'`); assert.equal(skill.level, 1, "one step a day at most, however many answers pass");
}));

test("the answer is kept when the review fails, and other answers aren't touched", () => as(async () => {
  const { id, get } = await make("read");
  await query(`update tasks set draft = '{"answers":["","second"],"work":"w"}' where id = $1`, [id]);
  fail = true; await assert.rejects(checkAnswer(id, 0, "first")); fail = false;
  const t = await get(); assert.deepEqual(t.draft, { answers: ["first", "second"], work: "w" }); assert.deepEqual(t.checks, {});
  await assert.rejects(checkAnswer(id, 0, "  "), /Write an answer/); await assert.rejects(checkAnswer(id, 2, "x"), /no longer exists/);
}));

test("answers alone don't finish a task that also needs work, and nobody else can check them", async () => {
  const { id, get } = await as(() => make("build"));
  await as(async () => { await checkAnswer(id, 0, "a"); await checkAnswer(id, 1, "b"); const t = await get(); assert.equal(t.done_at, null); assert.equal(Math.round(shareDone(t) * 100), 67); });
  await runAs(bob, () => assert.rejects(checkAnswer(id, 0, "mine"), /no longer exists/));
});

test("two answers can be checked at the same time", () => as(async () => {
  const { id, get } = await make("read");
  await query(`update tasks set draft = '{"answers":["a","b"]}' where id = $1`, [id]);
  await Promise.all([checkAnswer(id, 0, "a"), checkAnswer(id, 1, "b")]);
  const t = await get(); assert.equal(Object.keys(t.checks).length, 2); assert.ok(t.done_at);
}));

test("feedback on code never sees the answers, and a task needs both to be done", () => as(async () => {
  const { id, get } = await make("build");
  await assert.rejects(submitTask(id, { answers: ["only an answer", ""], work: "", link: "" }), /Add a GitHub link or paste/);
  verdict = "pass"; await submitTask(id, { answers: ["my private answer", ""], work: "const app = 1", link: "" });
  assert.match(prompt, /const app = 1/); assert.doesNotMatch(prompt, /my private answer|Why DNS|left blank/); assert.match(prompt, /reviewed separately/);
  let t = await get(); assert.equal(t.done_at, null); assert.deepEqual(t.draft.answers, ["my private answer", ""], "still saved"); assert.equal(partLabel(t), "work passed, 0 of 2 questions done");
  await checkAnswer(id, 0, "a"); assert.equal((await get()).done_at, null);
  await checkAnswer(id, 1, "b"); assert.ok((await get()).done_at);
  const other = await make("build"); await checkAnswer(other.id, 0, "a"); await checkAnswer(other.id, 1, "b"); assert.equal((await other.get()).done_at, null);
  verdict = "revise"; await submitTask(other.id, { work: "x" }); assert.equal((await other.get()).done_at, null);
  verdict = "pass"; await submitTask(other.id, { work: "y" }); assert.ok((await other.get()).done_at);
}));
