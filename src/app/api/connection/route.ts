import { z } from "zod";
import { testConnection } from "@/lib/ai";
import { encrypt } from "@/lib/crypto";
import { query } from "@/lib/db";
import { route, UserError } from "@/lib/errors";
import { resolveConnection } from "./resolve";

export const maxDuration = 90;
/** Tries the model for real, then saves it and makes it the active one. */
export const POST = route(async (request) => {
  const json = await request.json();
  const { model } = z.object({ model: z.string().trim().max(200) }).parse(json);
  if (!model) throw new UserError("Choose a model.");
  const connection = { ...(await resolveConnection(json)), model };
  await testConnection(connection);
  await query(`insert into connections (provider, base_url, model, api_key) values ($1,$2,$3,$4)
    on conflict (user_id, provider) do update set base_url = excluded.base_url, model = excluded.model, api_key = excluded.api_key, updated_at = now()`,
    [connection.provider, connection.baseUrl, model, connection.apiKey ? encrypt(connection.apiKey) : null]);
  await query(`update settings set active_provider = $1`, [connection.provider]);
});
export const DELETE = route(async (request) => {
  const { provider } = z.object({ provider: z.string() }).parse(await request.json());
  await query(`delete from connections where provider = $1`, [provider]);
  await query(`update settings set active_provider = (select provider from connections order by updated_at desc limit 1) where active_provider = $1`, [provider]);
});
