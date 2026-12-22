import { toId } from "@/lib/ids";
import { problem, route, tooManyReads } from "@/lib/server/http";
import { getPlayer, getVersionHistory } from "@/lib/server/players";

export const GET = route(async (req: Request, ctx: RouteContext<"/api/players/[id]">) => {
  const id = toId((await ctx.params).id);
  if (!id) return problem(400, "Invalid player id");
  const slow = await tooManyReads(req, "players");
  if (slow) return slow;
  const player = await getPlayer(id);
  if (!player) return problem(404, "Player not found");
  const versions = await getVersionHistory(id);
  return Response.json({ player, versions }, { headers: { "Cache-Control": "public, s-maxage=3600, stale-while-revalidate=86400" } });
});
