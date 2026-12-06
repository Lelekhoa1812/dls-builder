import "server-only";
import { Redis } from "@upstash/redis";
import { unstable_rethrow } from "next/navigation";

const DATA_VERSION = process.env.DATA_VERSION ?? "v2";
let redis: Redis | null | undefined;

export function getRedis(): Redis | null {
  if (redis !== undefined) return redis;
  const url = process.env.UPSTASH_REDIS_REST_URL;
  const token = process.env.UPSTASH_REDIS_REST_TOKEN;
  redis = url && token ? new Redis({ url, token, automaticDeserialization: true }) : null;
  return redis;
}

/**
 * Read-through cache. Redis failures never break a request: we fall back to the loader.
 * Keys are namespaced by DATA_VERSION so a re-seed can invalidate everything at once.
 */
export async function cached<T>(key: string, ttlSeconds: number, loader: () => Promise<T>): Promise<T> {
  const r = getRedis();
  const k = `dls:${DATA_VERSION}:${key}`;
  if (r) {
    try {
      const hit = await r.get<T>(k);
      if (hit !== null && hit !== undefined) return hit;
    } catch (e) {
      unstable_rethrow(e); // let Next.js see dynamic-rendering signals
      console.warn("[cache] read failed", (e as Error).message);
    }
  }
  const value = await loader();
  if (r) {
    try {
      await r.set(k, value, { ex: ttlSeconds });
    } catch (e) {
      unstable_rethrow(e);
      console.warn("[cache] write failed", (e as Error).message);
    }
  }
  return value;
}
