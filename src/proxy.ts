import { NextResponse, type NextRequest } from "next/server";
import { accountsOn } from "@/lib/context";
import { readSession } from "@/lib/crypto";
import { isLocalHost } from "@/lib/local";

const OPEN = new Set(["/login", "/signup", "/forgot", "/reset", "/auth/confirm", ...["login", "signup", "forgot", "reset", "logout"].map((a) => `/api/account/${a}`)]);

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

  // OpenAI returns to 127.0.0.1, where the session cookie for localhost isn't sent. The route checks its own one-time secret.
  if (pathname === "/auth/callback" && isLocalHost(host)) return NextResponse.next();
  const signedIn = !!readSession(request.cookies.get("session")?.value);
  const toLogin = () => (isApi ? deny(401, "Sign in again to continue.") : NextResponse.redirect(new URL("/login", request.url)));

  // A quick check that the cookie is genuine. Each request then confirms the account itself before touching any data.
  if (accountsOn()) return OPEN.has(pathname) || signedIn ? NextResponse.next() : toLogin();

  if (!process.env.APP_PASSWORD) {
    return isLocalHost(host) ? NextResponse.next() : deny(403, "Set APP_PASSWORD before opening this app from another device.");
  }

  if (pathname === "/login" || pathname === "/api/login") return NextResponse.next();
  return signedIn ? NextResponse.next() : toLogin();
}

export const config = { matcher: ["/((?!_next/static|_next/image|icon|apple-icon|manifest.webmanifest|sw.js|favicon.ico).*)"] };
