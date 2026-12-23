"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import { PROVIDERS, type ProviderId } from "@/lib/providers";
import { Problem, Waiting } from "./bits";
import { send, useAction } from "./client";
import { toggleTheme } from "./nav";

export type SavedConnection = { provider: ProviderId; base_url: string; model: string; has_key: boolean };
const Saved = ({ when }: { when: boolean }) => <span className="soft" role="status">{when ? "Saved" : ""}</span>;

type ChatGPT = { email: string | null; signedIn: boolean; known: boolean; local: boolean; result?: string };

export function ModelSettings({ saved, active, hasPlan, chatgpt }: { saved: SavedConnection[]; active: string | null; hasPlan: boolean; chatgpt: ChatGPT }) {
  const [id, setId] = useState<ProviderId>(chatgpt.result ? "chatgpt" : (active as ProviderId) ?? "openrouter");
  return <section className="stack">
    <h2>AI model</h2>
    {saved.length > 1 && <p className="soft">Now using {saved.find((s) => s.provider === active)?.model}. Your saved models: {saved.map((s) => s.model).join(", ")}.</p>}
    <fieldset><legend className="sr">Provider</legend><div className="choices" style={{ marginTop: 0 }}>{PROVIDERS.map((p) => (
      <label key={p.id}><input type="radio" name="provider" checked={id === p.id} onChange={() => setId(p.id)} />{p.label}</label>))}</div></fieldset>
    {id === "chatgpt" && <ChatGPTSignIn state={chatgpt} />}
    {(id !== "chatgpt" || chatgpt.signedIn) && <Connection key={id} id={id} saved={saved.find((s) => s.provider === id)} active={active === id} hasPlan={hasPlan} />}
  </section>;
}

const RESULTS: Record<string, string> = {
  denied: "You didn't allow access, so nothing was connected.",
  expired: "That sign-in took too long or was already used. Start again.",
  "no-plan": "You're signed in, but using your plan wasn't allowed. Sign in again and allow it, or pick another provider.",
  "other-account": "That's a different ChatGPT account from last time. To switch, choose Use a different account.",
  failed: "OpenAI couldn't complete the sign-in. Try again.",
};

function ChatGPTSignIn({ state }: { state: ChatGPT }) {
  const { busy, error, run } = useAction();
  const [note, setNote] = useState("");
  const go = (differentAccount: boolean) => run(async () => { location.href = (await send("POST", "/api/chatgpt", { differentAccount })).url; }, false);
  if (state.signedIn) return <div className="stack">
    <div className="row"><span>Signed in{state.email ? ` as ${state.email}` : ""}.</span><button className="link" disabled={busy} onClick={() => run(async () => {
      const { confirmed } = await send("DELETE", "/api/chatgpt");
      setNote(confirmed ? "" : "You're signed out here, but OpenAI didn't confirm it. To be sure, disconnect Tutor in ChatGPT's settings.");
    })}>Sign out</button></div><Problem>{error}</Problem></div>;
  return <div className="stack">
    <p className="soft">Uses your ChatGPT subscription instead of an API key. It shares the usage limits of your plan.</p>
    <Problem>{error || note || RESULTS[state.result ?? ""]}</Problem>
    {state.local ? <div className="row"><button className="btn primary" disabled={busy} onClick={() => go(false)}>Sign in with ChatGPT</button>
      {state.known && <button className="link" disabled={busy} onClick={() => go(true)}>Use a different account</button>}</div>
      : <p>ChatGPT sign-in only works on the computer that runs the app. Once signed in there, it also works here if both use the same database. Otherwise, pick another provider and use an API key.</p>}
  </div>;
}

function Connection({ id, saved, active, hasPlan }: { id: ProviderId; saved?: SavedConnection; active: boolean; hasPlan: boolean }) {
  const info = PROVIDERS.find((p) => p.id === id)!;
  const [form, set] = useState({ baseUrl: saved?.base_url || info.baseUrl, apiKey: "", model: saved?.model ?? "" });
  const [models, setModels] = useState<string[]>([]);
  const [ready, setReady] = useState(false);
  const list = useAction(), save = useAction();
  const load = () => list.run(async () => { const r = await send("POST", "/api/connection/models", { provider: id, ...form }); setModels(r.models); }, false);
  const plan = id === "chatgpt";
  useEffect(() => { if (plan) load(); }, []);
  return <form className="stack" onSubmit={(e) => { e.preventDefault(); setReady(false); save.run(async () => { await send("POST", "/api/connection", { provider: id, ...form }); set({ ...form, apiKey: "" }); setReady(true); }); }}>
    {!plan && <p className="soft">{info.note}</p>}
    {(id === "custom" || id === "ollama") && <div className="field"><label htmlFor="url">Address</label><input id="url" type="url" required value={form.baseUrl} onChange={(e) => set({ ...form, baseUrl: e.target.value })} placeholder="https://api.example.com/v1" /></div>}
    {info.key !== "none" && <div className="field"><label htmlFor="key">API key{info.key === "optional" ? " (if it needs one)" : ""}</label>
      <input id="key" type="password" autoComplete="off" value={form.apiKey} onChange={(e) => set({ ...form, apiKey: e.target.value })} placeholder={saved?.has_key ? "Saved. Paste a new one to replace it" : ""} />
      <p className="soft small">Stored encrypted, and only sent to this provider. You pay the provider for what you use.{info.keyUrl && <> <a href={info.keyUrl} target="_blank" rel="noreferrer">Get a key</a></>}</p></div>}
    <div className="field"><label htmlFor="model">Model</label>
      {plan ? <select id="model" required disabled={!models.length} value={form.model} onChange={(e) => set({ ...form, model: e.target.value })}>
        <option value="">{list.busy ? "Loading your plan's models" : "Choose a model"}</option>
        {[...new Set([...models, ...(form.model ? [form.model] : [])])].map((m) => <option key={m}>{m}</option>)}
      </select> : <><input id="model" list="models" required autoComplete="off" value={form.model} onChange={(e) => set({ ...form, model: e.target.value })} placeholder={models.length ? `Choose from ${models.length} models` : "Type a name, or load the list"} />
      <datalist id="models">{models.map((m) => <option key={m} value={m} />)}</datalist></>}
      <div hidden={plan && !list.error}><button type="button" className="link" disabled={list.busy} onClick={load}>{list.busy ? "Loading models" : models.length ? `${models.length} models loaded. Click the box to browse` : "Load available models"}</button></div>
      <Problem>{list.error}</Problem></div>
    <Problem>{save.error}</Problem>
    {save.busy ? <Waiting>Trying the model</Waiting> : <div className="row"><button className="btn primary">{active ? "Test and save" : "Use this model"}</button>
      {saved && !plan && <button type="button" className="link" onClick={() => save.run(() => send("DELETE", "/api/connection", { provider: id }))}>Remove</button>}
      {ready && <span role="status">It works. {!hasPlan && <Link href="/">Start chatting</Link>}</span>}</div>}
  </form>;
}

export function ProfileSettings({ instructions, language, hasToken }: { instructions: string; language: string; hasToken: boolean }) {
  const [form, set] = useState({ instructions, language });
  const [token, setToken] = useState("");
  const [done, setDone] = useState("");
  const a = useAction(), b = useAction();
  return <>
    <form className="stack" onSubmit={(e) => { e.preventDefault(); a.run(async () => { await send("PATCH", "/api/settings", form); setDone("you"); }); }}>
      <h2>How it answers</h2>
      <div className="field"><label htmlFor="instructions">Instructions for every chat</label><textarea id="instructions" value={form.instructions} onChange={(e) => { set({ ...form, instructions: e.target.value }); setDone(""); }} placeholder="How you like answers: short, with examples, blunt about mistakes…" /></div>
      <div className="field" style={{ maxWidth: "20rem" }}><label htmlFor="language">Preferred language</label><input id="language" value={form.language} onChange={(e) => { set({ ...form, language: e.target.value }); setDone(""); }} /></div>
      <Problem>{a.error}</Problem><div className="row"><button className="btn" disabled={a.busy}>Save</button><Saved when={done === "you"} /></div>
    </form>
    <form className="stack" onSubmit={(e) => { e.preventDefault(); b.run(async () => { await send("PATCH", "/api/settings", { github_token: token }); setToken(""); setDone("github"); }); }}>
      <h2>GitHub</h2>
      <p className="soft">Your tutor can read public repositories without this. To let it find your repositories by itself and read private ones, add a <a href="https://github.com/settings/personal-access-tokens/new" target="_blank" rel="noreferrer">fine-grained token</a> with read-only access to Contents, Pull requests, Issues and Actions, for only the repositories you want it to see. It can't change anything, and what it reads is sent to your AI provider.</p>
      <div className="field"><label htmlFor="token">Access token</label><input id="token" type="password" autoComplete="off" value={token} onChange={(e) => setToken(e.target.value)} placeholder={hasToken ? "Saved. Paste a new one to replace it" : ""} /></div>
      <Problem>{b.error}</Problem><div className="row"><button className="btn" disabled={b.busy || !token}>Save token</button>
        {hasToken && <button type="button" className="link" onClick={() => b.run(() => send("PATCH", "/api/settings", { github_token: "" }))}>Remove token</button>}<Saved when={done === "github"} /></div>
    </form>
    <section className="stack"><h2>Appearance</h2><div><button className="btn" onClick={toggleTheme}>Switch light or dark</button></div></section>
  </>;
}

export type SearchState = { on: boolean; backup: "off" | "deepseek" | "tavily"; hasKey: boolean; hasDeepSeek: boolean; model?: string; now: "model" | "backup" | "none" | "no-key" | "off" };
/** The model's own search comes first. A backup is only for models without one. */
export function SearchSettings({ hasKey, hasDeepSeek, model, now, ...saved }: SearchState) {
  const [{ on, backup }, choose] = useState({ on: saved.on, backup: saved.backup });
  const [key, setKey] = useState("");
  const { busy, error, run } = useAction();
  const save = (values: object) => run(() => send("PATCH", "/api/settings", values));
  const service = backup === "tavily" ? "Tavily" : "DeepSeek";
  return <section className="stack"><h2>Web search</h2>
    <p className="soft">Lets your tutor look up current information in chats and choose better reading for your plans. Searches are billed by the service that runs them.</p>
    <label className="check"><input type="checkbox" checked={on} disabled={busy} onChange={async (e) => { const to = e.target.checked; choose({ on: to, backup }); if (!(await save({ web_search: to }))) choose({ on, backup }); }} />Search the web when it helps</label>
    {on && model && !busy && now !== "off" && <p role="status">{now === "model" ? `${model} searches by itself, so no other service is used.` : now === "backup" ? `${model} can't search by itself, so ${service} is used.`
      : now === "no-key" ? `${model} can't search by itself, and your backup, ${service}, has no key yet.` : `${model} can't search by itself. Choose a backup to use web search with it.`}</p>}
    {on && <fieldset disabled={busy}><legend>Backup, only for models that can't search</legend><div className="choices">{([["off", "None"], ["deepseek", "DeepSeek"], ["tavily", "Tavily"]] as const).map(([id, label]) =>
      <label key={id}><input type="radio" name="backup" checked={backup === id} onChange={async () => { choose({ on, backup: id }); if (!(await save({ search_backup: id }))) choose({ on, backup }); }} />{label}</label>)}</div></fieldset>}
    {on && backup === "deepseek" && <p className="soft small">{hasDeepSeek ? "Uses the DeepSeek key you saved under AI model, and is billed there." : "Add a DeepSeek key under AI model first."}</p>}
    {on && backup === "tavily" && <form className="stack" onSubmit={async (e) => { e.preventDefault(); if (await save({ search_key: key })) setKey(""); }}>
      <div className="field"><label htmlFor="search-key">Tavily key</label><p className="soft small" id="search-key-help"><a href="https://app.tavily.com" target="_blank" rel="noreferrer">Get a key</a>. There is a free monthly allowance.</p>
        <input id="search-key" type="password" autoComplete="off" aria-describedby="search-key-help" value={key} onChange={(e) => setKey(e.target.value)} placeholder={hasKey ? "Saved. Paste a new one to replace it" : ""} /></div>
      <div className="row"><button className="btn" disabled={busy || !key.trim()}>Save key</button>{hasKey && <button type="button" className="link" onClick={() => save({ search_key: "" })}>Remove key</button>}</div></form>}
    <Problem>{error}</Problem></section>;
}

export function ReminderSettings({ on, time, hosted }: { on: boolean; time: string; hosted: boolean }) {
  const [state, setState] = useState<"checking" | "insecure" | "install" | "unsupported" | "off" | "on">("checking");
  const [at, setAt] = useState(time);
  const [note, setNote] = useState("");
  const { busy, error, run } = useAction();
  useEffect(() => { (async () => {
    if (!isSecureContext) return setState("insecure");
    const apple = /iPhone|iPad/.test(navigator.userAgent) && !matchMedia("(display-mode: standalone)").matches;
    if (!("PushManager" in window) || !("serviceWorker" in navigator)) return setState(apple ? "install" : "unsupported");
    const registration = await navigator.serviceWorker.register("/sw.js");
    setState((await registration.pushManager.getSubscription()) ? "on" : "off");
  })().catch(() => setState("unsupported")); }, []);

  const enable = () => run(async () => {
    if ((await Notification.requestPermission()) !== "granted") throw new Error("Notifications are blocked. Allow them for this site in your browser's settings, then try again.");
    const { key } = await send("GET", "/api/push");
    const registration = await navigator.serviceWorker.ready;
    const subscription = await registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key }).catch(() => { throw new Error("This browser couldn't reach its notification service. Try Chrome, Edge, Firefox or Safari."); });
    await send("POST", "/api/push", subscription.toJSON());
    await send("PATCH", "/api/settings", { timezone: Intl.DateTimeFormat().resolvedOptions().timeZone });
    setState("on");
  });
  const disable = () => run(async () => {
    const subscription = await (await navigator.serviceWorker.ready).pushManager.getSubscription();
    if (subscription) { await send("DELETE", "/api/push", { endpoint: subscription.endpoint }); await subscription.unsubscribe(); }
    setState("off"); setNote("");
  });
  return <section className="stack">
    <h2>Morning reminder</h2>
    {state === "insecure" && <p className="soft">Notifications need a secure (https) address. They work on the laptop that runs the app, and on your phone once the app is hosted. The README explains how.</p>}
    {state === "install" && <p className="soft">On iPhone, first tap Share, then Add to Home Screen. Open Tutor from there and come back to this page.</p>}
    {state === "unsupported" && <p className="soft">This browser can't show notifications.</p>}
    {state === "off" && <><p className="soft">Get today's list as a notification on this device.</p><div><button className="btn" disabled={busy} onClick={enable}>Turn on notifications</button></div></>}
    {state === "on" && <div className="row"><span>On for this device.</span><button className="link" disabled={busy} onClick={() => run(async () => { const { sent } = await send("PUT", "/api/push"); setNote(sent ? "Test sent" : "The test couldn't be delivered"); }, false)}>Send a test</button><button className="link" disabled={busy} onClick={disable}>Turn off</button><span className="soft" role="status">{note}</span></div>}
    {on && !hosted && <form className="row" onSubmit={(e) => { e.preventDefault(); run(async () => { await send("PATCH", "/api/settings", { reminder_time: at }); setNote("Time saved"); }); }}>
      <label htmlFor="time">Send it at</label><input id="time" type="time" required style={{ width: "9rem" }} value={at} onChange={(e) => setAt(e.target.value)} /><button className="btn" disabled={busy}>Save time</button>{state !== "on" && <span className="soft">{note}</span>}</form>}
    {on && <p className="soft small">{hosted ? "Hosted on Vercel, the time is set in vercel.json." : "The app has to be running at that time. If your laptop was asleep, the reminder arrives once it wakes."}</p>}
    <Problem>{error}</Problem>
  </section>;
}
