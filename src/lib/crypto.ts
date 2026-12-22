import { createCipheriv, createDecipheriv, createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { dataDir } from "./db";

function secret() {
  if (process.env.APP_SECRET) return process.env.APP_SECRET;
  if (process.env.DATABASE_URL) throw new Error("Set APP_SECRET. It encrypts your saved API keys.");
  const file = path.join(dataDir(), "secret.key");
  if (!existsSync(file)) {
    mkdirSync(dataDir(), { recursive: true });
    writeFileSync(file, randomBytes(32).toString("hex"), { mode: 0o600, flag: "wx" });
  }
  return readFileSync(file, "utf8").trim();
}

const key = () => createHash("sha256").update(secret()).digest();

export function encrypt(text: string) {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key(), iv);
  const body = Buffer.concat([cipher.update(text, "utf8"), cipher.final()]);
  return [iv, cipher.getAuthTag(), body].map((b) => b.toString("base64url")).join(".");
}

export function decrypt(value: string) {
  const [iv, tag, body] = value.split(".").map((p) => Buffer.from(p, "base64url"));
  const decipher = createDecipheriv("aes-256-gcm", key(), iv);
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(body), decipher.final()]).toString("utf8");
}

export function safeEqual(a: string, b: string) {
  const hash = (s: string) => createHash("sha256").update(s).digest();
  return timingSafeEqual(hash(a), hash(b));
}

const SESSION_DAYS = 90;
const sign = (value: string) =>
  createHmac("sha256", `${process.env.APP_PASSWORD}:${process.env.APP_SECRET ?? ""}`).update(value).digest("base64url");

export const sessionSeconds = SESSION_DAYS * 86400;
export function createSession() {
  const expires = String(Date.now() + sessionSeconds * 1000);
  return `${expires}.${sign(expires)}`;
}
export function validSession(token?: string) {
  const [expires, mac] = (token ?? "").split(".");
  return !!mac && safeEqual(mac, sign(expires)) && Number(expires) > Date.now();
}
