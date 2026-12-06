import { quickSearch } from "@/lib/server/players";
import { POSITIONS } from "@/lib/dls/stats";

export async function GET(req: Request) {
  const url = new URL(req.url);
  const q = (url.searchParams.get("q") ?? "").slice(0, 60);
  const posRaw = url.searchParams.get("pos") ?? undefined;
  const pos = posRaw && (POSITIONS as readonly string[]).includes(posRaw) ? posRaw : undefined;
  const items = q.trim().length >= 2 ? await quickSearch(q, { pos, limit: 12 }) : [];
  return Response.json({ items }, { headers: { "Cache-Control": "public, s-maxage=600, stale-while-revalidate=86400" } });
}
