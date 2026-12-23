"use client";
import Link from "next/link";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import type { ChatMessage, Outcome } from "@/lib/chat";
import { FOCUS } from "@/lib/labels";
import { describeDays, parseReply, type Proposal } from "@/lib/proposal";
import { formatMinutes } from "@/lib/schedule";
import { Icon, Inline, Looked, Problem, Sources, Waiting } from "./bits";
import { send, stream, useAction } from "./client";
import { ModelPicker, type ActiveModel } from "./model-picker";
import { PlanSwitch, zone } from "./plans";
import { Prose } from "./prose";
import { ACCEPT, LONG_PASTE, readFile } from "./read-file";

type PlanInfo = { id: string; title: string; active: boolean; undo?: string; undone?: string[] };
type Attachment = { id: string; name: string; cut?: boolean };
type Props = {
  id?: string; messages: ChatMessage[]; model?: ActiveModel; plans: PlanInfo[]; recent: { id: string; title: string }[]; questions: { id: string; title: string }[];
  draft?: string; document?: Attachment; children?: React.ReactNode;
};

export function Chat({ id, messages, model, plans, recent, questions, draft: initial, document: given, children }: Props) {
  const [draft, setDraft] = useState(initial ?? (given ? "Turn this into a plan here. Keep its structure, and show me the overview first." : ""));
  const [files, setFiles] = useState<Attachment[]>(given ? [given] : []);
  const attach = useAction();
  const picker = useRef<HTMLInputElement>(null);
  // The exchange in progress, until the saved version arrives from the server.
  const [live, setLive] = useState<{ question: string; reply: string; replace: boolean; files: Attachment[] }>();
  const [editing, setEditing] = useState(false);
  const { busy, error, run, router } = useAction();
  const input = useRef<HTMLTextAreaElement>(null);
  const follow = useRef(true);
  const abort = useRef<AbortController>(undefined);
  const last = messages.at(-1);
  const empty = !messages.length && !live;
  const newest = messages.findLast((m) => m.role === "assistant" && parseReply(m.content).proposal);
  const lastSaved = messages.findLastIndex((m) => m.result?.kind === "plan");
  const settled = !!last && (!!last.result || last.outcomes.length > 0); // it changed their plans, so it can't be replaced

  useEffect(() => { setLive(undefined); }, [last?.id]);
  useEffect(() => { if (matchMedia("(pointer: fine)").matches) input.current?.focus(); input.current?.setSelectionRange(1e6, 1e6); }, []);
  // Stay at the newest words, unless they scrolled up to read.
  useEffect(() => {
    const watch = () => { follow.current = document.documentElement.scrollHeight - innerHeight - scrollY < 120; };
    addEventListener("scroll", watch, { passive: true });
    return () => removeEventListener("scroll", watch);
  }, []);
  useLayoutEffect(() => { if (follow.current && !empty) scrollTo(0, document.documentElement.scrollHeight); }, [last?.id, live, error]);

  const addFiles = (list: Iterable<File>) => attach.run(async () => {
    for (const file of list) {
      const read = await readFile(file);
      const saved = await send<Attachment>("POST", "/api/documents", read);
      setFiles((now) => [...now, { ...saved, name: read.name }]);
    }
  }, false);
  const removeFile = (file: Attachment) => { setFiles((now) => now.filter((f) => f.id !== file.id)); send("DELETE", `/api/documents/${file.id}`).catch(() => {}); };

  const ask = async (question = draft.trim() || (files.length ? "Here's some context to work with." : ""), replace = editing) => {
    if (!question || busy || attach.busy) return;
    const sending = files;
    follow.current = true;
    setDraft(""); setFiles([]); setEditing(false); setLive({ question, reply: "", replace, files: sending });
    const stopper = (abort.current = new AbortController());
    let saved = id, text = "";
    const ok = await run(async () => {
      try {
        await stream("/api/chats", { chatId: id, message: question, replace, documents: sending.map((f) => f.id), timezone: zone() }, (reply) => { text = reply; setLive({ question, reply, replace, files: sending }); }, (response) => { saved = response.headers.get("X-Chat-Id") ?? id; }, stopper.signal);
      } catch (e) {
        if (!stopper.signal.aborted) throw e;
        if (!text) { setDraft(question); setFiles(sending); return; } // stopped before the first word: nothing to keep
        for (let i = 0; i < 20 && (await send("GET", `/api/chats/${saved}`)).last === (last?.id ?? null); i++) await new Promise((r) => setTimeout(r, 200));
      }
      if (!id && saved) router.replace(`/c/${saved}`);
    });
    if (!ok) { setDraft(question); setFiles(sending); setEditing(replace); }
    if (!ok || !text) setLive(undefined);
  };
  const suggest = (text: string) => { setDraft(text); input.current?.focus(); };

  const composer = <form className="composer" onSubmit={(e) => { e.preventDefault(); ask(); }}
    onDragOver={(e) => { if (e.dataTransfer.types.includes("Files")) e.preventDefault(); }} onDrop={(e) => { if (e.dataTransfer.files.length) { e.preventDefault(); addFiles([...e.dataTransfer.files]); } }}>
    {editing && <div className="editing small"><span>Editing your last message</span><button type="button" className="link" onClick={() => { setEditing(false); setDraft(""); }}>Cancel</button></div>}
    {(files.length > 0 || attach.busy) && <ul className="files">{files.map((f) => <li key={f.id}><span>{f.name}</span>{f.cut && <span className="soft small">Long: only the start is read</span>}<button type="button" aria-label={`Remove ${f.name}`} onClick={() => removeFile(f)}><Icon name="close" size={14} /></button></li>)}{attach.busy && <li><span className="soft">Reading</span></li>}</ul>}
    <label className="sr" htmlFor="message">Message</label>
    <textarea id="message" ref={input} rows={1} value={draft} placeholder={empty ? "Ask anything, or say what you want to learn" : "Reply"} onChange={(e) => setDraft(e.target.value)}
      onPaste={(e) => {
        const text = e.clipboardData.getData("text/plain");
        if (e.clipboardData.files.length && !text) { e.preventDefault(); addFiles([...e.clipboardData.files]); }
        else if (text.length > LONG_PASTE) { e.preventDefault(); addFiles([new File([text], "Pasted text", { type: "text/plain" })]); }
      }}
      onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing && matchMedia("(pointer: fine)").matches) { e.preventDefault(); ask(); } }} />
    <input ref={picker} type="file" hidden multiple accept={ACCEPT} aria-label="Attach files" onChange={(e) => { addFiles([...(e.target.files ?? [])]); e.target.value = ""; }} />
    <div className="composer-row"><div className="composer-tools"><button type="button" className="icon-btn" title="Attach Markdown, text or PDF" aria-label="Attach files" onClick={() => picker.current?.click()}><Icon name="attach" /></button><ModelPicker active={model} /></div>{busy && live ? <button key="stop" type="button" className="btn send" aria-label="Stop" onClick={() => abort.current?.abort()}><Icon name="stop" /></button>
      : <button key="send" className="btn primary send" disabled={busy || attach.busy || (!draft.trim() && !files.length) || !model} aria-label="Send"><Icon name="send" /></button>}</div>
  </form>;

  const starters = model && !draft && !files.length && <div className="starters">{[["Explain something", "Explain "], ["Review my code", "Review this code:\n\n"],
    ...(plans.length ? [["Plan something new", "I'd like a new plan for "], ["Quiz me", "Quiz me on what I've learned so far, one question at a time."]]
      : [["Plan something to learn", "I have an hour a day for two weeks and I'd like to learn "], ["Pick a topic for me", "Pick something for me to learn. I have an hour a day for two weeks."]])].map(([label, text]) => <button key={label} className="btn" onClick={() => suggest(text)}>{label}</button>)}</div>;
  const connect = !model && <p className="soft">First, <Link href="/settings">connect an AI model</Link>. You can use a ChatGPT plan, an API key from any provider, or a free model on your own computer.</p>;
  const history = recent.length > 0 && <section className="recent-inline stack tight"><h2>Recent chats</h2><ul className="list">{recent.map((c) => <li key={c.id}><Link href={`/c/${c.id}`}>{c.title}</Link></li>)}</ul></section>;
  const asked = questions.length > 0 && <section className="recent-inline stack tight"><h2>Task questions</h2><ul className="list">{questions.map((t) => <li key={t.id}><Link href={`/task/${t.id}?ask`}><Inline>{t.title}</Inline></Link></li>)}</ul></section>;
  const problems = <><Problem>{error}</Problem><Problem>{attach.error}</Problem></>;

  if (empty) return <div className="chat empty"><h1>What are we working on?</h1>{children}{problems}{composer}{starters}{connect}{history}{asked}</div>;

  return <div className="chat">
    <div className="chat-top"><DeleteChat id={id} /></div>
    <div className="thread" aria-live="polite">
      {(live?.replace ? messages.slice(0, -2) : messages).map((m, i) => <Bubble key={m.id} role={m.role} content={m.content} files={m.attachments}
        after={m.role === "assistant" && <Outcomes message={m} writing={!!live} plans={plans} />}
        actions={m.role === "assistant" ? <>
          <Copy text={parseReply(m.content).text} />
          {m === last && !live && !settled && <button className="icon-btn" title="Try again" aria-label="Try again" disabled={busy} onClick={() => ask(messages.at(-2)!.content, true)}><Icon name="retry" size={18} /></button>}</>
          : m === messages.at(-2) && !live && !settled && <button className="icon-btn" title="Edit" aria-label="Edit" disabled={busy} onClick={() => { setEditing(true); suggest(m.content); }}><Icon name="edit" size={18} /></button>}>
        {(proposal) => <Overview chatId={id!} message={m} proposal={proposal} newest={m === newest} saved={i < lastSaved} last={m === last && !live} writing={!!live} plans={plans} retry={() => ask("The overview didn't come through. Please send it again.", false)} />}
      </Bubble>)}
      {live && <><Bubble role="user" content={live.question} files={live.files} />
        {live.reply ? <Bubble role="assistant" live content={live.reply} after={/```action/.test(live.reply) && <Waiting>Updating your plans</Waiting>}>{() => /```action/.test(live.reply) ? null : <Waiting>{`Writing the overview${count(live.reply)}`}</Waiting>}</Bubble> : <Waiting>Thinking</Waiting>}</>}
    </div>
    <div className="dock">{problems}{composer}</div>
  </div>;
}

const count = (reply: string) => { const n = reply.match(/"objective"/g)?.length; return n ? `, day ${n}` : ""; };

function Bubble({ role, content, files, actions, after, live, children }: { role: string; content: string; files?: Attachment[]; actions?: React.ReactNode; after?: React.ReactNode; live?: boolean; children?: (proposal: Proposal) => React.ReactNode }) {
  if (role === "user") return <div className="turn mine">{!!files?.length && <ul className="files">{files.map((f) => <li key={f.id}><span>{f.name}</span></li>)}</ul>}<p className="you">{content}</p>{actions && <div className="turn-actions">{actions}</div>}</div>;
  const { text, proposal, looked, looking, sources } = parseReply(content);
  return <div className="turn"><div className="stack">{!live && !looking && <Looked at={looked} />}{text && <Prose>{text}</Prose>}{live && looking && <Looked at={looked} busy />}<Sources pages={sources} />{proposal && children?.(proposal)}{after}</div>{actions && <div className="turn-actions">{actions}</div>}</div>;
}

function Copy({ text }: { text: string }) {
  const [done, setDone] = useState(false);
  return <button className="icon-btn" title="Copy" aria-label={done ? "Copied" : "Copy"} onClick={() => navigator.clipboard?.writeText(text).then(() => { setDone(true); setTimeout(() => setDone(false), 1500); }, () => {})}><Icon name={done ? "check" : "copy"} size={18} /></button>;
}

const DONE: Record<Outcome["do"], string> = { save: "Saved to your plans", on: "Switched on", off: "Switched off", edit: "Updated", undo: "Latest change undone", delete: "Deleted" };

/** What the tutor did to their plans in this message, as the app recorded it. */
function Outcomes({ message, writing, plans }: { message: ChatMessage; writing: boolean; plans: PlanInfo[] }) {
  const { actions } = parseReply(message.content);
  if (!actions) return null;
  if (!message.outcomes.length) return <p className="soft small">{actions === "unreadable" ? "This didn't come through properly, so your plans weren't changed. Ask again." : "The reply was cut short, so your plans weren't changed."}</p>;
  // An overview saved in the same message already says so on its card.
  const shown = message.outcomes.filter((o) => o.error || o.do !== "save" || o.plan !== message.result?.plan);
  return shown.length ? <ul className="outcomes">{shown.map((o, i) => <OutcomeRow key={i} outcome={o} writing={writing} plan={plans.find((p) => p.id === o.plan)} />)}</ul> : null;
}

/** Undoes the change this message made, while it's still the plan's latest one. */
function Undo({ plan, version, writing }: { plan?: PlanInfo; version?: string; writing: boolean }) {
  const { busy, error, run } = useAction();
  if (!plan || !version) return null;
  if (plan.undone?.includes(version)) return <p className="soft small">This change was undone.</p>;
  if (plan.undo !== version) return null;
  return <><div><button className="link" disabled={busy || writing} onClick={() => run(() => send("POST", `/api/plans/${plan.id}/undo`, { version }))}>Undo this change</button></div><Problem>{error}</Problem></>;
}

function OutcomeRow({ outcome: o, plan, writing }: { outcome: Outcome; writing: boolean; plan?: PlanInfo }) {
  const { busy, error, run } = useAction();
  const title = plan?.title ?? o.title ?? "Your plan";
  if (o.error) return <li><span className="task-title">{o.title ?? "Not done"}</span><span className="error">{o.error}</span></li>;
  if (o.do === "delete" && plan) return <li><span className="task-title">Delete {title}?</span><span className="soft small">Its tasks and your answers go too. This can&apos;t be undone.</span>
    <div className="row"><button className="btn" disabled={busy} onClick={() => run(() => send("DELETE", `/api/plans/${plan.id}`))}>Delete plan</button><Link className="btn" href={`/plans/${plan.id}`}>See the plan</Link></div><Problem>{error}</Problem></li>;
  return <li><span className="task-title">{title}</span><span className="soft small">{o.changed ? "Changes saved" : DONE[o.do]}{!plan && o.do !== "delete" ? ". This plan has since been deleted." : ""}</span>
    {plan && <div className="row"><PlanSwitch id={plan.id} title={plan.title} active={plan.active} /><Link className="btn" href={`/plans/${plan.id}`}>See the plan</Link></div>}<Undo plan={plan} version={o.version} writing={writing} /></li>;
}

/** The plan or change the tutor proposes, laid out for approval. It can be approved until a newer one takes its place, but not while a reply is being written, since that may be the newer one. */
function Overview({ chatId, message, proposal, newest, saved, last, writing, plans, retry }: { chatId: string; message: ChatMessage; proposal: Proposal; newest: boolean; saved: boolean; last: boolean; writing: boolean; plans: PlanInfo[]; retry: () => void }) {
  const { busy, error, run } = useAction();
  const { result } = message;
  const save = () => run(() => send("POST", `/api/chats/${chatId}`, { message: message.id }));
  if (proposal.kind === "unreadable") return last ? <div className="stack"><p className="error">The overview didn't come through properly.</p><div><button className="btn" onClick={retry}>Ask for it again</button></div></div> : null;
  const isPlan = proposal.kind === "plan";
  const target = plans.find((p) => (result ? p.id === result.plan : !isPlan && p.id.startsWith(proposal.plan.toLowerCase())));
  const facts = [proposal.focus && FOCUS[proposal.focus], proposal.minutes && `${formatMinutes(proposal.minutes)} a day`, proposal.weekdays && describeDays(proposal.weekdays)].filter(Boolean).join(", ");
  const days = <ol className="milestones">{proposal.milestones.map((m, i) => <li key={i}><span className="task-title">{m.title}</span>{m.objective && <span className="soft small">{m.objective}</span>}</li>)}</ol>;
  return <div className={`overview${result ? " done" : ""}`}>
    <div className="stack tight"><h2>{isPlan ? proposal.title : `${proposal.title ?? target?.title ?? "Your plan"}: remaining days`}</h2>
      {proposal.summary && <p>{proposal.summary}</p>}{isPlan && proposal.why && <p className="soft">{proposal.why}</p>}
      <p className="soft small">{[`${proposal.milestones.length} study ${proposal.milestones.length === 1 ? "day" : "days"}`, facts].filter(Boolean).join(". ")}</p></div>
    {newest && !result ? days : <details><summary>See the days</summary>{days}</details>}
    {isPlan && proposal.learned && !result && <p className="soft small">Also adds to what your tutor knows about you: {proposal.learned}</p>}
    {result && <div className="stack"><p>{isPlan ? "Saved to your plans." : "Your plan is updated."}{isPlan && target && !target.active ? " It's off until you switch it on." : ""}</p>
      {target ? <div className="row"><PlanSwitch id={target.id} title={target.title} active={target.active} /><Link className="btn" href={`/plans/${target.id}`}>See the plan</Link>{target.active && <Link className="btn" href="/today">Go to today's tasks</Link>}</div>
        : <p className="soft small">This plan has since been deleted.</p>}<Undo plan={target} version={result.version} writing={writing} /></div>}
    {!newest && !result && isPlan && <><Problem>{error}</Problem><div><button className="link" disabled={busy || writing} onClick={save}>{saved ? "Save as a separate plan" : "Save this version instead"}</button></div></>}
    {newest && !result && <><Problem>{error}</Problem>
      <div className="row"><button className="btn primary" disabled={busy || writing} onClick={save}>{isPlan ? "Approve plan" : "Approve changes"}</button><span className="soft small">{isPlan ? "Or say \"add it\", or what you'd change." : "Or say \"do it\", or what you'd change."}</span></div></>}
  </div>;
}

function DeleteChat({ id }: { id?: string }) {
  const [sure, setSure] = useState(false);
  const { busy, run, router } = useAction();
  if (!id) return null;
  return sure ? <span className="row small"><span>Delete this chat? Plans made in it are kept.</span><button className="link" disabled={busy} onClick={() => run(async () => { await send("DELETE", `/api/chats/${id}`); router.replace("/"); })}>Delete</button><button className="link" onClick={() => setSure(false)}>Cancel</button></span>
    : <button className="icon-btn" title="Delete chat" aria-label="Delete chat" onClick={() => setSure(true)}><Icon name="trash" size={18} /></button>;
}
