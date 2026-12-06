import { getChangesForPlayers } from "@/lib/server/versions";

export async function GET(req: Request) {
  const ids = (new URL(req.url).searchParams.get("ids") ?? "")
    .split(",")
    .map(Number)
    .filter((n) => Number.isInteger(n) && n > 0)
    .slice(0, 60);
  return Response.json({ items: await getChangesForPlayers(ids) }, { headers: { "Cache-Control": "public, s-maxage=3600" } });
}
