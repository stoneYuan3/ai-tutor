"use client";
import { useState } from "react";
import { Problem } from "@/components/bits";
import { send, useAction } from "@/components/client";
export function PasswordLogin() {
  const [password, setPassword] = useState("");
  const { busy, error, run } = useAction();
  return <main className="page" style={{ maxWidth: "24rem", paddingTop: "20vh" }}><form className="stack" onSubmit={(e) => { e.preventDefault(); run(async () => { await send("POST", "/api/login", { password }); location.href = "/"; }, false); }}>
    <h1>Tutor</h1><div className="field"><label htmlFor="password">Password</label><input id="password" type="password" autoComplete="current-password" autoFocus required value={password} onChange={(e) => setPassword(e.target.value)} /></div>
    <Problem>{error}</Problem><button className="btn primary" disabled={busy}>Sign in</button></form></main>;
}
