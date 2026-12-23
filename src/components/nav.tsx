"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { signOut } from "./account";
import { Avatar, Icon, Inline, Problem } from "./bits";
import { useAction } from "./client";

const items = [["/today", "Today", "today"], ["/plans", "Plans", "plan"], ["/context", "Context", "context"], ["/progress", "Progress", "progress"], ["/settings", "Settings", "settings"]] as const;

export function toggleTheme() {
  const root = document.documentElement;
  root.dataset.theme = root.dataset.theme === "dark" ? "light" : "dark";
  try { localStorage.theme = root.dataset.theme; } catch {}
}
type Entry = { id: string; title: string };
type Profile = { name: string; email?: string; canSignOut: boolean };

export function Nav({ chats, questions, profile }: { chats: Entry[]; questions: Entry[]; profile: Profile }) {
  const path = usePathname();
  const active = (href: string) => (href === "/" ? path === "/" || path.startsWith("/c/") : path.startsWith(href) || (href === "/today" && path.startsWith("/task")));
  return (
    <nav className="nav" aria-label="Main">
      <span className="brand">Tutor</span>
      <Link href="/" className="new-chat" aria-current={active("/") ? "page" : undefined}><Icon name="plus" /><span className="wide">New chat</span><span className="narrow">Chat</span></Link>
      {items.map(([href, label, icon]) => <Link key={href} href={href} className={href === "/context" ? "desktop-only" : undefined} aria-current={active(href) ? "page" : undefined}><Icon name={icon} />{label}</Link>)}
      {chats.length + questions.length > 0 && <div className="nav-chats">{chats.length > 0 && <p className="soft small">Recent chats</p>}
        {chats.slice(0, questions.length ? 8 : undefined).map((c) => <Link key={c.id} href={`/c/${c.id}`} aria-current={path === `/c/${c.id}` ? "page" : undefined}><span>{c.title}</span></Link>)}
        {questions.length > 0 && <p className="soft small">Task questions</p>}
        {questions.map((t) => <Link key={t.id} href={`/task/${t.id}?ask`} aria-current={path === `/task/${t.id}` ? "page" : undefined}><span><Inline>{t.title}</Inline></span></Link>)}</div>}
      <UserMenu {...profile} />
    </nav>
  );
}

function UserMenu({ name, email, canSignOut }: Profile) {
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const path = usePathname();
  const { busy, error, run } = useAction();
  const label = name || email || "You";
  useEffect(() => setOpen(false), [path]);
  useEffect(() => {
    if (!open) return;
    const outside = (e: Event) => { if (!root.current?.contains(e.target as Node)) setOpen(false); };
    document.addEventListener("pointerdown", outside);
    document.addEventListener("focusin", outside);
    return () => { document.removeEventListener("pointerdown", outside); document.removeEventListener("focusin", outside); };
  }, [open]);
  return <div className="user" ref={root} onKeyDown={(e) => { if (e.key === "Escape" && open) { setOpen(false); root.current?.querySelector<HTMLElement>(".user-button")?.focus(); } }}>
    {open && <div className="user-menu" id="user-menu">
      {email && <p className="soft small">{email}</p>}
      <Link href="/profile" onClick={() => setOpen(false)}><Icon name="person" />Profile</Link>
      <Link href="/settings" onClick={() => setOpen(false)}><Icon name="settings" />Settings</Link>
      <button type="button" onClick={toggleTheme}><Icon name="theme" />Light or dark</button>
      {canSignOut && <button type="button" disabled={busy} onClick={() => run(() => signOut(), false)}><Icon name="leave" />Sign out</button>}
      <Problem>{error}</Problem>
    </div>}
    <button type="button" className="user-button" aria-expanded={open} aria-controls="user-menu" onClick={() => setOpen(!open)}><Avatar label={label} /><span className="user-name">{label}</span></button>
  </div>;
}
