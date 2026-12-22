import { query } from "./db";
import { rollForward, today } from "./schedule";

export type Resource = { title: string; url: string; section: string; why: string; status: "ok" | "unverified" | "dead" };
export type Feedback = { verdict: "pass" | "revise"; summary: string; strengths: string[]; improvements: { title: string; detail: string }[]; next_step: string; source?: string };
export type Task = {
  id: string; day_id: string; position: number; kind: "read" | "practice" | "build"; device: "any" | "laptop"; title: string; minutes: number; brief: string;
  lesson_topic: string | null; lesson: string | null; resources: Resource[]; look_for: string[]; criteria: string[]; questions: string[];
  draft: Draft; feedback: Feedback | null; reviewed: boolean; scroll: number; done_at: string | null;
};
export type Draft = { answers?: string[]; work?: string; link?: string };
export type Day = { id: string; plan_id: string; position: number; date: string; title: string; objective: string; intro: string; completed_on: string | null };
export type Plan = { id: string; title: string; summary: string; why: string; interest: string; minutes_per_day: number; weekdays: number[]; status: "active" | "completed" | "ended"; created_at: string };
export type Skill = { id: string; name: string; level: number; evidence: { note: string; date: string }[]; updated_at: string };
export type Settings = {
  about: string; instructions: string; language: string; timezone: string; minutes_per_day: number; weekdays: number[]; reminder_time: string; reminder_on: boolean;
  last_reminder: string; active_provider: string | null; github_token: string | null; vapid: { publicKey: string; privateKey: string } | null;
};

export const LEVELS = ["Introduced", "Practised", "Comfortable", "Solid"];

export const getSettings = async () => (await query<Settings>(`select * from settings`))[0];
export const getSkills = () => query<Skill>(`select * from skills order by level desc, updated_at desc`);
export const getTasks = (dayId: string) => query<Task>(`select * from tasks where day_id = $1 order by position`, [dayId]);
export const getDays = (planId: string) => query<Day>(`select * from days where plan_id = $1 order by position`, [planId]);
export const isId = (id: string) => /^[0-9a-f-]{36}$/i.test(id);

export async function getTask(id: string) {
  if (!isId(id)) return undefined;
  const [task] = await query<Task>(`select * from tasks where id = $1`, [id]);
  if (!task) return undefined;
  const [day] = await query<Day>(`select * from days where id = $1`, [task.day_id]);
  const [plan] = await query<Plan>(`select * from plans where id = $1`, [day.plan_id]);
  return { task, day, plan };
}

/** The active plan with its days, after sliding any missed days forward. */
export async function getActivePlan() {
  const [plan] = await query<Plan>(`select * from plans where status = 'active'`);
  if (!plan) return undefined;
  const settings = await getSettings();
  const now = today(settings.timezone);
  let days = await getDays(plan.id);
  const moved = rollForward(days, now, plan.weekdays);
  if (moved.length) {
    for (const d of moved) await query(`update days set date = $2 where id = $1`, [d.id, d.date]);
    days = await getDays(plan.id);
  }
  const next = days.find((d) => !d.completed_on);
  return { plan, days, now, settings, current: next && next.date <= now ? next : undefined, next, finishedToday: days.filter((d) => d.completed_on === now).at(-1) };
}
