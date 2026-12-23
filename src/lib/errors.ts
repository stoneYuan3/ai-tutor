import { NextResponse } from "next/server";
import { ZodError } from "zod";
import { runAs, sessionUser } from "./context";

/** An error whose message is written for the person using the app. */
export class UserError extends Error {
  constructor(message: string, public status = 400) { super(message); }
}

export function describe(error: unknown): { message: string; status: number } {
  if (error instanceof UserError) return { message: error.message, status: error.status };
  if (error instanceof ZodError) return { message: "Something in the form is missing or too long.", status: 400 };
  const e = error as any;
  const cause = e?.lastError ?? e;
  if (cause?.name === "TimeoutError" || cause?.name === "AbortError") return { message: "The model took too long to answer. Try again, or pick a faster model in Settings.", status: 504 };
  const code = cause?.statusCode;
  if (code === 401 || code === 403) return { message: "The provider rejected your API key. Check it in Settings.", status: 502 };
  if (code === 402) return { message: "The provider says your account is out of credit.", status: 502 };
  if (code === 404) return { message: "The provider doesn't recognise that model. Pick another one in Settings.", status: 502 };
  if (code === 429) return { message: "The provider is limiting requests, or your quota is used up. Wait a minute and try again.", status: 502 };
  if (code || String(cause?.name).startsWith("AI_")) return { message: `The model couldn't answer: ${String(cause?.message ?? "unknown error").slice(0, 300)}`, status: 502 };
  console.error(error);
  return { message: "Something broke inside the app. The terminal it runs in has the details.", status: 500 };
}

/** Next.js uses thrown errors for redirects. Those must pass through. */
const isRedirect = (error: any) => typeof error?.digest === "string" && error.digest.startsWith("NEXT_");

type Handler<C> = (request: Request, context: C) => Promise<Response | object | void>;
/** For the few routes that work without being signed in. */
export function publicRoute<C = unknown>(handler: Handler<C>) {
  return async (request: Request, context: C) => {
    try {
      const result = await handler(request, context);
      return result instanceof Response ? result : NextResponse.json(result ?? { ok: true });
    } catch (error) {
      if (isRedirect(error)) throw error;
      const { message, status } = describe(error);
      return NextResponse.json({ error: message }, { status });
    }
  };
}

/** For everything else: the handler only runs for a signed-in person, and only sees their data. */
export const route = <C = unknown>(handler: Handler<C>) => publicRoute<C>(async (request, context) => {
  const user = await sessionUser();
  if (!user) throw new UserError("Sign in again to continue.", 401);
  return runAs(user, () => handler(request, context));
});
