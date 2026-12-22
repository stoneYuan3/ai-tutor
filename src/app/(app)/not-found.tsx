import Link from "next/link";
export default function NotFound() { return <div className="page stack"><h1>This page doesn't exist</h1><p className="soft">The task may have been replaced when a plan changed.</p><div><Link className="btn" href="/today">Go to today</Link></div></div>; }
