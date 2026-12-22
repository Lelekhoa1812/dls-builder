import { toId } from "@/lib/ids";
import { route } from "@/lib/server/http";
import { bucketUrl, proxyImage } from "@/lib/server/media";

export const GET = route(async (_req: Request, ctx: RouteContext<"/api/crest/[id]">) => {
  const id = toId((await ctx.params).id);
  if (!id) return new Response(null, { status: 400 });
  return proxyImage([bucketUrl(`teams/${id}.png`), `https://media.dls-hung1001.io.vn/teams/team-${id}`]);
});
