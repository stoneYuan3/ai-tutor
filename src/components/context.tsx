"use client";
import { useEffect, useRef, useState } from "react";
import type { DocumentInfo } from "@/lib/documents";
import { Icon, Problem, Waiting } from "./bits";
import { send, useAction } from "./client";
import { ACCEPT, readFile } from "./read-file";

type Open = { id?: string; name: string; content: string };

/** What the tutor always knows about you: files and notes you can add, open, edit and remove. */
export function ContextBox({ items, limit, title }: { items: DocumentInfo[]; limit: number; title: string }) {
  const input = useRef<HTMLInputElement>(null);
  const [open, setOpen] = useState<Open>();
  const [over, setOver] = useState(false);
  const { busy, error, run, router } = useAction();
  const add = (files: File[]) => run(async () => {
    // One unreadable file shouldn't stop the others.
    const problems: string[] = [];
    for (const file of files) try { await send("POST", "/api/documents", { ...(await readFile(file)), everywhere: true }); } catch (e) { problems.push((e as Error).message); }
    router.refresh();
    if (problems.length) throw new Error(problems.join(" "));
  });
  const used = items.reduce((n, d) => n + d.length, 0), share = Math.ceil((used / limit) * 100);
  return <section className={`context-box${over ? " over" : ""}`} aria-labelledby="context-title"
    onDragOver={(e) => { if (e.dataTransfer.types.includes("Files")) { e.preventDefault(); setOver(true); } }} onDragLeave={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node)) setOver(false); }}
    onDrop={(e) => { setOver(false); if (e.dataTransfer.files.length) { e.preventDefault(); add([...e.dataTransfer.files]); } }}>
    <input ref={input} type="file" hidden multiple accept={ACCEPT} aria-label="Add files" onChange={(e) => { add([...(e.target.files ?? [])]); e.target.value = ""; }} />
    <header><h2 id="context-title">{title}</h2>
      <div className="row"><button type="button" className="btn small" disabled={busy} onClick={() => input.current?.click()}><Icon name="attach" size={18} />Add files</button><button type="button" className="btn small" disabled={busy} onClick={() => setOpen({ name: "", content: "" })}><Icon name="plus" size={18} />Add text</button></div></header>
    <p className="soft small">Your tutor uses these in every chat and plan. Only the text is kept, and it's sent to your AI provider.</p>
    {items.length > 0 ? <ul className="tiles">{items.map((d) => <li key={d.id}><button type="button" className="tile" onClick={() => run(async () => setOpen({ ...(await send<Open>("GET", `/api/documents/${d.id}`)), id: d.id }), false)}>
        <span className="tile-name">{d.name}</span><span className="tile-start" aria-hidden>{d.start}</span><span className="soft small">{d.notes ? "Added from your chats" : `${d.length.toLocaleString("en")} characters`}</span></button></li>)}</ul>
      : !busy && <button type="button" className="drop" onClick={() => input.current?.click()}><span className="task-title">Drop files here, or choose them</span><span className="soft small">A résumé, course notes or a project brief. Markdown, text, code or PDF.</span></button>}
    {busy && !open && <Waiting>Reading</Waiting>}
    <Problem>{error}</Problem>
    {items.length > 0 && <div className="space"><div className="meter" aria-hidden><i style={{ width: `${Math.min(100, share)}%` }} /></div>
      <p className="soft small">{share > 100 ? "Over the limit. The oldest items are cut or left out, so remove what you don't need." : `${share}% of the space used`}{share > 30 && share <= 100 ? ". More text makes replies slower and costlier." : ""}</p></div>}
    {open && <Editor item={open} close={() => setOpen(undefined)} />}
  </section>;
}

function Editor({ item, close }: { item: Open; close: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [form, set] = useState({ name: item.name, content: item.content });
  const [sure, setSure] = useState<"" | "delete" | "discard">("");
  const { busy, error, run } = useAction();
  const changed = form.name !== item.name || form.content !== item.content;
  useEffect(() => { dialog.current?.showModal(); }, []);
  const leave = () => (changed ? setSure("discard") : close());
  const save = async () => { if (await run(() => (item.id ? send("PATCH", `/api/documents/${item.id}`, form) : send("POST", "/api/documents", { ...form, everywhere: true })))) close(); };
  return <dialog ref={dialog} className="editor" aria-label={item.id ? `Edit ${item.name}` : "Add text"} onCancel={(e) => { e.preventDefault(); leave(); }}>
    <form className="stack" onSubmit={(e) => { e.preventDefault(); save(); }}>
      <div className="field"><label htmlFor="item-name">Title</label><input id="item-name" maxLength={120} value={form.name} onChange={(e) => set({ ...form, name: e.target.value })} placeholder="Named after the first line if you leave this empty" /></div>
      <div className="field editor-text"><label htmlFor="item-text">Text</label><textarea id="item-text" autoFocus required value={form.content} onChange={(e) => set({ ...form, content: e.target.value })} placeholder="Your experience, the tools you use, where you want to get to…" /></div>
      <Problem>{error}</Problem>
      {sure ? <div className="row"><span>{sure === "delete" ? "Delete this item?" : "Leave without saving your changes?"}</span>
          <button type="button" className="btn" disabled={busy} onClick={async () => { if (sure === "discard" || (await run(() => send("DELETE", `/api/documents/${item.id}`)))) close(); }}>{sure === "delete" ? "Delete" : "Leave"}</button><button type="button" className="link" onClick={() => setSure("")}>Keep it</button></div>
        : <div className="row"><button className="btn primary" disabled={busy || !changed}>Save</button><button type="button" className="btn" onClick={leave}>{changed ? "Cancel" : "Close"}</button>{item.id && <button type="button" className="link" style={{ marginLeft: "auto" }} onClick={() => setSure("delete")}>Delete</button>}</div>}
    </form></dialog>;
}

/** Something attached to a chat, which is only used there and in plans made there. */
export function ContextRow({ item }: { item: DocumentInfo }) {
  const { busy, error, run } = useAction();
  const used = [item.chat && `the chat "${item.chat}"`, ...item.plans].filter(Boolean).join(", ");
  return <li className="context-row stack">
    <div className="stack tight"><p className="task-title">{item.name}</p><p className="soft small">{used ? `Used in ${used}` : "Not used yet"}. {item.length.toLocaleString("en")} characters.</p></div>
    <div className="row"><button className="link" disabled={busy} onClick={() => run(() => send("PATCH", `/api/documents/${item.id}`, { everywhere: true }))}>Use in every chat</button>
      <button className="link" disabled={busy} onClick={() => run(() => send("DELETE", `/api/documents/${item.id}`))}>Delete</button></div>
    <Problem>{error}</Problem>
  </li>;
}
