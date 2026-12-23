import { z } from "zod";
/** A time zone name this server knows, such as "America/Vancouver". */
export const timezone = z.string().refine((tz) => { try { new Intl.DateTimeFormat("en", { timeZone: tz }); return true; } catch { return false; } });
