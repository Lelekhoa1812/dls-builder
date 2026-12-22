import { toId } from "@/lib/ids";
import { route } from "@/lib/server/http";
import { bucketUrl, proxyImage } from "@/lib/server/media";

export const GET = route(async (_req: Request, ctx: RouteContext<"/api/photo/[id]">) => {
  const id = toId((await ctx.params).id);
  if (!id) return new Response(null, { status: 400 });
  return proxyImage([
    bucketUrl(`players/${id}.webp`),
    `https://cdn.sakibpro.com/assets/photos/dls27/${id}.webp`,
    `https://cdn.sakibpro.com/assets/photos/dls26/${id}.webp`,
  ]);
});
