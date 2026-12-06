import { bucketUrl, proxyImage } from "@/lib/server/media";

export async function GET(_req: Request, ctx: RouteContext<"/api/photo/[id]">) {
  const id = Number((await ctx.params).id);
  if (!Number.isInteger(id) || id <= 0) return new Response(null, { status: 400 });
  return proxyImage([
    bucketUrl(`players/${id}.webp`),
    `https://cdn.sakibpro.com/assets/photos/dls27/${id}.webp`,
    `https://cdn.sakibpro.com/assets/photos/dls26/${id}.webp`,
  ]);
}
