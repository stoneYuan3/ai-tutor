"use client";
import Link from "next/link";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import type { ChatMessage } from "@/lib/chat";
import { describeSchedule, parseReply, type Proposal } from "@/lib/proposal";
import { Icon, Problem, Waiting } from "./bits";
import { send, stream, useAction } from "./client";
import { ModelPicker, type ActiveModel } from "./model-picker";
import { Prose } from "./prose";

type Props = {
  id?: string; messages: ChatMessage[]; model?: ActiveModel; plan?: string; recent: { id: string; title: string }[];
  today?: { title: string; tasks: { minutes: number; done: boolean }[] };
};

export function Chat({ id, messages, model, plan, today, recent }: Props) {
  const [draft, setDraft] = useState("");
  // The exchange in progress, until the saved version arrives from the server.
  const [live, setLive] = useState<{ question: string; reply: string; replace: boolean }>();
  const [editing, setEditing] = useState(false);
  const { busy, error, run, router } = useAction();
  const input = useRef<HTMLTextAreaElement>(null);
  const follow = useRef(true);
  const abort = useRef<AbortController>(undefined);
  const last = messages.at(-1);
  const empty = !messages.length && !live;

  useEffect(() => { setLive(undefined); }, [last?.id]);
  useEffect(() => { if (matchMedia("(pointer: fine)").matches) input.current?.focus(); }, []);
  // Stay at the newest words, unless they scrolled up to read.
  useEffect(() => {
    const watch = () => { follow.current = document.documentElement.scrollHeight - innerHeight - scrollY < 120; };
    addEventListener("scroll", watch, { passive: true });
    return () => removeEventListener("scroll", watch);
  }, []);
  useLayoutEffect(() => { if (follow.current && !empty) scrollTo(0, document.documentElement.scrollHeight); }, [last?.id, live, error]);

  const ask = async (question = draft.trim(), replace = editing) => {
    if (!question || busy) return;
    follow.current = true;
    setDraft(""); setEditing(false); setLive({ question, reply: "", replace });
    const stopper = (abort.current = new AbortController());
    let saved = id, text = "";
    const ok = await run(async () => {
      try {
        await stream("/api/chats", { chatId: id, message: question, replace }, (reply) => { text = reply; setLive({ question, reply, replace }); }, (response) => { saved = response.headers.get("X-Chat-Id") ?? id; }, stopper.signal);
      } catch (e) {
        if (!stopper.signal.aborted) throw e;
        if (!text) return void setDraft(question); // stopped before the first word: nothing to keep
        for (let i = 0; i < 20 && (await send("GET", `/api/chats/${saved}`)).last === (last?.id ?? null); i++) await new Promise((r) => setTimeout(r, 200));
      }
      if (!id && saved) router.replace(`/c/${saved}`);
    });
    if (!ok) { setDraft(question); setEditing(replace); }
    if (!ok || !text) setLive(undefined);
  };
  const suggest = (text: string) => { setDraft(text); input.current?.focus(); };

  const composer = <form className="composer" onSubmit={(e) => { e.preventDefault(); ask(); }}>
    {editing && <div className="editing small"><span>Editing your last message</span><button type="button" className="link" onClick={() => { setEditing(false); setDraft(""); }}>Cancel</button></div>}
    <label className="sr" htmlFor="message">Message</label>
    <textarea id="message" ref={input} rows={1} value={draft} placeholder={empty ? "Ask anything, or say what you want to learn" : "Reply"} onChange={(e) => setDraft(e.target.value)}
      onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing && matchMedia("(pointer: fine)").matches) { e.preventDefault(); ask(); } }} />
    <div className="composer-row"><ModelPicker active={model} />{busy && live ? <button key="stop" type="button" className="btn send" aria-label="Stop" onClick={() => abort.current?.abort()}><Icon name="stop" /></button>
      : <button key="send" className="btn primary send" disabled={busy || !draft.trim() || !model} aria-label="Send"><Icon name="send" /></button>}</div>
  </form>;

  if (empty) return <div className="chat empty">
    <h1>What are we working on?</h1>
    <Problem>{error}</Problem>
    {composer}
    {model ? <div className="starters">{([["Explain something", "Explain "], ["Review my code", "Review this code:\n\n"],
      ...(plan ? [["Change my plan", "I'd like to change my plan: "], ["Quiz me", "Quiz me on what I've learned so far, one question at a time."]]
        : [["Plan something to learn", "I have an hour a day for two weeks and I'd like to learn "], ["Pick a topic for me", "Pick something for me to learn. I have an hour a day for two weeks."]])]).map(([label, text]) => <button key={label} className="btn" onClick={() => suggest(text)}>{label}</button>)}</div>
      : <p className="soft">First, <Link href="/settings">connect an AI model</Link>. You can use a ChatGPT plan, an API key from any provider, or a free model on your own computer.</p>}
    {today && <Link className="today-strip" href="/today"><span className="row" style={{ justifyContent: "space-between" }}><span className="task-title">Today: {today.title}</span>
      <span className="soft small">{today.tasks.length ? `${today.tasks.filter((t) => t.done).length} of ${today.tasks.length} done` : "Ready to start"}</span></span>
      {today.tasks.length > 0 && <span className="hour" aria-hidden>{today.tasks.map((t, i) => <span key={i} className={t.done ? "done" : ""} style={{ flexGrow: t.minutes }} />)}</span>}</Link>}
    {recent.length > 0 && <section className="recent-inline stack tight"><h2>Recent chats</h2><ul className="list">{recent.map((c) => <li key={c.id}><Link href={`/c/${c.id}`}>{c.title}</Link></li>)}</ul></section>}
  </div>;

  return <div className="chat">
    <div className="chat-top"><DeleteChat id={id} /></div>
    <div className="thread" aria-live="polite">
      {(live?.replace ? messages.slice(0, -2) : messages).map((m) => <Bubble key={m.id} role={m.role} content={m.content}
        actions={m.role === "assistant" ? <>
          <Copy text={parseReply(m.content).text} />
          {m === last && !live && !m.result && <button className="icon-btn" title="Try again" aria-label="Try again" disabled={busy} onClick={() => ask(messages.at(-2)!.content, true)}><Icon name="retry" size={18} /></button>}</>
          : m === messages.at(-2) && !live && !last?.result && <button className="icon-btn" title="Edit" aria-label="Edit" disabled={busy} onClick={() => { setEditing(true); suggest(m.content); }}><Icon name="edit" size={18} /></button>}>
        {(proposal) => <Offer chatId={id!} proposal={proposal} result={m.result} current={m === last && !live} plan={plan} />}</Bubble>)}
      {live && <><Bubble role="user" content={live.question} />
        {live.reply ? <Bubble role="assistant" content={live.reply}>{() => <Waiting>Putting the plan together</Waiting>}</Bubble> : <Waiting>Thinking</Waiting>}</>}
    </div>
    <div className="dock"><Problem>{error}</Problem>{composer}</div>
  </div>;
}

function Bubble({ role, content, actions, children }: { role: string; content: string; actions?: React.ReactNode; children?: (proposal: Proposal) => React.ReactNode }) {
  if (role === "user") return <div className="turn mine"><p className="you">{content}</p>{actions && <div className="turn-actions">{actions}</div>}</div>;
  const { text, proposal } = parseReply(content);
  return <div className="turn"><div className="stack">{text && <Prose>{text}</Prose>}{proposal && children?.(proposal)}</div>{actions && <div className="turn-actions">{actions}</div>}</div>;
}

function Copy({ text }: { text: string }) {
  const [done, setDone] = useState(false);
  return <button className="icon-btn" title="Copy" aria-label={done ? "Copied" : "Copy"} onClick={() => navigator.clipboard?.writeText(text).then(() => { setDone(true); setTimeout(() => setDone(false), 1500); }, () => {})}><Icon name={done ? "check" : "copy"} size={18} /></button>;
}

function Offer({ chatId, proposal, result, current, plan }: { chatId: string; proposal: Proposal; result: ChatMessage["result"]; current: boolean; plan?: string }) {
  const { busy, error, run } = useAction();
  const act = () => run(() => send("POST", `/api/chats/${chatId}`, { timezone: Intl.DateTimeFormat().resolvedOptions().timeZone }));
  if (proposal.kind === "unreadable") return current ? <p className="error">The offer in this message got garbled. Ask for it again.</p> : null;
  if (result) return <div className="offer done"><p><strong>{result.title}</strong></p><p>{result.kind === "plan" ? "Your plan is ready." : "Your plan is updated."}</p>
    <div className="row"><Link className="btn primary" href="/today">Go to today's tasks</Link><Link className="btn" href="/plan">See the plan</Link></div></div>;
  const isPlan = proposal.kind === "plan";
  return <div className="offer">
    {isPlan ? <><p><strong>{describeSchedule(proposal)}</strong></p>{proposal.goal && <p>{proposal.goal}</p>}{proposal.learned && <p className="soft small">Also adds to your profile: {proposal.learned}</p>}</> : <p>{proposal.note}</p>}
    {current && <>
      {isPlan && plan && !busy && <p className="soft small">This replaces your current plan, {plan}. Finished work is kept.</p>}
      <Problem>{error}</Problem>
      {busy ? <Waiting>{isPlan ? "Working out what each day should achieve. This can take a minute." : "Rewriting the days you haven't started. This can take a minute."}</Waiting>
        : <div><button className="btn primary" onClick={act}>{isPlan ? "Create this plan" : "Change my plan"}</button></div>}
    </>}
  </div>;
}

function DeleteChat({ id }: { id?: string }) {
  const [sure, setSure] = useState(false);
  const { busy, run, router } = useAction();
  if (!id) return null;
  return sure ? <span className="row small"><span>Delete this chat? Plans made in it are kept.</span><button className="link" disabled={busy} onClick={() => run(async () => { await send("DELETE", `/api/chats/${id}`); router.replace("/"); })}>Delete</button><button className="link" onClick={() => setSure(false)}>Cancel</button></span>
    : <button className="icon-btn" title="Delete chat" aria-label="Delete chat" onClick={() => setSure(true)}><Icon name="trash" size={18} /></button>;
}
