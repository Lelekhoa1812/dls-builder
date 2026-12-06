import { parseFilters } from "@/lib/dls/filters";
import { searchPlayers } from "@/lib/server/players";

export async function GET(req: Request) {
  const filters = parseFilters(new URL(req.url).searchParams);
  const data = await searchPlayers(filters);
  return Response.json(data, { headers: { "Cache-Control": "public, s-maxage=900, stale-while-revalidate=86400" } });
}
