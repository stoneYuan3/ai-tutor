import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";

process.env.DATA_DIR = mkdtempSync(path.join(tmpdir(), "tutor-"));
const { query, system } = await import("../src/lib/db");
const { runAs } = await import("../src/lib/context");
const { changePlan, editPlan, prepareDay, undoChange } = await import("../src/lib/tutor");
const { recentChats } = await import("../src/lib/chat");
const { getChanges, getPlan, setActive } = await import("../src/lib/data");

const ann = "aaaaaaaa-0000-4000-8000-000000000001", bob = "bbbbbbbb-0000-4000-8000-000000000002", chat = "cccccccc-0000-4000-8000-000000000003";
const change = (...titles: string[]) => ({ kind: "change" as const, plan: "", minutes: 30, milestones: titles.map((title) => ({ title, objective: title })) });
const days = async (id: string) => (await query(`select title from days where plan_id = $1 order by position`, [id])).map((d) => d.title).join();

async function plan(done: number, ...titles: string[]) {
  const [{ id }] = await query(`insert into plans (title, summary, minutes_per_day, weekdays) values ('Original', 'S', 60, '[1,2,3]') returning id`);
  for (const [i, title] of titles.entries()) {
    const [day] = await query(`insert into days (plan_id, position, title, objective, completed_on) values ($1,$2,$3,'o',$4) returning id`, [id, i, title, i < done ? "2026-01-01" : null]);
    for (const [j, name] of ["first", "second"].entries()) await query(`insert into tasks (day_id, position, kind, device, title, minutes, brief, criteria) values ($1,$2,'read','any',$3,10,'b','["c"]')`, [day.id, j, `${title} ${name}`]);
  }
  return id as string;
}

test("changes undo one at a time, newest first, with their tasks", async () => {
  for (const id of [ann, bob]) { await system.query(`insert into accounts (id) values ($1)`, [id]); await system.query(`insert into settings (user_id) values ($1)`, [id]); }
  const id = await runAs(ann, async () => {
    const id = await plan(1, "A", "B", "C");
    await setActive(id, true, "UTC");
    const first = await changePlan(id, change("X", "Y", "Z"), chat);
    const second = await editPlan(id, { title: "Renamed", weekdays: [6] });
    assert.equal(await days(id), "A,X,Y,Z");
    await assert.rejects(undoChange(id, first), /changed again/);
    await undoChange(id, second);
    assert.equal((await getPlan(id))!.title, "Original"); assert.deepEqual((await getPlan(id))!.weekdays, [1, 2, 3]); assert.equal(await days(id), "A,X,Y,Z");
    assert.deepEqual((await getChanges()).get(id), { undo: first, undone: [second] });
    await undoChange(id);
    assert.equal(await days(id), "A,B,C"); assert.equal((await getPlan(id))!.minutes_per_day, 60);
    const tasks = await query(`select t.title, t.position, t.criteria from tasks t join days d on d.id = t.day_id where d.title = 'B' order by t.position`);
    assert.deepEqual(tasks, [{ title: "B first", position: 0, criteria: ["c"] }, { title: "B second", position: 1, criteria: ["c"] }]);
    assert.equal((await query(`select 1 from days where plan_id = $1 and completed_on is null and date is null`, [id])).length, 0, "the days have dates again");
    await assert.rejects(undoChange(id), /no change to undo/);
    return id;
  });
  await runAs(bob, async () => { assert.equal((await getChanges()).size, 0); await assert.rejects(undoChange(id), /no longer exists/); });
});

test("work on the new days is never thrown away", () => runAs(ann, async () => {
  const id = await plan(0, "A", "B");
  await changePlan(id, change("X"), chat);
  const [day] = await query(`select id from days where plan_id = $1`, [id]);
  await query(`insert into tasks (day_id, position, kind, device, title, minutes, brief, done_at) values ($1,0,'read','any','t',10,'b',now())`, [day.id]);
  await assert.rejects(undoChange(id), /already worked on/);
  assert.equal(await days(id), "X");
}));

test("undoing extra days finishes a finished plan again", () => runAs(ann, async () => {
  const id = await plan(2, "A", "B");
  await query(`update plans set status = 'completed' where id = $1`, [id]);
  await changePlan(id, change("C"), chat);
  await setActive(id, true, "UTC");
  await undoChange(id);
  const after = (await getPlan(id))!;
  assert.deepEqual([after.status, after.active, await days(id)], ["completed", false, "A,B"]);
}));

test("a day they asked about keeps its conversation", () => runAs(ann, async () => {
  const id = await plan(0, "A", "B");
  const [task] = await query(`select t.id, t.day_id from tasks t join days d on d.id = t.day_id where d.plan_id = $1 and d.title = 'A' and t.position = 1`, [id]);
  await query(`insert into messages (task_id, role, content) values ($1, 'user', 'why?')`, [task.id]);
  await changePlan(id, change("X"), chat);
  assert.equal(await days(id), "A,X");
  // Recent chats hold ordinary chats and task conversations together, newest message first.
  const [older, newer] = ["dddddddd-0000-4000-8000-000000000004", "dddddddd-0000-4000-8000-000000000005"];
  await query(`insert into chats (id, title, updated_at) values ($1, 'Older', now() - interval '1 day'), ($2, 'Newer', now() + interval '1 day')`, [older, newer]);
  assert.deepEqual((await recentChats()).filter((r) => [older, newer, task.id].includes(r.id)), [{ id: newer, title: "Newer", task: false }, { id: task.id, title: "A second", task: true }, { id: older, title: "Older", task: false }]);
  await assert.rejects(prepareDay(task.day_id, true), /asked about them/);
  await undoChange(id);
  assert.equal(await days(id), "A,B");
  assert.equal((await query(`select 1 from messages where task_id = $1`, [task.id])).length, 1);
}));
