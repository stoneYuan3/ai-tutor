// Opens the app to other devices on your Wi-Fi. Needs accounts or a password, since it holds API keys.
import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { networkInterfaces } from "node:os";

for (const file of [".env.local", ".env"]) if (existsSync(file)) process.loadEnvFile(file);
if (!process.env.APP_PASSWORD && !process.env.SUPABASE_URL) {
  console.error("\nAdd a password first: create a file called .env.local containing\n\n  APP_PASSWORD=something-long-and-private\n");
  process.exit(1);
}
const next = (...args) => new Promise((resolve) => spawn(process.execPath, ["node_modules/next/dist/bin/next", ...args], { stdio: "inherit" }).on("exit", (code) => resolve(code ?? 1)));
if (await next("build")) process.exit(1);
const port = process.env.PORT || "3000";
const addresses = Object.values(networkInterfaces()).flat().filter((a) => a.family === "IPv4" && !a.internal).map((a) => `http://${a.address}:${port}`);
console.log(`\nOn your phone, open:\n  ${addresses.join("\n  ")}\n`);
process.exit(await next("start", "-H", "0.0.0.0", "-p", port));
