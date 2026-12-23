// A stand-in for "Sign in with ChatGPT", strict about the rules in OpenAI's documentation.
// Start the app with CHATGPT_AUTH_URL=http://localhost:4010/auth and CHATGPT_API_URL=http://localhost:4010/chatgpt
import { createHash, randomUUID } from "node:crypto";
import { exportJWK, generateKeyPair, SignJWT } from "jose";

const AUTH = "http://localhost:4010/auth", RESOURCE = "https://api.openai.com/v1";
const { publicKey, privateKey } = await generateKeyPair("RS256");
const jwk = { ...(await exportJWK(publicKey)), kid: "mock", alg: "RS256", use: "sig" };
const codes = new Map(), refreshTokens = new Map(), accessTokens = new Set();
// Tests change these through POST /mock.
const state = { user: "sam", mode: "ok", expires: 3600, log: [] };

const json = (response, body, status = 200) => { response.statusCode = status; response.setHeader("Content-Type", "application/json"); response.end(JSON.stringify(body)); return true; };
const must = (ok, message) => { if (!ok) throw new Error(message); };

async function issue(client, user, nonce) {
  const access = `at-${randomUUID()}`, refresh = `rt-${randomUUID()}`;
  accessTokens.add(access); refreshTokens.set(refresh, { client, user });
  const id = await new SignJWT({ email: `${user}@example.com`, ...(nonce && { nonce: state.mode === "bad-nonce" ? "wrong" : nonce }) }).setProtectedHeader({ alg: "RS256", kid: "mock" }).setIssuer(AUTH).setAudience(client).setSubject(`user-${user}`).setIssuedAt().setExpirationTime("1h").sign(privateKey);
  return { access_token: access, refresh_token: refresh, id_token: id, token_type: "Bearer", expires_in: state.expires, scope: `openid profile email offline_access resource.invoke${state.mode === "no-plan" ? "" : " chatgpt.tokens.use.direct"}` };
}

export async function chatgpt(request, response, raw, answer) {
  const url = new URL(request.url, "http://localhost:4010"), form = new URLSearchParams(raw);
  try {
    if (url.pathname === "/mock") { Object.assign(state, raw ? JSON.parse(raw) : {}); return json(response, { ...state, refreshTokens: refreshTokens.size }); }
    if (url.pathname === "/auth/.well-known/openid-configuration") return json(response, { issuer: AUTH, jwks_uri: `${AUTH}/jwks`, revocation_endpoint: `${AUTH}/revoke` });
    if (url.pathname === "/auth/jwks") return json(response, { keys: [jwk] });
    if (url.pathname === "/auth/revoke") { must(form.get("token_type_hint") === "refresh_token" && form.get("client_id"), "bad revoke"); refreshTokens.delete(form.get("token")); state.log.push("revoked"); response.end(); return true; }
    if (url.pathname === "/auth/api/accounts/authorize") {
      const q = Object.fromEntries(url.searchParams), fresh = q.client_id === "dynamic_agent_client";
      must(/^http:\/\/127\.0\.0\.1:\d+\/auth\/callback$/.test(q.redirect_uri), "redirect_uri must be a 127.0.0.1 loopback");
      must(q.ext_agent_host_id && q.response_type === "code" && q.code_challenge_method === "S256" && q.code_challenge && q.state && q.nonce && q.resource === RESOURCE, "missing parameter");
      must(q.scope === "openid profile email offline_access resource.invoke chatgpt.tokens.use.direct", "wrong scope");
      must(fresh ? q.agent_name_hint && !q.id_token_hint : !q.agent_name_hint, "agent_name_hint only on first registration");
      state.log.push(fresh ? "register" : `return${q.id_token_hint ? "+hint" : ""}`);
      const back = new URL(q.redirect_uri);
      back.searchParams.set("state", q.state);
      if (state.mode === "deny") back.searchParams.set("error", "access_denied");
      else {
        const code = randomUUID(), client = fresh ? `oaiapp_${randomUUID()}` : q.client_id;
        codes.set(code, { ...q, client, user: state.user });
        back.searchParams.set("code", code);
        if (fresh) back.searchParams.set("client_id", client);
      }
      response.statusCode = 302; response.setHeader("Location", back.href); response.end(); return true;
    }
    if (url.pathname === "/auth/api/accounts/oauth/token") {
      must(form.get("resource") === RESOURCE, "missing resource");
      if (form.get("grant_type") === "authorization_code") {
        const saved = codes.get(form.get("code")); codes.delete(form.get("code"));
        if (!saved || saved.client !== form.get("client_id") || saved.redirect_uri !== form.get("redirect_uri") || createHash("sha256").update(form.get("code_verifier")).digest("base64url") !== saved.code_challenge) return json(response, { error: "invalid_grant" }, 400);
        return json(response, await issue(saved.client, saved.user, saved.nonce));
      }
      const saved = refreshTokens.get(form.get("refresh_token"));
      if (!saved || saved.client !== form.get("client_id")) { state.log.push("refresh-reused"); return json(response, { error: "refresh_token_reused" }, 400); }
      refreshTokens.delete(form.get("refresh_token")); state.log.push("refreshed");
      return json(response, await issue(saved.client, saved.user));
    }
    if (!url.pathname.startsWith("/chatgpt/")) return false;

    if (!accessTokens.has((request.headers.authorization ?? "").replace("Bearer ", ""))) return json(response, { detail: "Unauthorized" }, 401);
    if (url.pathname === "/chatgpt/models") return json(response, { models: [{ slug: "gpt-mock-large", display_name: "Large", visibility: "list" }, { slug: "gpt-hidden", display_name: "Hidden", visibility: "hide" }] });
    const body = JSON.parse(raw), extra = Object.keys(body).filter((k) => !["model", "instructions", "input", "store", "stream"].includes(k) && !(k === "tools" && JSON.stringify(body.tools) === '[{"type":"web_search"}]'));
    if (body.store !== false || body.stream !== true || extra.length || !Array.isArray(body.input) || body.input.some((m) => m.role === "system")) return json(response, { error: { code: "subscription_sharing_unsupported_capability", message: `Unsupported: ${extra}` } }, 400);
    if (state.mode === "busy-once") { state.mode = "ok"; return json(response, { error: { code: "subscription_sharing_usage_unavailable" } }, 503); }
    const reply = await answer([{ role: "system", content: body.instructions }, ...body.input], body.model);
    response.setHeader("Content-Type", "text/event-stream");
    const event = (data) => response.write(`event: ${data.type}\ndata: ${JSON.stringify(data)}\n\n`);
    event({ type: "response.created", response: {} });
    if (state.mode === "limit") { event({ type: "response.failed", response: { error: { code: "subscription_sharing_usage_limit_exceeded", message: "limit" } } }); response.end(); return true; }
    for (const word of reply.match(/\S+\s*/g)) { event({ type: "response.output_text.delta", delta: word }); await new Promise((r) => setTimeout(r, 2)); }
    if (body.tools && reply.includes("my own search")) event({ type: "response.output_text.annotation.added", annotation: { type: "url_citation", url: "https://example.com/prisma-9", title: "Prisma 9.1 release notes" } });
    if (state.mode !== "cut") event({ type: "response.completed", response: {} });
    response.end(); return true;
  } catch (error) { state.log.push(`REJECTED ${error.message}`); return json(response, { error: "invalid_request", error_description: error.message }, 400); }
}
