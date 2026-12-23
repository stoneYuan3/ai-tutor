import assert from "node:assert/strict";
import { test } from "node:test";
import { connectionOptions } from "../src/lib/db";
import { extractJson } from "../src/lib/ai";
import { parseGitHubUrl } from "../src/lib/github";
import { checkLink, isPrivateAddress } from "../src/lib/links";
import { describeDays, parseReply } from "../src/lib/proposal";
import { busiestDay, formatMinutes, nextStudyDates, rollForward, today } from "../src/lib/schedule";

const day = (id: string, date: string, completed_on: string | null = null) => ({ id, date, completed_on });

test("study dates follow the chosen weekdays", () => {
  assert.deepEqual(nextStudyDates("2026-12-22", 5, [1, 2, 3, 4, 5]), ["2026-12-22", "2026-12-23", "2026-12-24", "2026-12-25", "2026-12-28"]);
  assert.deepEqual(busiestDay({ minutes_per_day: 30, weekdays: [1, 3] }, [{ minutes_per_day: 60, weekdays: [3, 4] }]), { day: "Wednesday", minutes: 90 });
  assert.deepEqual([90, 60, 45].map(formatMinutes), ["1 h 30 min", "1 h", "45 min"]);
  assert.deepEqual(nextStudyDates("2026-12-26", 2, [1]), ["2026-12-28", "2027-01-04"]);
});
test("missed days slide forward in order", () => {
  const days = [day("a", "2026-12-21", "2026-12-21"), day("b", "2026-12-22"), day("c", "2026-12-23")];
  assert.deepEqual(rollForward(days, "2026-12-24", [1, 2, 3, 4, 5]), [{ id: "b", date: "2026-12-24" }, { id: "c", date: "2026-12-25" }]);
  assert.deepEqual(rollForward(days, "2026-12-22", [1, 2, 3, 4, 5]), []);
});
test("today depends on the time zone", () => {
  const now = new Date("2026-12-23T03:00:00Z");
  assert.equal(today("America/New_York", now), "2026-12-22");
  assert.equal(today("Asia/Shanghai", now), "2026-12-23");
});
test("JSON is found inside prose, fences and thinking", () => {
  assert.deepEqual(extractJson('<think>{no}</think>Sure:\n```json\n{"a":1}\n```'), { a: 1 });
  assert.throws(() => extractJson("no object here"));
});
test("GitHub links", () => {
  assert.deepEqual(parseGitHubUrl("https://github.com/a/b/pull/12/files"), { api: "/repos/a/b/pulls/12", label: "Pull request 12" });
  assert.deepEqual(parseGitHubUrl("https://github.com/a/b.git"), { repo: "/repos/a/b" });
  assert.deepEqual(parseGitHubUrl("https://github.com/a/b/tree/feature/x"), { repo: "/repos/a/b", ref: "feature/x" });
  assert.throws(() => parseGitHubUrl("https://evil.example/a/b"));
  assert.throws(() => parseGitHubUrl("https://github.com.evil.example/a/b"));
});
test("private addresses are recognised", () => {
  for (const ip of ["127.0.0.1", "10.1.1.1", "192.168.1.1", "172.20.0.1", "169.254.169.254", "::1", "fd00::1", "::ffff:127.0.0.1"]) assert.equal(isPrivateAddress(ip), true, ip);
  for (const ip of ["93.184.216.34", "2606:4700::1111"]) assert.equal(isPrivateAddress(ip), false, ip);
});
test("links are classified", async () => {
  const resolve = (async (host: string) => [{ address: host === "inside.test" ? "10.0.0.1" : "93.184.216.34", family: 4 }]) as any;
  const reply = (status: number, body = "", headers = {}) => (async () => new Response(body, { status, headers })) as any;
  assert.equal(await checkLink("https://a.test/", resolve, reply(200, "<title>Docs</title>")), "ok");
  assert.equal(await checkLink("https://a.test/", resolve, reply(200, "<title>Page not found</title>")), "dead");
  assert.equal(await checkLink("https://a.test/", resolve, reply(404)), "dead");
  assert.equal(await checkLink("https://a.test/", resolve, reply(403)), "unverified");
  assert.equal(await checkLink("https://inside.test/", resolve, reply(200)), "dead");
  assert.equal(await checkLink("https://a.test/", resolve, reply(302, "", { location: "https://inside.test/" })), "dead");
  assert.equal(await checkLink("not a link", resolve, reply(200)), "dead");
  const missing = (only?: string) => (async (host: string) => {
    if (!only || host === only) throw Object.assign(new Error(), { code: "ENOTFOUND" });
    return [{ address: "93.184.216.34", family: 4 }];
  }) as any;
  assert.equal(await checkLink("https://gone.test/", missing("gone.test"), reply(200)), "dead");
  assert.equal(await checkLink("https://a.test/", missing(), reply(200)), "unverified");
});
test("remote databases are always encrypted", () => {
  assert.equal(connectionOptions("postgres://u:p@localhost:5432/db").ssl, false);
  const supabase = connectionOptions("postgres://u.ref:p%40ss@aws-0-x.pooler.supabase.com:6543/postgres?sslmode=disable");
  assert.deepEqual(supabase.ssl, { ca: undefined, rejectUnauthorized: false });
  assert.equal(supabase.connectionString, "postgres://u.ref:p%40ss@aws-0-x.pooler.supabase.com:6543/postgres");
  assert.deepEqual(connectionOptions("postgres://u:p@db.example.com/db").ssl, { ca: undefined, rejectUnauthorized: true });
});
test("overviews are read from chat replies", () => {
  const block = '```plan\n{"title":"Go","minutes":45,"focus":"Practical","days":["Monday","sat","nonsense"],"milestones":[{"title":"One","objective":"Do it"},{"nope":1}]}\n```';
  const { text, proposal } = parseReply(`Sounds good.\n\n${block}`);
  assert.equal(text, "Sounds good.");
  assert.deepEqual(proposal, { kind: "plan", title: "Go", summary: "", why: "", goal: "", focus: "practical", minutes: 45, weekdays: [1, 6], milestones: [{ title: "One", objective: "Do it" }], learned: "" });
  assert.equal(describeDays([0, 1, 6]), "Mon, Sat, Sun");
  assert.deepEqual(parseReply('Ok\n```change\n{"plan":"ab12","milestones":[{"title":"A"}]}').proposal, { kind: "change", plan: "ab12", title: undefined, summary: undefined, focus: undefined, minutes: undefined, weekdays: undefined, milestones: [{ title: "A", objective: "" }] });
  for (const bad of ["```plan\n{oops\n```", '```plan\n{"title":"No days"}\n```', '```change\n{"milestones":[{"title":"A"}]}\n```']) assert.equal(parseReply(bad).proposal?.kind, "unreadable", bad);
  // Nothing of the block shows while it streams in, and ordinary code is left alone.
  for (let i = 0; i <= block.length; i++) assert.equal(parseReply(`Hi\n\n${block.slice(0, i)}`).text, "Hi", String(i));
  assert.equal(parseReply("```ts\nconst plan = 1\n```").text, "```ts\nconst plan = 1\n```");
});

test("reads what the tutor does itself, and nothing half-finished", () => {
  const action = (body: string) => parseReply(`Done.\n\n\`\`\`action\n${body}\n\`\`\``);
  assert.deepEqual(action('{"do":"save","on":true}'), { text: "Done.", actions: [{ do: "save", title: undefined, on: true }] });
  assert.deepEqual(action('[{"do":"off","plan":"1a2b3c4d"},{"do":"Delete","plan":"1a2b3c4d"}]').actions, [{ do: "off", plan: "1a2b3c4d" }, { do: "delete", plan: "1a2b3c4d" }]);
  assert.equal((action('{"do":"on","plan":"1a2b3c4d"}\n{"do":"save"}').actions as unknown[]).length, 2);
  for (const bad of ['{"do":"save"', '{"do":"wipe","plan":"x"}', '{"do":"on"}', '{"do":"edit","plan":"x"}', "[]", '[{"do":"save"},{"do":"on"}]']) assert.equal(action(bad).actions, "unreadable", bad);
  const both = 'Here.\n\n```plan\n{"title":"T","milestones":[{"title":"A"}]}\n```\n\n```action\n{"do":"save"}\n```';
  const read = parseReply(both);
  assert.equal(read.text, "Here."); assert.equal(read.proposal?.kind, "plan"); assert.equal(read.actions?.length, 1);
  for (let i = 5; i <= both.length; i++) assert.equal(parseReply(both.slice(0, i)).text, "Here.", String(i));
});

test("plans and actions written as tags still work", () => {
  const read = parseReply('Here.\n<plan>{"title":"T","milestones":[{"title":"A"}]}</plan>\n<action>{"do":"save"}</action>');
  assert.equal(read.text, "Here."); assert.equal(read.proposal?.kind, "plan"); assert.deepEqual(read.actions, [{ do: "save", title: undefined, on: false }]);
  assert.equal(parseReply("Hi\n<pla").text, "Hi"); assert.equal(parseReply("Use <action> here").text, "Use <action> here");
});
