"use client";
import Link from "next/link";
import { useState } from "react";
import { Problem } from "./bits";
import { send, useAction } from "./client";

export type Mode = "login" | "signup" | "forgot" | "reset";
const NOTES: Record<string, string> = {
  confirmed: "Your email is confirmed. Sign in to continue.",
  expired: "That link has expired or was already used. Sign in, or ask for a new link.",
  browser: "Open the link in the same browser you asked for it in. You can ask for a new one here.",
};
const COPY = {
  login: { title: "Sign in to Tutor", button: "Sign in" }, signup: { title: "Create your account", button: "Create account" },
  forgot: { title: "Reset your password", button: "Email me a link" }, reset: { title: "Choose a new password", button: "Save password" },
};

export function AccountForm({ mode, note, invite }: { mode: Mode; note?: string; invite?: boolean }) {
  const [form, set] = useState({ email: "", password: "", invite: "" });
  const [sent, setSent] = useState(false);
  const { busy, error, run } = useAction();
  const field = (name: keyof typeof form) => ({ id: name, value: form[name], onChange: (e: React.ChangeEvent<HTMLInputElement>) => set({ ...form, [name]: e.target.value }) });
  const submit = () => run(async () => {
    const result = await send("POST", `/api/account/${mode}`, { ...(mode !== "reset" && { email: form.email }), ...(mode !== "forgot" && { password: form.password }), ...(invite && mode === "signup" && { invite: form.invite }) });
    if (mode === "forgot" || (mode === "signup" && !result.signedIn)) setSent(true); else location.href = "/";
  }, false);
  if (sent) return <main className="page account stack"><h1>Check your email</h1><p>{mode === "signup" ? `We sent a link to ${form.email}. Open it in this browser to finish creating your account.` : `If ${form.email} has an account, a link is on its way. Open it in this browser.`}</p><p className="soft"><Link href="/login">Back to sign in</Link></p></main>;
  return <main className="page account"><form className="stack" onSubmit={(e) => { e.preventDefault(); submit(); }}>
    <h1>{COPY[mode].title}</h1>
    {note && NOTES[note] && <p className="soft">{NOTES[note]}</p>}
    {mode !== "reset" && <div className="field"><label htmlFor="email">Email</label><input type="email" autoComplete="email" autoFocus required {...field("email")} /></div>}
    {mode !== "forgot" && <div className="field"><label htmlFor="password">{mode === "reset" ? "New password" : "Password"}</label><input type="password" required minLength={mode === "login" ? undefined : 10} autoComplete={mode === "login" ? "current-password" : "new-password"} aria-describedby={mode === "login" ? undefined : "password-help"} {...field("password")} />{mode !== "login" && <p className="soft small" id="password-help">At least 10 characters.</p>}</div>}
    {mode === "signup" && invite && <div className="field"><label htmlFor="invite">Invite code</label><input required autoComplete="off" {...field("invite")} /></div>}
    <Problem>{error}</Problem><button className="btn primary" disabled={busy}>{COPY[mode].button}</button>
    {mode === "login" && <p className="soft row" style={{ justifyContent: "space-between" }}><Link href="/signup">Create an account</Link><Link href="/forgot">Forgot your password?</Link></p>}
    {mode === "signup" && <p className="soft">Already have an account? <Link href="/login">Sign in</Link></p>}
    {(mode === "forgot" || mode === "reset") && <p className="soft"><Link href="/login">Back to sign in</Link></p>}
  </form></main>;
}

export function AccountSettings({ email }: { email: string }) {
  const [sure, setSure] = useState(false);
  const [password, setPassword] = useState("");
  const { busy, error, run } = useAction();
  const leave = (action: "logout" | "delete", body: object) => run(async () => { await send("POST", `/api/account/${action}`, body); location.href = "/login"; }, false);
  return <section className="stack"><h2>Account</h2><p>Signed in as {email}.</p>
    <div className="row"><button className="btn" disabled={busy} onClick={() => leave("logout", {})}>Sign out</button><button className="link" disabled={busy} onClick={() => leave("logout", { everywhere: true })}>Sign out on all devices</button></div>
    {!sure ? <div><button className="link" onClick={() => setSure(true)}>Delete my account</button></div>
      : <form className="stack" onSubmit={(e) => { e.preventDefault(); leave("delete", { password }); }}><p>This deletes your account, plans, chats, context and saved keys for good. Export any plans you want to keep first.</p>
        <div className="field" style={{ maxWidth: "20rem" }}><label htmlFor="confirm-password">Your password</label><input id="confirm-password" type="password" autoComplete="current-password" required value={password} onChange={(e) => setPassword(e.target.value)} /></div>
        <div className="row"><button className="btn" disabled={busy}>Delete account</button><button type="button" className="link" onClick={() => setSure(false)}>Cancel</button></div></form>}
    <Problem>{error}</Problem></section>;
}
