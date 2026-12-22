"use client";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { Icon, Problem } from "./bits";
import { send, useAction } from "./client";

export type ActiveModel = { provider: string; model: string };
type Group = { provider: string; label: string; models: string[]; complete: boolean };

/** Switches between all the models your connected providers offer. */
export function ModelPicker({ active }: { active?: ActiveModel }) {
  const [open, setOpen] = useState(false);
  const [groups, setGroups] = useState<Group[]>();
  const [filter, setFilter] = useState("");
  const [chosen, setChosen] = useState(active);
  const { error, run } = useAction();
  const root = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  useEffect(() => setChosen(active), [active?.provider, active?.model]);
  useEffect(() => {
    if (!open) return;
    const outside = (e: PointerEvent) => { if (!root.current?.contains(e.target as Node)) setOpen(false); };
    document.addEventListener("pointerdown", outside);
    return () => document.removeEventListener("pointerdown", outside);
  }, [open]);

  if (!chosen) return <Link className="model-button" href="/settings">Connect a model</Link>;
  const show = () => { setOpen(!open); setFilter(""); if (!groups) run(async () => setGroups((await send("GET", "/api/models")).groups), false); };
  const pick = (next: ActiveModel) => { const before = chosen; setChosen(next); setOpen(false); button.current?.focus(); run(() => send("PATCH", "/api/models", next)).then((ok) => { if (!ok) { setChosen(before); setOpen(true); } }); };
  const short = (name: string) => name.split("/").pop()!;
  const total = groups?.reduce((n, g) => n + g.models.length, 0) ?? 0;
  const keys = (e: React.KeyboardEvent) => {
    if (e.key === "Escape") { setOpen(false); button.current?.focus(); }
    if (e.key === "Enter" && e.target instanceof HTMLInputElement) { e.preventDefault(); root.current?.querySelector<HTMLButtonElement>(".option")?.click(); }
    if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
    e.preventDefault();
    const all = [...root.current!.querySelectorAll<HTMLElement>(".model-menu input, .option")];
    all[(all.indexOf(document.activeElement as HTMLElement) + (e.key === "ArrowDown" ? 1 : -1) + all.length) % all.length]?.focus();
  };
  return <div className="model" ref={root} onKeyDown={keys}>
    <button type="button" ref={button} className="model-button" aria-expanded={open} aria-label={`Model: ${chosen.model}. Change`} onClick={show}><span>{short(chosen.model)}</span><Icon name="down" size={16} /></button>
    {open && <div className="model-menu">
      {total > 8 && <input autoFocus aria-label="Find a model" placeholder="Find a model" value={filter} onChange={(e) => setFilter(e.target.value)} />}
      <div className="model-list">
        {!groups && !error && <p className="soft small">Loading models</p>}
        <Problem>{error}</Problem>
        {groups?.map((g) => {
          const matches = g.models.filter((m) => m.toLowerCase().includes(filter.trim().toLowerCase()));
          return matches.length > 0 && <div key={g.provider} role="group" aria-label={g.label}><p className="soft small">{g.label}{g.complete ? "" : ", full list unavailable"}</p>
            {matches.slice(0, 100).map((m) => { const on = g.provider === chosen.provider && m === chosen.model;
              return <button type="button" key={m} className="option" aria-pressed={on} onClick={() => pick({ provider: g.provider, model: m })}><span>{m}</span>{on && <Icon name="check" size={16} />}</button>; })}
            {matches.length > 100 && <p className="soft small">{matches.length - 100} more. Type to narrow the list.</p>}</div>;
        })}
        {groups && !groups.some((g) => g.models.some((m) => m.toLowerCase().includes(filter.trim().toLowerCase()))) && <p className="soft small">No model matches.</p>}
      </div>
      <Link className="small" href="/settings">Connect another provider</Link>
    </div>}
  </div>;
}
