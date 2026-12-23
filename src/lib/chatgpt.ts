import { createHash, randomBytes, randomUUID } from "node:crypto";
import { createRemoteJWKSet, jwtVerify } from "jose";
import { decrypt, encrypt, safeEqual } from "./crypto";
import { runAs } from "./context";
import { query, system, tx, type Query } from "./db";
import { UserError } from "./errors";

/**
 * Sign in with ChatGPT: lets the app use your own ChatGPT plan instead of an API key.
 * Follows https://developers.openai.com/siwc/token-sharing-open-source/sign-in
 */
// The overrides exist for the mock server only. Tokens are never sent anywhere else.
const AUTH = process.env.CHATGPT_AUTH_URL || "https://auth.openai.com";
const API = process.env.CHATGPT_API_URL || "https://api.openai.com/v1";
const RESOURCE = "https://api.openai.com/v1";
const NEW_CLIENT = "dynamic_agent_client";
const PLAN_SCOPE = "chatgpt.tokens.use.direct";
const SCOPES = `openid profile email offline_access resource.invoke ${PLAN_SCOPE}`;
const PENDING_MINUTES = 10;

type Row = { host_id: string | null; client_id: string | null; sub: string | null; email: string | null; tokens: string | null; expires_at: string | null; pending: string | null };
type Tokens = { access: string; refresh: string; id: string };
type Pending = { state: string; nonce: string; verifier: string; redirect: string; client: string; back: string; created: number };
export type SignInResult = "ok" | "denied" | "expired" | "no-plan" | "other-account" | "failed";

const fingerprint = (state: string) => createHash("sha256").update(state).digest("hex");
const random = () => randomBytes(32).toString("base64url");
const lock = async (q: Query) => (await q<Row>(`select * from chatgpt for update`))[0];

export async function chatgptStatus() {
  const [row] = await query<{ email: string | null; signed_in: boolean; known: boolean }>(`select email, tokens is not null as signed_in, client_id is not null as known from chatgpt`);
  return { email: row?.email ?? null, signedIn: !!row?.signed_in, known: !!row?.known };
}

/* ---------- Signing in and out ---------- */

/** Returns the OpenAI page to open. `origin` is this app's own address on this computer. */
export async function startSignIn(origin: string, differentAccount: boolean) {
  const { port } = new URL(origin);
  const pending: Pending = { state: random(), nonce: random(), verifier: random(), redirect: `http://127.0.0.1:${port || 80}/auth/callback`, client: NEW_CLIENT, back: origin, created: Date.now() };
  return tx(async (q) => {
    const row = await lock(q);
    const host = row.host_id ?? `urn:uuid:${randomUUID()}`;
    const returning = !differentAccount && row.client_id;
    if (returning) pending.client = row.client_id!;
    await q(`update chatgpt set host_id = $1, pending = $2, state_hash = $3`, [host, encrypt(JSON.stringify(pending)), fingerprint(pending.state)]);

    const url = new URL(`${AUTH}/api/accounts/authorize`);
    const params: Record<string, string> = {
      client_id: pending.client, ext_agent_host_id: host, response_type: "code", redirect_uri: pending.redirect, scope: SCOPES, resource: RESOURCE,
      state: pending.state, nonce: pending.nonce, code_challenge_method: "S256", code_challenge: createHash("sha256").update(pending.verifier).digest("base64url"),
    };
    if (!returning) params.agent_name_hint = "Tutor";
    else {
      if (row.tokens) params.id_token_hint = (JSON.parse(decrypt(row.tokens)) as Tokens).id;
      if (row.email) params.login_hint = row.email;
    }
    for (const [name, value] of Object.entries(params)) url.searchParams.set(name, value);
    return url.href;
  });
}

/** Handles the browser coming back from OpenAI. */
export async function finishSignIn(params: URLSearchParams): Promise<{ result: SignInResult; back?: string }> {
  // The browser returns without a session cookie. The one-time state says whose sign-in this is.
  const [owner] = await system.query<{ user_id: string }>(`select user_id from chatgpt where state_hash = $1`, [fingerprint(params.get("state") ?? "")]);
  return owner ? runAs(owner.user_id, () => finish(params)) : { result: "expired" };
}

async function finish(params: URLSearchParams): Promise<{ result: SignInResult; back?: string }> {
  // A sign-in attempt can be answered once, and only by whoever holds its random state.
  const pending = await tx(async (q) => {
    const row = await lock(q);
    if (!row.pending) return;
    const saved = JSON.parse(decrypt(row.pending)) as Pending;
    if (!safeEqual(params.get("state") ?? "", saved.state)) return;
    await q(`update chatgpt set pending = null, state_hash = null`);
    return saved;
  });
  if (!pending || Date.now() - pending.created > PENDING_MINUTES * 60_000) return { result: "expired", back: pending?.back };
  const { back } = pending;
  try {
    if (params.get("error")) return { result: params.get("error") === "access_denied" ? "denied" : "failed", back };
    const code = params.get("code"), issued = params.get("client_id");
    const isNew = pending.client === NEW_CLIENT;
    if (!code || (isNew ? !issued || issued === NEW_CLIENT : issued && issued !== pending.client)) return { result: "failed", back };
    const client = isNew ? issued! : pending.client;

    const { ok, data } = await tokenRequest({ grant_type: "authorization_code", client_id: client, code, code_verifier: pending.verifier, redirect_uri: pending.redirect });
    if (!ok || !data.id_token) return { result: "failed", back };
    const { payload } = await jwtVerify(data.id_token, await signingKeys(), { issuer: AUTH, audience: client });
    if (!payload.sub || !safeEqual(String(payload.nonce ?? ""), pending.nonce)) return { result: "failed", back };

    const allowed = String(data.scope ?? "").split(" ").includes(PLAN_SCOPE) && data.access_token && data.refresh_token;
    return await tx(async (q) => {
      const row = await lock(q);
      if (!isNew && row.sub && row.sub !== payload.sub) return { result: "other-account" as const, back };
      await q(`update chatgpt set client_id = $1, sub = $2, email = $3, tokens = $4, expires_at = $5`, [
        client, payload.sub, typeof payload.email === "string" ? payload.email : null,
        allowed ? encrypt(JSON.stringify({ access: data.access_token, refresh: data.refresh_token, id: data.id_token } satisfies Tokens)) : null,
        allowed ? expiry(data.expires_in) : null,
      ]);
      return { result: allowed ? "ok" as const : "no-plan" as const, back };
    });
  } catch (error) {
    console.error("[chatgpt] sign-in failed:", (error as Error).name, (error as any).code ?? "");
    return { result: "failed", back };
  }
}

/** Forgets the session here and asks OpenAI to end it. Returns whether OpenAI confirmed. */
export async function signOut() {
  const row = await tx(async (q) => {
    const current = await lock(q);
    // The client and host ids stay, so signing in again reuses this registration.
    await q(`update chatgpt set tokens = null, expires_at = null, pending = null, state_hash = null`);
    return current;
  });
  if (!row.tokens) return true;
  const { refresh } = JSON.parse(decrypt(row.tokens)) as Tokens;
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const { revocation_endpoint } = await discovery();
      const response = await fetch(revocation_endpoint, { method: "POST", body: new URLSearchParams({ token: refresh, token_type_hint: "refresh_token", client_id: row.client_id! }), signal: AbortSignal.timeout(10_000) });
      if (response.ok) return true;
      if (response.status < 500) return false;
    } catch {}
    await pause(500 * 2 ** attempt);
  }
  return false;
}

/* ---------- Tokens ---------- */

const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
const expiry = (seconds: unknown) => new Date(Date.now() + (Number(seconds) || 3600) * 1000).toISOString();

async function discovery(): Promise<{ jwks_uri: string; revocation_endpoint: string }> {
  const response = await fetch(`${AUTH}/.well-known/openid-configuration`, { signal: AbortSignal.timeout(10_000) });
  if (!response.ok) throw new Error("OpenAI's sign-in settings are unavailable");
  return response.json();
}
let keys: ReturnType<typeof createRemoteJWKSet> | undefined;
const signingKeys = async () => (keys ??= createRemoteJWKSet(new URL((await discovery()).jwks_uri)));

async function tokenRequest(fields: Record<string, string>) {
  const response = await fetch(`${AUTH}/api/accounts/oauth/token`, { method: "POST", body: new URLSearchParams({ ...fields, resource: RESOURCE }), signal: AbortSignal.timeout(15_000) });
  return { ok: response.ok, data: await response.json().catch(() => ({})) };
}

const ENDED = new Set(["invalid_grant", "invalid_refresh_token", "token_expired", "refresh_token_expired", "refresh_token_invalidated", "refresh_token_reused"]);
const signInAgain = () => new UserError("Your ChatGPT sign-in has ended. Sign in again in Settings.", 502);

async function accessToken() {
  // Refresh tokens work once, so the row stays locked until the new one is saved.
  const outcome = await tx(async (q): Promise<string | "ended" | "unavailable"> => {
    const row = await lock(q);
    if (!row?.tokens) return "ended";
    const tokens = JSON.parse(decrypt(row.tokens)) as Tokens;
    const left = new Date(row.expires_at!).getTime() - Date.now();
    if (left > 5 * 60_000) return `token:${tokens.access}`;

    const { ok, data } = await tokenRequest({ grant_type: "refresh_token", client_id: row.client_id!, refresh_token: tokens.refresh }).catch(() => ({ ok: false, data: {} as any }));
    if (ok && data.access_token) {
      await q(`update chatgpt set tokens = $1, expires_at = $2`, [
        encrypt(JSON.stringify({ access: data.access_token, refresh: data.refresh_token ?? tokens.refresh, id: data.id_token ?? tokens.id } satisfies Tokens)), expiry(data.expires_in)]);
      return `token:${data.access_token}`;
    }
    if (ENDED.has(data.error?.code ?? data.error)) {
      await q(`update chatgpt set tokens = null, expires_at = null`);
      return "ended";
    }
    return left > 30_000 ? `token:${tokens.access}` : "unavailable";
  });
  if (outcome === "ended") throw signInAgain();
  if (outcome === "unavailable") throw new UserError("Couldn't renew your ChatGPT sign-in just now. Try again in a minute.", 502);
  return outcome.slice("token:".length);
}

/* ---------- Using the plan ---------- */

function planError(status: number, code = "", detail = "") {
  if (code === "subscription_sharing_usage_limit_exceeded") return new UserError("You've reached a usage limit on your ChatGPT plan. Check ChatGPT's settings under Usage, or switch to another model in Settings.", 502);
  if (code === "subscription_sharing_user_not_eligible") return new UserError("Your ChatGPT account or workspace doesn't allow plan use in other apps. Pick another provider in Settings.", 502);
  if (status === 401) return new UserError("OpenAI didn't accept your ChatGPT sign-in. Sign in again in Settings.", 502);
  if (status === 403) return new UserError("OpenAI blocked this request. Plan use may be limited in your region or workspace.", 502);
  if (status === 429) return new UserError("ChatGPT is limiting requests. Wait a minute and try again.", 502);
  if (status >= 500) return new UserError("ChatGPT plan access is temporarily unavailable. Try again in a few minutes.", 502);
  return new UserError(`ChatGPT couldn't answer: ${detail.slice(0, 300) || code || `error ${status}`}`, 502);
}
async function readError(response: Response) {
  const body: any = await response.json().catch(() => ({}));
  return planError(response.status, body.error?.code ?? "", body.error?.message ?? (typeof body.detail === "string" ? body.detail : ""));
}

export async function planModels(): Promise<string[]> {
  const response = await fetch(`${API}/models`, { headers: { Authorization: `Bearer ${await accessToken()}` }, signal: AbortSignal.timeout(20_000) });
  if (!response.ok) throw await readError(response);
  const { models = [] } = await response.json();
  return models.filter((m: any) => m.visibility === "list").map((m: any) => m.slug);
}

/** Streams a reply. With `search`, ChatGPT may search the web, and each page it cites is passed on. It only counts as complete once OpenAI says so. */
export async function* planReply(model: string, instructions: string, input: { role: "user" | "assistant"; content: string }[], signal: AbortSignal, search?: (page: { url: string; title?: string }) => void): AsyncGenerator<string> {
  let response: Response;
  for (let attempt = 0; ; attempt++) {
    response = await fetch(`${API}/responses`, {
      method: "POST", signal,
      headers: { Authorization: `Bearer ${await accessToken()}`, "Content-Type": "application/json" },
      // The plan route requires exactly this: nothing stored, always streamed, no output cap. Web search is one of the few tools it allows.
      body: JSON.stringify({ model, instructions, input, store: false, stream: true, ...(search ? { tools: [{ type: "web_search" }] } : {}) }),
    });
    if (response.status !== 503 || attempt === 2) break;
    await response.body?.cancel();
    await pause(1000 * 2 ** attempt);
  }
  if (!response.ok || !response.body) throw await readError(response);

  const decoder = new TextDecoder();
  let buffer = "";
  for await (const chunk of response.body as unknown as AsyncIterable<Uint8Array>) {
    buffer += decoder.decode(chunk, { stream: true });
    const lines = buffer.split(/\r?\n/);
    buffer = lines.pop()!;
    for (const line of lines) {
      if (!line.startsWith("data:") || line.includes("[DONE]")) continue;
      const event = JSON.parse(line.slice(5));
      if (event.type === "response.output_text.delta") yield event.delta;
      else if (event.type === "response.output_text.annotation.added" && event.annotation?.type === "url_citation") search?.(event.annotation);
      else if (event.type === "response.completed") return;
      else if (event.type === "response.failed" || event.type === "error") {
        const error = event.response?.error ?? event.error ?? event;
        throw planError(400, error.code ?? "", error.message ?? "");
      } else if (event.type === "response.incomplete") throw new UserError("ChatGPT stopped before finishing. Try again.", 502);
    }
  }
  throw new UserError("The connection to ChatGPT was cut off. Try again.", 502);
}
