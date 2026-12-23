import "@fontsource-variable/hanken-grotesk";
import "@fontsource-variable/literata";
import "@fontsource-variable/jetbrains-mono";
import type { Metadata, Viewport } from "next";
import "./globals.css";

export const metadata: Metadata = { title: { default: "Tutor", template: "%s | Tutor" }, description: "A senior engineer's plan for your next hour.", appleWebApp: { capable: true, title: "Tutor", statusBarStyle: "default" } };
export const viewport: Viewport = { width: "device-width", initialScale: 1, viewportFit: "cover", themeColor: [{ media: "(prefers-color-scheme: light)", color: "#fcfdfc" }, { media: "(prefers-color-scheme: dark)", color: "#18211e" }] };

// Runs before the first paint, so dark mode, text size and a closed tutor panel never flash.
const boot = `try{var r=document.documentElement,t=localStorage.theme||(matchMedia("(prefers-color-scheme: dark)").matches?"dark":"light");r.dataset.theme=t;var s=localStorage.scale;if(s)r.style.setProperty("--scale",s);if(localStorage.tutor==="closed")r.dataset.tutor="closed"}catch(e){}`;

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" suppressHydrationWarning>
      <head><script dangerouslySetInnerHTML={{ __html: boot }} /></head>
      <body>{children}</body>
    </html>
  );
}
