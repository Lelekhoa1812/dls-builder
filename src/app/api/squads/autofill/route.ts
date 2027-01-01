import { z } from "zod";
import { problem, route, tooManyReads } from "@/lib/server/http";
import { autofill } from "@/lib/server/squads";
import { FORMATIONS } from "@/lib/dls/formations";

const schema = z.object({
  formation: z.string().refine((f) => Object.hasOwn(FORMATIONS, f)),
  team: z.string().max(80).optional(),
  country: z.string().max(80).optional(),
  maxOvr: z.coerce.number().int().min(40).max(100).optional(),
  special: z.enum(["0", "1"]).optional(),
  ex: z.enum(["0", "1"]).optional(),
});

export const GET = route(async (req: Request) => {
  const parsed = schema.safeParse(Object.fromEntries(new URL(req.url).searchParams));
  if (!parsed.success) return problem(400, "Invalid autofill request");
  const slow = await tooManyReads(req, "autofill", 60);
  if (slow) return slow;
  const { special, ex, ...rest } = parsed.data;
  const data = await autofill({ ...rest, includeSpecial: special === "1", exPlayers: ex === "1" });
  return Response.json(data, { headers: { "Cache-Control": "public, s-maxage=3600, stale-while-revalidate=86400" } });
});
