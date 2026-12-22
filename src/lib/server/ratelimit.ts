import "server-only";
import { Ratelimit } from "@upstash/ratelimit";
import { getRedis } from "./cache";

const limiters = new Map<string, Ratelimit>();

/** Fixed-window counters in this instance's memory. Weaker than the shared store, but always available. */
const windows = new Map<string, { n: number; reset: number }>();
export function limitLocal(bucket: string, id: string, max: number, windowMs = 60_000, now = Date.now()) {
  const key = `${bucket}:${id}`;
  const w = windows.get(key);
  if (!w || w.reset <= now) {
    if (windows.size > 5000) for (const [k, v] of windows) if (v.reset <= now) windows.delete(k);
    if (windows.size > 20_000) windows.clear();
    windows.set(key, { n: 1, reset: now + windowMs });
    return { success: true };
  }
  w.n++;
  return { success: w.n <= max };
}

/**
 * Sliding window in Redis. If Redis is missing or failing, the in-memory window takes over, so an outage there neither
 * blocks sign-in and saving nor leaves them unlimited.
 */
export async function limit(bucket: string, id: string, max: number, per: "1 m" | "1 d" = "1 m") {
  const fallback = () => limitLocal(bucket, id, max, per === "1 d" ? 864e5 : 60_000);
  const redis = getRedis();
  if (!redis) return fallback();
  let rl = limiters.get(bucket);
  if (!rl) {
    rl = new Ratelimit({ redis, limiter: Ratelimit.slidingWindow(max, per), prefix: `dls:rl:${bucket}`, timeout: 2000 });
    limiters.set(bucket, rl);
  }
  try {
    const r = await rl.limit(id);
    // When Redis is too slow this library answers "allowed" instead of failing. That must not switch the limit off.
    if (r.reason !== "timeout") return r;
    console.warn("[ratelimit] store timed out, using local window");
    return fallback();
  } catch (e) {
    console.warn("[ratelimit] store unavailable, using local window", (e as Error).message);
    return fallback();
  }
}

export async function clientFingerprint(req: Request) {
  return fingerprintFromHeaders(req.headers);
}

export async function fingerprintFromHeaders(h: Headers) {
  const ip = h.get("x-forwarded-for")?.split(",")[0]?.trim() || h.get("x-real-ip") || "local";
  const ua = h.get("user-agent") ?? "";
  const salt = process.env.FINGERPRINT_SALT ?? "dls";
  const digest = async (s: string) => Buffer.from(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s))).toString("hex").slice(0, 32);
  // `network` leaves the browser out, so changing it does not make one person look like several (used for reports).
  return { ip, hash: await digest(`${ip}|${ua}|${salt}`), network: await digest(`${ip}|${salt}`) };
}
