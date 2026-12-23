"use client";
import Link from "next/link";
import { useRef, useState } from "react";
import { Problem, Waiting } from "./bits";
import { send, useAction } from "./client";
import { ACCEPT, readFile } from "./read-file";

export const zone = () => Intl.DateTimeFormat().resolvedOptions().timeZone;

/** Turns a plan on or off. */
export function PlanSwitch({ id, title, active, note }: { id: string; title: string; active: boolean; note?: string }) {
  const [on, setOn] = useState(active);
  const [seen, setSeen] = useState(active);
  if (seen !== active) { setSeen(active); setOn(active); }
  const { busy, error, run } = useAction();
  const flip = async () => { setOn(!on); if (!(await run(() => send("PATCH", `/api/plans/${id}`, { active: !on, timezone: zone() })))) setOn(on); };
  return <div className="switch-row">
    <button type="button" role="switch" aria-checked={on} aria-label={`${title} is ${on ? "on" : "off"}`} className="switch" disabled={busy} onClick={flip}><i /></button>
    <span className="small" aria-hidden>{on ? "On" : "Off"}</span>
    {!on && note && <span className="soft small">{note}</span>}
    <Problem>{error}</Problem>
  </div>;
}

export function ImportPlan() {
  const input = useRef<HTMLInputElement>(null);
  const { busy, error, run, router } = useAction();
  const load = (file?: File) => file && run(async () => {
    const result = await send("POST", "/api/plans/import", await readFile(file));
    // Plans from elsewhere go through the tutor, who shows an overview to approve.
    router.push(result.plan ? `/plans/${result.plan}` : `/?document=${result.document.id}&name=${encodeURIComponent(result.document.name)}`);
  });
  return <div className="stack">
    <input ref={input} type="file" hidden accept={ACCEPT} aria-label="Plan file" onChange={(e) => { load(e.target.files?.[0]); e.target.value = ""; }} />
    {busy ? <Waiting>Reading the plan</Waiting> : <div><button className="btn" onClick={() => input.current?.click()}>Import a plan</button></div>}
    <Problem>{error}</Problem>
  </div>;
}

export function PlanTools({ id, started }: { id: string; started: boolean }) {
  const [sure, setSure] = useState(false);
  const { busy, error, run, router } = useAction();
  return <section className="stack">
    <h2>Export</h2>
    <p className="soft">A Markdown file that people and other AI tools can read and continue. You can also import it back here.</p>
    <div className="row"><a className="btn" href={`/api/plans/${id}/export?progress=1`} download>Export with my progress</a>{started && <a className="btn" href={`/api/plans/${id}/export`} download>Export without progress</a>}</div>
    <h2 style={{ marginTop: "1.5rem" }}>Delete</h2>
    {!sure ? <div><button className="link" onClick={() => setSure(true)}>Delete this plan</button></div>
      : <div className="stack"><p>Delete this plan, its tasks and your answers for good? Your skills are kept.</p>
        <div className="row"><button className="btn" disabled={busy} onClick={() => run(async () => { await send("DELETE", `/api/plans/${id}`); router.replace("/plans"); })}>Delete plan</button><button className="link" onClick={() => setSure(false)}>Cancel</button></div></div>}
    <Problem>{error}</Problem>
  </section>;
}

export const ChangeInChat = ({ title }: { title: string }) => <Link className="btn" href={`/?draft=${encodeURIComponent(`I'd like to change my plan "${title}": `)}`}>Change it in chat</Link>;
