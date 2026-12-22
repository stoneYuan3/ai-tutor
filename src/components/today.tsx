"use client";
import { useEffect, useRef } from "react";
import { Problem, Waiting } from "./bits";
import { send, useAction } from "./client";

/** Writes the day's tasks the first time the day is opened. */
export function PrepareDay({ id }: { id: string }) {
  const { busy, error, run, router } = useAction();
  const asked = useRef(false);
  const timer = useRef<ReturnType<typeof setInterval>>(undefined);
  const prepare = () => run(async () => {
    try { await send("POST", `/api/days/${id}`, { action: "prepare" }); }
    catch (e: any) {
      if (e.status !== 409) throw e;
      clearInterval(timer.current);
      timer.current = setInterval(() => router.refresh(), 4000); // another tab is on it
    }
  });
  useEffect(() => {
    if (!asked.current) { asked.current = true; prepare(); }
    return () => clearInterval(timer.current);
  }, []);
  if (error) return <div className="stack"><Problem>{error}</Problem><div><button className="btn primary" onClick={prepare} disabled={busy}>Try again</button></div></div>;
  return <Waiting>Choosing today's tasks and checking the links. This can take a minute.</Waiting>;
}

export function DayButton({ id, action, children, working }: { id: string; action: "start" | "phone"; children: string; working: string }) {
  const { busy, error, run } = useAction();
  return <div className="stack">
    <div><button className={action === "start" ? "btn" : "link"} disabled={busy} onClick={() => run(() => send("POST", `/api/days/${id}`, { action }))}>{busy ? working : children}</button></div>
    <Problem>{error}</Problem>
  </div>;
}
