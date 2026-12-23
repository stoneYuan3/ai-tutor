"use client";
import { useEffect, useRef } from "react";
import { Problem, Waiting } from "./bits";
import { send, useAction } from "./client";

/** Writes the day's tasks: right away on the Today page, or when asked on the home page. */
export function PrepareDays({ ids, auto }: { ids: string[]; auto?: boolean }) {
  const { busy, error, run, router } = useAction();
  const asked = useRef(false);
  const timer = useRef<ReturnType<typeof setInterval>>(undefined);
  const prepare = () => run(async () => {
    const results = await Promise.allSettled(ids.map((id) => send("POST", `/api/days/${id}`, { action: "prepare" })));
    const failed = results.filter((r): r is PromiseRejectedResult => r.status === "rejected").map((r) => r.reason);
    if (failed.some((e) => e.status === 409)) { // another tab is on it
      clearInterval(timer.current);
      timer.current = setInterval(() => router.refresh(), 4000);
    }
    const problem = failed.find((e) => e.status !== 409);
    if (problem) { router.refresh(); throw problem; }
  });
  useEffect(() => {
    if (auto && !asked.current) { asked.current = true; prepare(); }
    return () => clearInterval(timer.current);
  }, []);
  if (error) return <div className="stack"><Problem>{error}</Problem><div><button className="btn primary" onClick={prepare} disabled={busy}>Try again</button></div></div>;
  if (!busy && !auto) return <div><button className="btn primary" onClick={prepare}>Get today's tasks</button></div>;
  return <Waiting>Choosing today's tasks and checking the links. This can take a minute.</Waiting>;
}

export function DayButton({ id, action, children, working }: { id: string; action: "start" | "phone"; children: string; working: string }) {
  const { busy, error, run } = useAction();
  return <div className="stack">
    <div><button className={action === "start" ? "btn" : "link"} disabled={busy} onClick={() => run(() => send("POST", `/api/days/${id}`, { action }))}>{busy ? working : children}</button></div>
    <Problem>{error}</Problem>
  </div>;
}
