import { finishSignIn } from "@/lib/chatgpt";

/** OpenAI sends the browser back here after Sign in with ChatGPT. */
export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const { result, back } = await finishSignIn(searchParams);
  const origin = back ?? `http://${(request.headers.get("host") ?? "").replace("127.0.0.1", "localhost")}`;
  return new Response(null, { status: 303, headers: { Location: `${origin}/settings?chatgpt=${result}`, "Cache-Control": "no-store", "Referrer-Policy": "no-referrer" } });
}
