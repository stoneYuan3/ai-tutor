import { z } from "zod";
import { decrypt } from "@/lib/crypto";
import { query } from "@/lib/db";
import { UserError } from "@/lib/errors";
import { ownAddress, provider, type ProviderId } from "@/lib/providers";

const body = z.object({ provider: z.string(), baseUrl: z.string().trim().max(500).default(""), apiKey: z.string().trim().max(1000).default("") });

/** Fills in the saved key when the form left it blank. */
export async function resolveConnection(json: unknown) {
  const input = body.parse(json);
  const info = provider(input.provider);
  if (!info) throw new UserError("Pick a provider from the list.");
  const baseUrl = ownAddress(info.id) ? input.baseUrl.replace(/\/+$/, "") || info.baseUrl : info.baseUrl;
  if (!URL.canParse(baseUrl) || !/^https?:/.test(baseUrl)) throw new UserError("Enter the address of the service, starting with https://");
  const [saved] = await query(`select base_url, api_key from connections where provider = $1`, [info.id]);
  // A saved key is only ever sent back to the address it was saved for.
  const reuse = saved?.api_key && new URL(saved.base_url || info.baseUrl).origin === new URL(baseUrl).origin;
  const apiKey = input.apiKey || (reuse ? decrypt(saved.api_key) : undefined);
  if (info.key === "required" && !apiKey) throw new UserError("Paste your API key.");
  return { provider: info.id as ProviderId, baseUrl, apiKey };
}
