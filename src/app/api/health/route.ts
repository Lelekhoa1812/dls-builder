import { query } from "@/lib/server/db";
import { getRedis } from "@/lib/server/cache";
import { bucketUrl } from "@/lib/server/media";

export const dynamic = "force-dynamic";

/** Public status: up or down and how long it took. The reason for a failure goes to the server log only. */
async function check(name: string, run: () => Promise<unknown>) {
  const t0 = Date.now();
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    await Promise.race([run(), new Promise((_, reject) => (timer = setTimeout(() => reject(new Error("timed out")), 5000)))]);
    return { ok: true, ms: Date.now() - t0 };
  } catch (e) {
    console.error("health check failed", { name, message: e instanceof Error ? e.message : String(e) });
    return { ok: false, ms: Date.now() - t0 };
  } finally {
    clearTimeout(timer);
  }
}

export async function GET() {
  const [postgres, redis, objectStorage] = await Promise.all([
    check("postgres", () => query("select 1")),
    check("redis", async () => {
      const r = getRedis();
      if (!r) throw new Error("not configured");
      await r.ping();
    }),
    check("objectStorage", async () => {
      const url = bucketUrl("health.txt");
      if (!url) throw new Error("not configured");
      const res = await fetch(url, { cache: "no-store", signal: AbortSignal.timeout(5000) });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
    }),
  ]);
  const checks = { postgres, redis, objectStorage };
  // Redis and storage have fallbacks, so only a database failure means the site is down.
  const ok = postgres.ok && redis.ok && objectStorage.ok;
  return Response.json({ ok, checks }, { status: postgres.ok ? 200 : 503, headers: { "Cache-Control": "no-store" } });
}
