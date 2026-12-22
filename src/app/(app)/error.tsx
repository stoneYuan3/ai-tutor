"use client";
export default function ErrorPage({ reset }: { reset: () => void }) { return <div className="page stack"><h1>This page couldn't load</h1><p className="soft">The terminal the app runs in has the details. If it mentions the database, check that the app isn't running twice.</p><div><button className="btn" onClick={reset}>Try again</button></div></div>; }
