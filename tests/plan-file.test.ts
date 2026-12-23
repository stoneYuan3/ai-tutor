import assert from "node:assert/strict";
import { test } from "node:test";
import { exportPlan, importPlan, type PlanFile } from "../src/lib/plan-file";

const plan: PlanFile = {
  title: "Build: a \"notes\" API", summary: "You'll ship it.\n\n## Not a day\n\nReally.", why: "It fits.", interest: "Something with a database", focus: "practical", minutes_per_day: 45, weekdays: [1, 3, 5],
  days: [
    { title: "Design it", objective: "A design you can defend", intro: "Paper first.", completed_on: "2026-12-22", tasks: [{
      kind: "read", device: "any", title: "Read about methods", minutes: 20, done: true, brief: "Look here:\n\n```sh\n# Day 9: a comment, not a heading\n## Day 9: also code\n```\n\n## Day 3: a trap\n\n- [x] Done is just text here",
      lesson_topic: "Naming things", lesson: "## Nouns\n\nUse them.", resources: [{ title: "Docs [v2]", url: "https://example.com/a_(b)", section: "Intro", why: "It's short", status: "ok" }],
      look_for: ["Safe methods"], criteria: ["You can explain `PUT`"], questions: ["Why?"], feedback: { verdict: "pass", summary: "Clear.", strengths: [], improvements: [{ title: "Name failures", detail: "" }], next_step: "Go on." },
    }] },
    { title: "Build it", objective: "It runs", intro: "", completed_on: null, tasks: [{ kind: "build", device: "laptop", title: "Write it", minutes: 45, done: false, brief: "Go.\n\n```ts\nunclosed", lesson_topic: null, lesson: null, resources: [], look_for: [], criteria: [], questions: [], feedback: null }] },
    { title: "Ship it", objective: "It's live", intro: "", completed_on: null, tasks: [] },
  ],
};

test("a plan survives being exported and imported", () => {
  const back = importPlan(exportPlan(plan, true))!;
  assert.equal(back.title, plan.title);
  assert.deepEqual([back.focus, back.minutes_per_day, back.weekdays, back.why, back.interest], ["practical", 45, [1, 3, 5], "It fits.", "Something with a database"]);
  assert.match(back.summary, /You'll ship it[\s\S]*Not a day/);
  assert.deepEqual(back.days.map((d) => [d.title, d.objective, d.intro, d.completed_on, d.tasks.length]), [["Design it", "A design you can defend", "Paper first.", "2026-12-22", 1], ["Build it", "It runs", "", null, 1], ["Ship it", "It's live", "", null, 0]]);
  const [task] = back.days[0].tasks, original = plan.days[0].tasks[0];
  for (const key of ["kind", "device", "title", "minutes", "done", "lesson_topic", "look_for", "criteria", "questions", "feedback"] as const) assert.deepEqual(task[key], original[key], key);
  assert.deepEqual(task.resources, [{ title: "Docs v2", url: "https://example.com/a_(b)", section: "Intro", why: "It's short", status: "unverified" }]);
  assert.match(task.brief, /^Look here:[\s\S]*## Day 9: also code[\s\S]*##### Day 3: a trap[\s\S]*Done is just text here$/);
  assert.match(task.lesson!, /Nouns/);
  // Exporting again gives the same file, so nothing drifts over time.
  assert.equal(exportPlan(importPlan(exportPlan(plan, true))!, true), exportPlan(back, true));
});
test("progress can be left out", () => {
  const text = exportPlan(plan, false);
  assert.doesNotMatch(text, /done on|Review|days_done|- \[x\] Done\n- Type/);
  const back = importPlan(text)!;
  assert.ok(back.days.every((d) => !d.completed_on && d.tasks.every((t) => !t.done && !t.feedback)));
});
test("hand edits and hostile files are handled", () => {
  const edited = exportPlan(plan, true).replace(/\n/g, "\r\n").replace("- [ ] Done", "- [X] Done").replace("minutes_per_day: 45", "minutes_per_day: 99999");
  assert.equal(importPlan(edited)!.days[1].tasks[0].done, true);
  assert.equal(importPlan(edited)!.minutes_per_day, 480);
  assert.equal(importPlan(exportPlan(plan, true).replace("https://example.com/a_(b)", "javascript:alert(1)"))!.days[0].tasks[0].resources.length, 0);
  for (const other of ["# My plan\n\n- do things", "---\ntitle: x\n---\n# x", "---\n: : :\n---\nx", ""]) assert.equal(importPlan(other), undefined);
});
