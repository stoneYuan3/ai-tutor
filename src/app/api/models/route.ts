import { z } from "zod";
import { listModels, savedConnections } from "@/lib/ai";
import { currentUser } from "@/lib/context";
import { query } from "@/lib/db";
import { route, UserError } from "@/lib/errors";
import { provider } from "@/lib/providers";

// Providers list everything they sell; these can't hold a conversation.
const NOT_CHAT = /embed|whisper|tts|speech|audio|realtime|transcri|image|dall-e|sora|veo|imagen|moderation|rerank|guard|babbage|davinci|aqa/i;
const cache = globalThis as unknown as { __models?: Map<string, { at: number; models: string[] }> };

/** Every model your connected providers offer. */
export const GET = route(async () => {
  const user = await currentUser();
  const known = (cache.__models ??= new Map());
  const groups = await Promise.all((await savedConnections()).map(async (c) => {
    const key = `${user} ${c.provider} ${c.baseUrl}`;
    let models = known.get(key);
    if (!models || Date.now() - models.at > 10 * 60_000) {
      const found = await listModels(c).then((all) => all.filter((m) => !NOT_CHAT.test(m)), () => undefined);
      if (found) known.set(key, (models = { at: Date.now(), models: found }));
    }
    const list = models?.models ?? [];
    return { provider: c.provider, label: provider(c.provider)!.label, models: list.includes(c.model) ? list : [c.model, ...list], complete: !!models };
  }));
  return { groups };
});

/** Switches the model used everywhere in the app. */
export const PATCH = route(async (request) => {
  const body = z.object({ provider: z.string(), model: z.string().trim().min(1).max(200) }).parse(await request.json());
  const [row] = await query(`update connections set model = $2, updated_at = now() where provider = $1 returning provider`, [body.provider, body.model]);
  if (!row) throw new UserError("Connect that provider in Settings first.");
  await query(`update settings set active_provider = $1`, [body.provider]);
});
