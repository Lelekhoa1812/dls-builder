import { getFacets } from "@/lib/server/players";

export async function GET() {
  const f = await getFacets();
  return Response.json(f, { headers: { "Cache-Control": "public, s-maxage=3600, stale-while-revalidate=86400" } });
}
