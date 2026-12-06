import { bucketUrl, proxyImage } from "@/lib/server/media";

export async function GET(_req: Request, ctx: RouteContext<"/api/crest/[id]">) {
  const id = Number((await ctx.params).id);
  if (!Number.isInteger(id) || id <= 0) return new Response(null, { status: 400 });
  return proxyImage([bucketUrl(`teams/${id}.png`), `https://media.dls-hung1001.io.vn/teams/team-${id}`]);
}
