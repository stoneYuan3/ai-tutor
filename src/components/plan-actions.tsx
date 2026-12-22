"use client";
import Link from "next/link";
import { useState } from "react";
import { Problem } from "./bits";
import { send, useAction } from "./client";

export function PlanActions() {
  const [ending, setEnding] = useState(false);
  const { busy, error, run } = useAction();
  return <div className="stack">
    {!ending ? <div className="row"><Link className="btn" href="/">Change it in chat</Link><button className="link" onClick={() => setEnding(true)}>End plan</button></div>
      : <div className="stack"><p>End this plan? Finished work and skills are kept.</p>
        <div className="row"><button className="btn primary" disabled={busy} onClick={() => run(() => send("DELETE", "/api/plans/active"))}>End plan</button><button className="link" onClick={() => setEnding(false)}>Keep going</button></div></div>}
    <Problem>{error}</Problem>
  </div>;
}
