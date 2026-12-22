import "server-only";
import { Redis } from "@upstash/redis";
import { unstable_rethrow } from "next/navigation";
import { after } from "next/server";

const DATA_VERSION = process.env.DATA_VERSION ?? "v3";
let redis: Redis | null | undefined;
let pageRedis: Redis | null | undefined;

export function getRedis(): Redis | null {
  if (redis !== undefined) return redis;
  const url = process.env.UPSTASH_REDIS_REST_URL;
  const token = process.env.UPSTASH_REDIS_REST_TOKEN;
  redis = url && token ? new Redis({ url, token, automaticDeserialization: true }) : null;
  return redis;
}

/**
 * For cached reads only. The client's usual "no-store" makes Next build every page that touches it from scratch on each
 * visit; "default" lets the page's own `revalidate` decide. Counters and health checks must keep using getRedis().
 */
function getCacheRedis(): Redis | null {
  if (pageRedis !== undefined) return pageRedis;
  const url = process.env.UPSTASH_REDIS_REST_URL;
  const token = process.env.UPSTASH_REDIS_REST_TOKEN;
  pageRedis = url && token ? new Redis({ url, token, automaticDeserialization: true, cache: "default" }) : null;
  return pageRedis;
}

/* L1: per-instance memory. Warm serverless instances answer repeat reads in microseconds. */
const L1_MAX = 500;
const l1 = new Map<string, { v: unknown; exp: number }>();
function l1Get<T>(k: string): T | undefined {
  const hit = l1.get(k);
  if (!hit) return undefined;
  if (hit.exp < Date.now()) {
    l1.delete(k);
    return undefined;
  }
  l1.delete(k); // refresh LRU position
  l1.set(k, hit);
  return hit.v as T;
}
function l1Set(k: string, v: unknown, ttlSeconds: number) {
  if (l1.size >= L1_MAX) l1.delete(l1.keys().next().value as string);
  l1.set(k, { v, exp: Date.now() + Math.min(ttlSeconds, 600) * 1000 });
}

/** Runs after the response is sent when inside a request; inline otherwise (scripts, build). */
function background(task: () => Promise<unknown>) {
  try {
    after(task);
  } catch {
    void task().catch(() => {});
  }
}

export type CacheTier = "memory" | "shared";

/**
 * Read-through cache.
 * - "memory": L1 only. For cheap, indexed queries where a Redis round trip would cost more than Postgres.
 * - "shared": L1 then Upstash Redis. For expensive aggregates worth sharing across instances.
 * Cache failures never break a request: we fall back to the loader.
 */
export async function cached<T>(key: string, ttlSeconds: number, loader: () => Promise<T>, tier: CacheTier = "memory"): Promise<T> {
  const k = `dls:${DATA_VERSION}:${key}`;
  const local = l1Get<T>(k);
  if (local !== undefined) return local;
  // Concurrent misses for one key share a single load instead of all hitting the database.
  const running = inflight.get(k) as Promise<T> | undefined;
  if (running) return running;
  const p = load(k, ttlSeconds, loader, tier).finally(() => inflight.delete(k));
  inflight.set(k, p);
  return p;
}

const inflight = new Map<string, Promise<unknown>>();

async function load<T>(k: string, ttlSeconds: number, loader: () => Promise<T>, tier: CacheTier): Promise<T> {
  const r = tier === "shared" ? getCacheRedis() : null;
  if (r) {
    try {
      const hit = await r.get<T>(k);
      if (hit !== null && hit !== undefined) {
        l1Set(k, hit, ttlSeconds);
        return hit;
      }
    } catch (e) {
      unstable_rethrow(e);
      console.warn("[cache] read failed", (e as Error).message);
    }
  }

  const value = await loader();
  l1Set(k, value, ttlSeconds);
  if (r) background(() => r.set(k, value, { ex: ttlSeconds }).catch((e) => console.warn("[cache] write failed", (e as Error).message)));
  return value;
}
