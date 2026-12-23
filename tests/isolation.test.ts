import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { before, test } from "node:test";

process.env.DATA_DIR = mkdtempSync(path.join(tmpdir(), "tutor-"));
const { query, system } = await import("../src/lib/db");
const { runAs } = await import("../src/lib/context");

const ann = "aaaaaaaa-0000-4000-8000-000000000001", bob = "bbbbbbbb-0000-4000-8000-000000000002";
before(async () => {
  for (const id of [ann, bob]) {
    await system.query(`insert into accounts (id) values ($1)`, [id]);
    await system.query(`insert into settings (user_id) values ($1)`, [id]);
  }
});

test("every table is locked, and personal ones have a rule", async () => {
  const tables = await system.query(`select c.relname as name, c.relrowsecurity as locked,
    exists (select 1 from information_schema.columns k where k.table_name = c.relname and k.column_name = 'user_id') as personal,
    (select count(*)::int from pg_policies p where p.tablename = c.relname and p.roles = '{tutor_app}') as rules
    from pg_class c where c.relnamespace = 'public'::regnamespace and c.relkind = 'r'`);
  assert.ok(tables.length > 14);
  for (const t of tables) {
    assert.equal(t.locked, true, `${t.name} isn't locked`);
    assert.equal(t.rules, t.personal ? 1 : 0, `${t.name} has the wrong rules`);
  }
});

test("nobody can read, change or plant data in someone else's space", async () => {
  const [plan] = await runAs(ann, () => query(`insert into plans (title, summary, minutes_per_day, weekdays) values ('Ann''s', '', 60, '[1]') returning id, user_id`));
  assert.equal(plan.user_id, ann);
  await runAs(bob, async () => {
    assert.deepEqual(await query(`select * from plans`), []);
    assert.deepEqual(await query(`update plans set title = 'Mine now' where id = $1 returning id`, [plan.id]), []);
    assert.deepEqual(await query(`delete from plans where id = $1 returning id`, [plan.id]), []);
    await assert.rejects(query(`insert into plans (title, summary, minutes_per_day, weekdays, user_id) values ('Planted', '', 60, '[1]', $1)`, [ann]), /row-level security/);
    assert.equal((await query(`select * from settings`)).length, 1);
    for (const table of ["accounts", "app_state", "attempts", "schema_version"]) await assert.rejects(query(`select * from ${table}`), /permission denied/, table);
  });
  assert.equal((await runAs(ann, () => query(`select title from plans`)))[0].title, "Ann's");
});

test("work happening at the same time stays separate", async () => {
  const seen = await Promise.all(Array.from({ length: 40 }, (_, i) => runAs(i % 2 ? ann : bob, async () => {
    await new Promise((r) => setTimeout(r, Math.random() * 20));
    return (await query(`select user_id from settings`)).map((r) => r.user_id).join() === (i % 2 ? ann : bob);
  })));
  assert.ok(seen.every(Boolean));
});

test("deleting an account removes everything in it", async () => {
  await system.query(`delete from accounts where id = $1`, [ann]);
  assert.equal((await system.query(`select count(*)::int as n from plans where user_id = $1`, [ann]))[0].n, 0);
});
