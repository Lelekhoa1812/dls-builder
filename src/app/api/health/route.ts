import { query } from "@/lib/server/db";
import { getRedis } from "@/lib/server/cache";
import { bucketUrl } from "@/lib/server/media";

export const dynamic = "force-dynamic";

export async function GET() {
  const t0 = Date.now();
  const checks: Record<string, { ok: boolean; ms?: number; detail?: string }> = {};
  try {
    const r = await query<{ n: number }>("select count(*)::int n from players");
    checks.postgres = { ok: true, ms: Date.now() - t0, detail: `${r[0].n} players` };
  } catch (e) {
    checks.postgres = { ok: false, detail: (e as Error).message };
  }
  const t1 = Date.now();
  try {
    const redis = getRedis();
    if (!redis) throw new Error("not configured");
    await redis.set("dls:health", Date.now(), { ex: 60 });
    checks.redis = { ok: (await redis.get("dls:health")) != null, ms: Date.now() - t1 };
  } catch (e) {
    checks.redis = { ok: false, detail: (e as Error).message };
  }
  const t2 = Date.now();
  try {
    const url = bucketUrl("health.txt");
    if (!url) throw new Error("not configured");
    const res = await fetch(url, { cache: "no-store" });
    checks.objectStorage = { ok: res.ok, ms: Date.now() - t2, detail: res.ok ? await res.text() : `HTTP ${res.status}` };
  } catch (e) {
    checks.objectStorage = { ok: false, detail: (e as Error).message };
  }
  const ok = Object.values(checks).every((c) => c.ok);
  return Response.json({ ok, checks }, { status: ok ? 200 : 503, headers: { "Cache-Control": "no-store" } });
}
