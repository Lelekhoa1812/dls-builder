import { getPlayersByIds } from "@/lib/server/players";

export async function GET(req: Request) {
  const ids = (new URL(req.url).searchParams.get("ids") ?? "")
    .split(",")
    .map(Number)
    .filter((n) => Number.isInteger(n) && n > 0)
    .slice(0, 40);
  const items = await getPlayersByIds(ids);
  return Response.json({ items }, { headers: { "Cache-Control": "public, s-maxage=3600" } });
}
