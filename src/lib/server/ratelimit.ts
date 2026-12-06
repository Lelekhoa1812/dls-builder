import "server-only";
import { Ratelimit } from "@upstash/ratelimit";
import { getRedis } from "./cache";

const limiters = new Map<string, Ratelimit>();

export async function limit(bucket: string, id: string, perMinute: number) {
  const redis = getRedis();
  if (!redis) return { success: true };
  let rl = limiters.get(bucket);
  if (!rl) {
    rl = new Ratelimit({ redis, limiter: Ratelimit.slidingWindow(perMinute, "1 m"), prefix: `dls:rl:${bucket}` });
    limiters.set(bucket, rl);
  }
  return rl.limit(id);
}

export async function clientFingerprint(req: Request) {
  const ip = req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || req.headers.get("x-real-ip") || "local";
  const ua = req.headers.get("user-agent") ?? "";
  const data = new TextEncoder().encode(`${ip}|${ua}|${process.env.FINGERPRINT_SALT ?? "dls"}`);
  const hash = await crypto.subtle.digest("SHA-256", data);
  return { ip, hash: Buffer.from(hash).toString("hex").slice(0, 32) };
}
