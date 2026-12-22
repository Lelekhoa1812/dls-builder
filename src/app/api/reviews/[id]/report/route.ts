import { revalidatePath } from "next/cache";
import { toId } from "@/lib/ids";
import { query } from "@/lib/server/db";
import { currentUser } from "@/lib/server/auth";
import { problem, route, tooMany } from "@/lib/server/http";
import { clientFingerprint } from "@/lib/server/ratelimit";
import { REPORT_HIDE_THRESHOLD } from "@/lib/server/moderation";

export const POST = route(async (req: Request, ctx: RouteContext<"/api/reviews/[id]/report">) => {
  const id = toId((await ctx.params).id);
  if (!id) return problem(400, "Invalid review");
  const slow = await tooMany(req, "report", 10, "Too many reports. Try again in a minute.");
  if (slow) return slow;
  const user = await currentUser();
  const reporter = user ? `u:${user.id}` : `g:${(await clientFingerprint(req)).network}`;
  const ins = await query(
    `insert into review_reports (review_id, reporter) select $1, $2 where exists (select 1 from player_reviews where id = $1)
     on conflict do nothing returning 1`,
    [id, reporter],
  );
  if (ins.length) {
    const hidden = await query<{ player_id: string }>(
      `update player_reviews set status = 'hidden'
       where id = $1 and status = 'visible' and (select count(*) from review_reports where review_id = $1) >= $2 returning player_id`,
      [id, REPORT_HIDE_THRESHOLD],
    );
    if (hidden[0]) revalidatePath(`/players/${hidden[0].player_id}`);
  }
  return Response.json({ ok: true });
});
