"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Icon } from "./bits";

const items = [["/", "Today", "today"], ["/plan", "Plan", "plan"], ["/progress", "Progress", "progress"], ["/settings", "Settings", "settings"]] as const;

export function toggleTheme() {
  const root = document.documentElement;
  root.dataset.theme = root.dataset.theme === "dark" ? "light" : "dark";
  try { localStorage.theme = root.dataset.theme; } catch {}
}
export function Nav() {
  const path = usePathname();
  const active = (href: string) => (href === "/" ? path === "/" || path.startsWith("/task") : path.startsWith(href) || (href === "/plan" && path === "/new"));
  return (
    <nav className="nav" aria-label="Main">
      <span className="brand">Tutor</span>
      {items.map(([href, label, icon]) => <Link key={href} href={href} aria-current={active(href) ? "page" : undefined}><Icon name={icon} />{label}</Link>)}
      <button onClick={toggleTheme}><Icon name="theme" />Light or dark</button>
    </nav>
  );
}
