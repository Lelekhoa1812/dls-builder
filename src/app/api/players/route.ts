import { parseFilters } from "@/lib/dls/filters";
import { route, tooManyReads } from "@/lib/server/http";
import { searchPlayers } from "@/lib/server/players";

export const GET = route(async (req: Request) => {
  const slow = await tooManyReads(req, "players");
  if (slow) return slow;
  const data = await searchPlayers(parseFilters(new URL(req.url).searchParams));
  return Response.json(data, { headers: { "Cache-Control": "public, s-maxage=900, stale-while-revalidate=86400" } });
});
