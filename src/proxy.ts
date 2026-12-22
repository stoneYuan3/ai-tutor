import { NextResponse, type NextRequest } from "next/server";
import { validSession } from "@/lib/crypto";

const LOCAL = new Set(["localhost", "127.0.0.1", "[::1]"]);

export function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl;
  const host = request.headers.get("host") ?? "";
  const isApi = pathname.startsWith("/api/");
  const deny = (status: number, error: string) => (isApi ? NextResponse.json({ error }, { status }) : new NextResponse(error, { status }));

  // Called by the hosting provider's scheduler, which sends its own secret.
  if (pathname === "/api/cron") return NextResponse.next();

  // Other websites must not be able to make changes through your browser.
  if (request.method !== "GET" && request.method !== "HEAD") {
    const origin = request.headers.get("origin");
    if (!origin || !URL.canParse(origin) || new URL(origin).host !== host) return deny(403, "This request came from another site.");
  }

  if (!process.env.APP_PASSWORD) {
    const local = LOCAL.has(host.replace(/:\d+$/, "")) && !process.env.VERCEL;
    return local ? NextResponse.next() : deny(403, "Set APP_PASSWORD before opening this app from another device.");
  }

  if (pathname === "/login" || pathname === "/api/login") return NextResponse.next();
  if (validSession(request.cookies.get("session")?.value)) return NextResponse.next();
  return isApi ? deny(401, "Sign in again to continue.") : NextResponse.redirect(new URL("/login", request.url));
}

export const config = { matcher: ["/((?!_next/static|_next/image|icon|apple-icon|manifest.webmanifest|sw.js|favicon.ico).*)"] };
