import { FAVOURITES_MAX } from "@/lib/dls/limits";
import { toIds } from "@/lib/ids";
import { route, tooManyReads } from "@/lib/server/http";
import { getChangesForPlayers } from "@/lib/server/versions";

export const GET = route(async (req: Request) => {
  const slow = await tooManyReads(req, "players");
  if (slow) return slow;
  const items = await getChangesForPlayers(toIds(new URL(req.url).searchParams.get("ids"), FAVOURITES_MAX));
  return Response.json({ items }, { headers: { "Cache-Control": "public, s-maxage=3600" } });
});
