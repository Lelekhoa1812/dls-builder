import { revalidatePath } from "next/cache";
import { z } from "zod";
import { toId } from "@/lib/ids";
import { query } from "@/lib/server/db";
import { currentUser } from "@/lib/server/auth";
import { problem, readJson, route } from "@/lib/server/http";

const schema = z.object({ action: z.enum(["approve", "hide", "delete"]) });

export const POST = route(async (req: Request, ctx: RouteContext<"/api/admin/reviews/[id]">) => {
  const user = await currentUser();
  if (!user?.isAdmin) return problem(404, "Not found");
  const id = toId((await ctx.params).id);
  const parsed = schema.safeParse(await readJson(req));
  if (!id || !parsed.success) return problem(400, "Invalid request");
  const { action } = parsed.data;
  const player = (await query<{ player_id: string }>(`select player_id from player_reviews where id = $1`, [id]))[0]?.player_id;
  if (action === "delete") await query(`delete from player_reviews where id = $1`, [id]);
  else if (action === "approve") {
    // Approving also clears the reports so the review is not re-hidden by old ones.
    await query(`delete from review_reports where review_id = $1`, [id]);
    await query(`update player_reviews set status = 'visible' where id = $1`, [id]);
  } else {
    await query(`update player_reviews set status = 'hidden' where id = $1`, [id]);
    await query(`delete from review_reports where review_id = $1`, [id]);
  }
  if (player) revalidatePath(`/players/${player}`);
  return Response.json({ ok: true });
});
