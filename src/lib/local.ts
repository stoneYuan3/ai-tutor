/** Whether a Host header names this computer itself. */
export const isLocalHost = (host: string) => /^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/.test(host) && !process.env.VERCEL;
