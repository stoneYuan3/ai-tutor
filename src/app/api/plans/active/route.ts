import { query } from "@/lib/db";
import { route } from "@/lib/errors";

export const DELETE = route(async () => { await query(`update plans set status = 'ended' where status = 'active'`); });
