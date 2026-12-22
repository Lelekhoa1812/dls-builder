import { z } from "zod";
import { SQUAD_ID } from "@/lib/ids";
import { query } from "@/lib/server/db";
import { currentUser } from "@/lib/server/auth";
import { problem, readJson, route } from "@/lib/server/http";

const schema = z.object({ action: z.enum(["approve", "hide"]) });

export const POST = route(async (req: Request, ctx: RouteContext<"/api/admin/squads/[id]">) => {
  const user = await currentUser();
  if (!user?.isAdmin) return problem(404, "Not found");
  const id = (await ctx.params).id;
  const parsed = schema.safeParse(await readJson(req));
  if (!SQUAD_ID.test(id) || !parsed.success) return problem(400, "Invalid request");
  // Either decision settles the reports, so the squad leaves the queue and old ones cannot hide it again.
  await query(`update squads set hidden = $2 where id = $1`, [id, parsed.data.action === "hide"]);
  await query(`delete from squad_reports where squad_id = $1`, [id]);
  return Response.json({ ok: true });
});
