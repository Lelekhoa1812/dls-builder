import { route } from "@/lib/server/http";
import { getFacets } from "@/lib/server/players";

export const GET = route(async () => Response.json(await getFacets(), { headers: { "Cache-Control": "public, s-maxage=3600, stale-while-revalidate=86400" } }));
