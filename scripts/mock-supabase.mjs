// A stand-in for Supabase's login service, so accounts can be tried and tested without a project.
// Start the app with SUPABASE_URL=http://localhost:4010/supabase and SUPABASE_PUBLISHABLE_KEY=mock
// Emails aren't sent: read the links at http://localhost:4010/outbox
import { createHash, randomUUID } from "node:crypto";

const users = new Map(), codes = new Map(), links = new Map(), tokens = new Map();
const state = { confirm: false, outbox: [] };
const json = (response, body, status = 200) => { response.statusCode = status; response.setHeader("Content-Type", "application/json"); response.end(JSON.stringify(body)); return true; };
const fail = (response, code, status = 400) => json(response, { code: status, error_code: code, msg: code }, status);
const shown = (user) => ({ id: user.id, email: user.email });
const session = (user) => { const token = randomUUID(); tokens.set(token, user); return { access_token: token, refresh_token: randomUUID(), user: shown(user) }; };
function mail(user, type, redirect, body) {
  if (!body.code_challenge || body.code_challenge_method !== "s256") throw new Error("PKCE is required");
  const token = randomUUID();
  links.set(token, { user, type, redirect, challenge: body.code_challenge });
  state.outbox.push({ to: user.email, type, link: `http://localhost:4010/supabase/auth/v1/verify?token=${token}` });
}

export async function supabase(request, response, raw) {
  const url = new URL(request.url, "http://localhost:4010");
  if (url.pathname === "/outbox") { if (raw) Object.assign(state, JSON.parse(raw)); return json(response, { ...state, users: [...users.values()].map(shown) }); }
  if (!url.pathname.startsWith("/supabase/auth/v1/")) return false;
  const path = url.pathname.slice("/supabase/auth/v1/".length), body = raw ? JSON.parse(raw) : {}, redirect = url.searchParams.get("redirect_to");
  if (path === "verify") {
    const link = links.get(url.searchParams.get("token")); links.delete(url.searchParams.get("token"));
    const back = new URL(link?.redirect ?? "http://localhost:3100/");
    if (!link) back.searchParams.set("error", "access_denied");
    else { link.user.confirmed = true; const code = randomUUID(); codes.set(code, link); back.searchParams.set("code", code); }
    response.statusCode = 303; response.setHeader("Location", back.href); response.end(); return true;
  }
  if (request.headers.apikey !== "mock") return fail(response, "no_authorization", 401);
  const email = body.email?.toLowerCase(), user = users.get(email);
  if (path === "signup") {
    if (body.password === "password1234") return fail(response, "weak_password", 422);
    if (user) return state.confirm ? json(response, { id: randomUUID(), email }) : fail(response, "user_already_exists", 422);
    const created = { id: randomUUID(), email, password: body.password, confirmed: !state.confirm };
    users.set(email, created);
    if (!state.confirm) return json(response, session(created));
    mail(created, "signup", redirect, body);
    return json(response, shown(created));
  }
  if (path === "token" && url.searchParams.get("grant_type") === "password") {
    if (!user || user.password !== body.password) return fail(response, "invalid_credentials");
    return user.confirmed ? json(response, session(user)) : fail(response, "email_not_confirmed");
  }
  if (path === "token" && url.searchParams.get("grant_type") === "pkce") {
    const saved = codes.get(body.auth_code); codes.delete(body.auth_code);
    if (!saved || createHash("sha256").update(body.code_verifier).digest("base64url") !== saved.challenge) return fail(response, "bad_code_verifier");
    return json(response, session(saved.user));
  }
  if (path === "recover") { if (user) mail(user, "recovery", redirect, body); return json(response, {}); }
  if (path === "user" && request.method === "PUT") {
    const owner = tokens.get((request.headers.authorization ?? "").replace("Bearer ", ""));
    if (!owner) return fail(response, "bad_jwt", 401);
    if (owner.password === body.password) return fail(response, "same_password", 422);
    owner.password = body.password;
    return json(response, shown(owner));
  }
  return fail(response, "not_found", 404);
}
