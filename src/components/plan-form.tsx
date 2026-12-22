"use client";
import { useEffect, useState } from "react";
import { Problem, Waiting } from "./bits";
import { send, useAction } from "./client";

const DAYS = [[1, "Mon"], [2, "Tue"], [3, "Wed"], [4, "Thu"], [5, "Fri"], [6, "Sat"], [0, "Sun"]] as const;
const PERIODS = [[7, "1 week"], [14, "2 weeks"], [21, "3 weeks"], [28, "4 weeks"]] as const;

export function PlanForm({ about, minutes, weekdays, replacing }: { about: string; minutes: number; weekdays: number[]; replacing?: string }) {
  const [form, set] = useState({ interest: "", about, minutes: String(minutes), weekdays, periodDays: 14 });
  const { busy, error, run, router } = useAction();
  useEffect(() => { if (busy) window.scrollTo(0, 0); }, [busy]);
  if (busy) return <div className="stack"><h1>Drafting your plan</h1><Waiting>Your tutor is working out what each day should achieve. This usually takes under a minute.</Waiting></div>;
  return (
    <form className="stack wide" onSubmit={(e) => { e.preventDefault(); run(async () => {
      await send("POST", "/api/plans", { ...form, minutes: Number(form.minutes), timezone: Intl.DateTimeFormat().resolvedOptions().timeZone });
      router.push("/plan");
    }); }}>
      <h1>Create a plan</h1>
      <div className="field"><label htmlFor="interest">What do you want to learn?</label>
        <p className="soft small" id="interest-help">Leave this empty and your tutor will choose, based on what you know and what you've finished.</p>
        <textarea id="interest" aria-describedby="interest-help" value={form.interest} onChange={(e) => set({ ...form, interest: e.target.value })} placeholder="A topic, a technology, or something you'd like to build" /></div>
      <div className="field"><label htmlFor="about">What can you already do?</label>
        <p className="soft small" id="about-help">Your experience, the tools you use, and where you want to get to. This is saved for next time.</p>
        <textarea id="about" aria-describedby="about-help" value={form.about} onChange={(e) => set({ ...form, about: e.target.value })} /></div>
      <fieldset><legend>How long should the plan run?</legend><div className="choices">{PERIODS.map(([value, label]) => (
        <label key={value}><input type="radio" name="period" checked={form.periodDays === value} onChange={() => set({ ...form, periodDays: value })} />{label}</label>))}</div></fieldset>
      <fieldset><legend>Which days can you study?</legend><div className="choices">{DAYS.map(([value, label]) => (
        <label key={value}><input type="checkbox" checked={form.weekdays.includes(value)} onChange={(e) => set({ ...form, weekdays: e.target.checked ? [...form.weekdays, value] : form.weekdays.filter((d) => d !== value) })} />{label}</label>))}</div></fieldset>
      <div className="field" style={{ maxWidth: "12rem" }}><label htmlFor="minutes">Minutes per day</label>
        <input id="minutes" type="number" min={10} max={480} step={5} required value={form.minutes} onChange={(e) => set({ ...form, minutes: e.target.value })} /></div>
      <div className="stack">
        <Problem>{error}</Problem>
        {replacing && <p className="soft">This replaces your current plan, {replacing}. Your progress and skills are kept.</p>}
        <div><button className="btn primary">Create plan</button></div>
      </div>
    </form>
  );
}

export function PlanActions() {
  const [open, setOpen] = useState<"" | "change" | "end">("");
  const [note, setNote] = useState("");
  const { busy, error, run } = useAction();
  const act = async (work: () => Promise<unknown>) => { if (await run(work)) { setOpen(""); setNote(""); } };
  if (busy && open === "change") return <Waiting>Rewriting the days you haven't started. This can take a minute.</Waiting>;
  return <div className="stack">
    {!open && <div className="row"><button className="btn" onClick={() => setOpen("change")}>Change this plan</button><button className="link" onClick={() => setOpen("end")}>End plan</button></div>}
    {open === "change" && <form className="stack" onSubmit={(e) => { e.preventDefault(); act(() => send("PATCH", "/api/plans/active", { note })); }}>
      <div className="field"><label htmlFor="note">What should change?</label><textarea id="note" autoFocus required value={note} onChange={(e) => setNote(e.target.value)} placeholder="Too easy, less theory, use a different project…" /></div>
      <div className="row"><button className="btn primary">Rewrite remaining days</button><button type="button" className="link" onClick={() => setOpen("")}>Cancel</button></div></form>}
    {open === "end" && <div className="stack"><p>End this plan? Finished work and skills are kept.</p>
      <div className="row"><button className="btn primary" disabled={busy} onClick={() => act(() => send("DELETE", "/api/plans/active"))}>End plan</button><button className="link" onClick={() => setOpen("")}>Keep going</button></div></div>}
    <Problem>{error}</Problem>
  </div>;
}
