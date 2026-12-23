"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Icon } from "./bits";

const items = [["/today", "Today", "today"], ["/plans", "Plans", "plan"], ["/context", "Context", "context"], ["/progress", "Progress", "progress"], ["/settings", "Settings", "settings"]] as const;

export function toggleTheme() {
  const root = document.documentElement;
  root.dataset.theme = root.dataset.theme === "dark" ? "light" : "dark";
  try { localStorage.theme = root.dataset.theme; } catch {}
}
export function Nav({ chats }: { chats: { id: string; title: string }[] }) {
  const path = usePathname();
  const active = (href: string) => (href === "/" ? path === "/" || path.startsWith("/c/") : path.startsWith(href) || (href === "/today" && path.startsWith("/task")));
  return (
    <nav className="nav" aria-label="Main">
      <span className="brand">Tutor</span>
      <Link href="/" className="new-chat" aria-current={active("/") ? "page" : undefined}><Icon name="plus" /><span className="wide">New chat</span><span className="narrow">Chat</span></Link>
      {items.map(([href, label, icon]) => <Link key={href} href={href} className={href === "/context" ? "desktop-only" : undefined} aria-current={active(href) ? "page" : undefined}><Icon name={icon} />{label}</Link>)}
      {chats.length > 0 && <div className="nav-chats"><p className="soft small">Recent chats</p>
        {chats.map((c) => <Link key={c.id} href={`/c/${c.id}`} aria-current={path === `/c/${c.id}` ? "page" : undefined}><span>{c.title}</span></Link>)}</div>}
      <button onClick={toggleTheme}><Icon name="theme" />Light or dark</button>
    </nav>
  );
}
