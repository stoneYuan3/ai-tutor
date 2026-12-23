import { confirmLink } from "@/lib/accounts";
import { accountsOn } from "@/lib/context";

/** Links in confirmation and password emails lead here. */
export async function GET(request: Request) {
  const next = accountsOn() ? await confirmLink(request, new URL(request.url).searchParams).catch(() => "/login?m=expired") : "/";
  return new Response(null, { status: 303, headers: { Location: next, "Cache-Control": "no-store", "Referrer-Policy": "no-referrer" } });
}
