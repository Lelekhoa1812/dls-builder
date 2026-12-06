import { getPlayer, getVersionHistory } from "@/lib/server/players";

export async function GET(_req: Request, ctx: RouteContext<"/api/players/[id]">) {
  const id = Number((await ctx.params).id);
  if (!Number.isInteger(id) || id <= 0) return Response.json({ error: "Invalid player id" }, { status: 400 });
  const player = await getPlayer(id);
  if (!player) return Response.json({ error: "Player not found" }, { status: 404 });
  const versions = await getVersionHistory(id);
  return Response.json({ player, versions }, { headers: { "Cache-Control": "public, s-maxage=3600, stale-while-revalidate=86400" } });
}
