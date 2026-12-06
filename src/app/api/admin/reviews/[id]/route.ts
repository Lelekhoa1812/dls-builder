import { z } from "zod";
import { query } from "@/lib/server/db";
import { currentUser } from "@/lib/server/auth";

const schema = z.object({ action: z.enum(["approve", "hide", "delete"]) });

export async function POST(req: Request, ctx: RouteContext<"/api/admin/reviews/[id]">) {
  const user = await currentUser();
  if (!user?.isAdmin) return Response.json({ error: "Not found" }, { status: 404 });
  const id = Number((await ctx.params).id);
  const parsed = schema.safeParse(await req.json().catch(() => ({})));
  if (!Number.isInteger(id) || !parsed.success) return Response.json({ error: "Invalid request" }, { status: 400 });
  const { action } = parsed.data;
  if (action === "delete") await query(`delete from player_reviews where id = $1`, [id]);
  else if (action === "approve") {
    // Approving also clears the reports so the review is not re-hidden by old ones.
    await query(`delete from review_reports where review_id = $1`, [id]);
    await query(`update player_reviews set status = 'visible' where id = $1`, [id]);
  } else await query(`update player_reviews set status = 'hidden' where id = $1`, [id]);
  return Response.json({ ok: true });
}
