import { createHash, randomBytes } from "node:crypto";
import { cookies } from "next/headers";
import { createSession, decrypt, encrypt, safeEqual, sessionSeconds } from "./crypto";
import { system } from "./db";
import { UserError } from "./errors";
import { isLocalHost } from "./local";
import { LOCAL_USER } from "./migrations";

/**
 * Accounts. Supabase checks passwords and sends emails; the app then keeps its own signed session cookie.
 * Supabase's keys and tokens stay on the server and never reach the browser.
 */
type SupabaseUser = { id: string; email?: string };
type Reply = { status: number; ok: boolean; data: any };

async function supabase(path: string, body?: unknown, options: { method?: string; token?: string } = {}): Promise<Reply> {
  const key = process.env.SUPABASE_PUBLISHABLE_KEY;
  if (!key) throw new UserError("Sign-in isn't set up yet: SUPABASE_PUBLISHABLE_KEY is missing.", 500);
  try {
    const response = await fetch(`${process.env.SUPABASE_URL!.replace(/\/+$/, "")}/auth/v1/${path}`, {
      method: options.method ?? "POST", body: body ? JSON.stringify(body) : undefined, signal: AbortSignal.timeout(15_000),
      headers: { apikey: key, "Content-Type": "application/json", ...(options.token ? { Authorization: `Bearer ${options.token}` } : {}) },
    });
    return { status: response.status, ok: response.ok, data: await response.json().catch(() => ({})) };
  } catch {
    throw new UserError("Couldn't reach the sign-in service. Try again in a minute.", 502);
  }
}

const MESSAGES: Record<string, string> = {
  invalid_credentials: "That email and password don't match an account.",
  email_not_confirmed: "Confirm your email first. Check your inbox for the link.",
  user_already_exists: "There's already an account with that email. Sign in instead.",
  email_exists: "There's already an account with that email. Sign in instead.",
  signup_disabled: "New accounts are turned off right now.",
  email_address_invalid: "That email address isn't valid.",
  email_address_not_authorized: "This app can't send email to that address yet. Ask the person who runs it.",
  over_email_send_rate_limit: "Too many emails were sent just now. Try again in an hour.",
  over_request_rate_limit: "Too many attempts. Wait a few minutes and try again.",
  same_password: "Choose a password you haven't used here before.",
};
function problem({ data, status }: Reply) {
  const code = data?.error_code ?? data?.code ?? "";
  if (code === "weak_password") return new UserError(data.msg ? `Choose a stronger password. ${data.msg}` : "Choose a stronger password.");
  if (!MESSAGES[code]) console.warn("[accounts] Supabase said:", status, code, data?.msg ?? "");
  return new UserError(MESSAGES[code] ?? "The sign-in service couldn't do that. Try again.", status >= 500 ? 502 : 400);
}

/* ---------- Slowing down guesses ---------- */

const clientIp = (request: Request) => (request.headers.get("x-forwarded-for") ?? "").split(",")[0].trim() || "local";
async function limit(action: string, keys: string[], max: number, minutes: number) {
  const names = keys.map((k) => createHash("sha256").update(`${action}:${k}`).digest("hex"));
  await system.query(`delete from attempts where at < now() - interval '1 day'`);
  for (const name of names) {
    const [{ n }] = await system.query<{ n: number }>(`select count(*)::int as n from attempts where key = $1 and at > now() - make_interval(mins => $2::int)`, [name, minutes]);
    if (n >= max) throw new UserError("Too many attempts. Wait a few minutes and try again.", 429);
  }
  const record = async () => { for (const name of names) await system.query(`insert into attempts (key) values ($1)`, [name]); };
  return record;
}

/* ---------- Sessions ---------- */

async function setCookie(request: Request, name: string, value: string, maxAge: number) {
  const secure = (request.headers.get("x-forwarded-proto") ?? new URL(request.url).protocol).startsWith("https");
  (await cookies()).set(name, value, { httpOnly: true, sameSite: "lax", secure, path: "/", maxAge });
}

const OWNED = ["days", "tasks", "messages", "skills", "connections", "plans", "push_subscriptions", "chats", "chat_messages", "documents", "plan_documents", "settings", "chatgpt"];

/** Opens the app for someone Supabase has vouched for, creating their space the first time. */
async function open(request: Request, user: SupabaseUser) {
  const [{ epoch }] = await system.tx(async (q) => {
    const [created] = await q(`insert into accounts (id, email) values ($1, $2) on conflict (id) do nothing returning id`, [user.id, user.email ?? ""]);
    if (created) {
      // Data from before accounts existed goes to the first person who signs in on the computer the app runs on.
      const mine = isLocalHost(request.headers.get("host") ?? "") && (await q(`select 1 from settings where user_id = $1 for update`, [LOCAL_USER])).length > 0;
      if (mine) for (const table of OWNED) await q(`update ${table} set user_id = $1 where user_id = $2`, [user.id, LOCAL_USER]);
      if (mine) for (const table of ["settings", "chatgpt"]) await q(`insert into ${table} (user_id) values ($1)`, [LOCAL_USER]);
      await q(`insert into settings (user_id) values ($1) on conflict do nothing`, [user.id]);
      await q(`insert into chatgpt (user_id) values ($1) on conflict do nothing`, [user.id]);
    } else if (user.email) await q(`update accounts set email = $2 where id = $1`, [user.id, user.email]);
    return q<{ epoch: number }>(`select epoch from accounts where id = $1`, [user.id]);
  });
  await setCookie(request, "session", createSession(user.id, epoch), sessionSeconds);
}

/* ---------- What people can do ---------- */

/** Starts an emailed link. Only the browser that asked for it can use it. */
async function emailLink(request: Request) {
  const verifier = randomBytes(32).toString("base64url");
  await setCookie(request, "verifier", verifier, 3600);
  return { origin: request.headers.get("origin")!, proof: { code_challenge: createHash("sha256").update(verifier).digest("base64url"), code_challenge_method: "s256" } };
}

export async function signUp(request: Request, email: string, password: string, invite: string) {
  const record = await limit("signup", [clientIp(request)], 10, 60);
  await record();
  if (process.env.SIGNUP_CODE && !safeEqual(invite.trim(), process.env.SIGNUP_CODE)) throw new UserError("That invite code isn't right.");
  if (password.length < 10) throw new UserError("Use at least 10 characters for your password.");
  const { origin, proof } = await emailLink(request);
  const reply = await supabase(`signup?redirect_to=${encodeURIComponent(`${origin}/auth/confirm`)}`, { email, password, ...proof });
  if (!reply.ok) throw problem(reply);
  if (!reply.data.access_token) return { signedIn: false }; // waiting for them to confirm their email
  await open(request, reply.data.user);
  return { signedIn: true };
}

export async function signIn(request: Request, email: string, password: string) {
  const record = await limit("login", [`email:${email.toLowerCase()}`, `ip:${clientIp(request)}`], 10, 15);
  const reply = await supabase("token?grant_type=password", { email, password });
  if (!reply.ok) { await record(); throw problem(reply); }
  await open(request, reply.data.user);
}

export async function forgot(request: Request, email: string) {
  await (await limit("forgot", [`email:${email.toLowerCase()}`, `ip:${clientIp(request)}`], 5, 60))();
  const { origin, proof } = await emailLink(request);
  const reply = await supabase(`recover?redirect_to=${encodeURIComponent(`${origin}/auth/confirm?next=reset`)}`, { email, ...proof });
  if (!reply.ok) throw problem(reply);
}

/** Handles a link from an email. Returns the page to show next. */
export async function confirmLink(request: Request, params: URLSearchParams) {
  const jar = await cookies();
  const verifier = jar.get("verifier")?.value, code = params.get("code"), reset = params.get("next") === "reset";
  jar.delete("verifier");
  if (params.get("error") || !code) return "/login?m=expired";
  const reply = verifier ? await supabase("token?grant_type=pkce", { auth_code: code, code_verifier: verifier }) : undefined;
  // Opened in another browser: the email is confirmed, but this browser can't be signed in by it.
  if (!reply?.ok) return reset ? "/forgot?m=browser" : "/login?m=confirmed";
  if (!reset) { await open(request, reply.data.user); return "/"; }
  await setCookie(request, "reset", encrypt(JSON.stringify({ token: reply.data.access_token, until: Date.now() + 15 * 60_000 })), 900);
  return "/reset";
}

export async function resetPassword(request: Request, password: string) {
  if (password.length < 10) throw new UserError("Use at least 10 characters for your password.");
  const jar = await cookies();
  let saved: { token: string; until: number } | undefined;
  try { saved = JSON.parse(decrypt(jar.get("reset")!.value)); } catch {}
  if (!saved || saved.until < Date.now()) throw new UserError("This link has expired. Ask for a new one.");
  const reply = await supabase("user", { password }, { method: "PUT", token: saved.token });
  if (!reply.ok) throw problem(reply);
  jar.delete("reset");
  await signOutEverywhere(reply.data.id);
  await open(request, reply.data);
}

export const signOutEverywhere = (id: string) => system.query(`update accounts set epoch = epoch + 1 where id = $1`, [id]);

/** Changes the password of someone who is signed in. Their other devices are signed out. */
export async function changePassword(request: Request, id: string, current: string, password: string) {
  if (password.length < 10) throw new UserError("Use at least 10 characters for your new password.");
  const session = await checkPassword(id, current, "Your current password isn't right.");
  const reply = await supabase("user", { password }, { method: "PUT", token: session.access_token });
  if (!reply.ok) throw problem(reply);
  await signOutEverywhere(id);
  await open(request, session.user);
}

/** Asks Supabase whether this really is the person's password. */
async function checkPassword(id: string, password: string, message: string) {
  const [account] = await system.query<{ email: string }>(`select email from accounts where id = $1`, [id]);
  const record = await limit("login", [`email:${account.email.toLowerCase()}`], 10, 15);
  const reply = await supabase("token?grant_type=password", { email: account.email, password });
  if (reply.ok && reply.data.user?.id === id) return reply.data as { access_token: string; user: SupabaseUser };
  if (!reply.ok && reply.data?.error_code !== "invalid_credentials") throw problem(reply);
  await record();
  throw new UserError(message);
}

/** Removes the account and everything in it. Asks for the password again first. */
export async function deleteAccount(id: string, password: string) {
  await checkPassword(id, password, "That password isn't right.");
  await system.tx(async (q) => {
    await q(`delete from accounts where id = $1`, [id]);
    const [{ found }] = await q(`select to_regclass('auth.users') is not null as found`);
    if (found) await q(`delete from auth.users where id = $1`, [id]);
  });
  (await cookies()).delete("session");
}
