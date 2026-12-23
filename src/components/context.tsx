"use client";
import { useRef, useState } from "react";
import type { DocumentInfo } from "@/lib/documents";
import { Problem, Waiting } from "./bits";
import { send, useAction } from "./client";
import { ACCEPT, readFile } from "./read-file";

export function AddContext() {
  const input = useRef<HTMLInputElement>(null);
  const [text, setText] = useState("");
  const [open, setOpen] = useState(false);
  const { busy, error, run } = useAction();
  const add = (files: File[]) => run(async () => { for (const file of files) await send("POST", "/api/documents", { ...(await readFile(file)), everywhere: true }); });
  if (busy) return <Waiting>Reading</Waiting>;
  return <div className="stack">
    <input ref={input} type="file" hidden multiple accept={ACCEPT} aria-label="Add files" onChange={(e) => { add([...(e.target.files ?? [])]); e.target.value = ""; }} />
    {!open ? <div className="row"><button className="btn primary" onClick={() => input.current?.click()}>Add files</button><button className="btn" onClick={() => setOpen(true)}>Paste text</button></div>
      : <form className="stack" onSubmit={async (e) => { e.preventDefault(); if (await run(() => send("POST", "/api/documents", { name: text.trim().split("\n")[0].replace(/^#+\s*/, "").slice(0, 60), content: text, everywhere: true }))) { setText(""); setOpen(false); } }}>
        <div className="field"><label htmlFor="paste">Text to remember</label><textarea id="paste" autoFocus required value={text} onChange={(e) => setText(e.target.value)} /></div>
        <div className="row"><button className="btn primary">Save text</button><button type="button" className="link" onClick={() => setOpen(false)}>Cancel</button></div></form>}
    <Problem>{error}</Problem>
  </div>;
}

export function ContextRow({ item, limit }: { item: DocumentInfo; limit: number }) {
  const { busy, error, run } = useAction();
  const [text, setText] = useState<string>();
  const [always, setAlways] = useState(item.everywhere);
  const used = item.everywhere ? "Used in every chat and plan" : [item.chat && `Used in the chat "${item.chat}"`, item.plans.length && `${item.chat ? "and" : "Used in"} ${item.plans.join(", ")}`].filter(Boolean).join(" ") || "Not used yet";
  return <li className="context-row stack">
    <div className="stack tight"><p className="task-title">{item.name}</p><p className="soft small">{used}. {item.length.toLocaleString("en")} characters{item.length >= limit ? ", cut because it was longer" : ""}.</p></div>
    <div className="row"><label className="check"><input type="checkbox" checked={always} disabled={busy} onChange={async (e) => { const next = e.target.checked; setAlways(next); if (!(await run(() => send("PATCH", `/api/documents/${item.id}`, { everywhere: next })))) setAlways(!next); }} />Use in every chat</label>
      <button className="link" onClick={() => (text === undefined ? run(async () => setText((await send("GET", `/api/documents/${item.id}`)).content), false) : setText(undefined))}>{text === undefined ? "Show text" : "Hide text"}</button>
      <button className="link" disabled={busy} onClick={() => run(() => send("DELETE", `/api/documents/${item.id}`))}>Delete</button></div>
    {text !== undefined && <pre className="context-text">{text}</pre>}
    <Problem>{error}</Problem>
  </li>;
}
