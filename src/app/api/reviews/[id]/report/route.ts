import { query } from "@/lib/server/db";
import { currentUser } from "@/lib/server/auth";
import { clientFingerprint, limit } from "@/lib/server/ratelimit";
import { REPORT_HIDE_THRESHOLD } from "@/lib/server/moderation";

export async function POST(req: Request, ctx: RouteContext<"/api/reviews/[id]/report">) {
  const id = Number((await ctx.params).id);
  if (!Number.isInteger(id) || id <= 0) return Response.json({ error: "Invalid review" }, { status: 400 });
  const fp = await clientFingerprint(req);
  if (!(await limit("report", fp.ip, 10)).success) return Response.json({ error: "Too many reports. Try again in a minute." }, { status: 429 });
  const user = await currentUser();
  const reporter = user ? `u:${user.id}` : `g:${fp.hash}`;
  const ins = await query(
    `insert into review_reports (review_id, reporter) select $1, $2 where exists (select 1 from player_reviews where id = $1)
     on conflict do nothing returning 1`,
    [id, reporter],
  );
  if (ins.length) {
    await query(
      `update player_reviews set status = 'hidden'
       where id = $1 and status = 'visible' and (select count(*) from review_reports where review_id = $1) >= $2`,
      [id, REPORT_HIDE_THRESHOLD],
    );
  }
  return Response.json({ ok: true });
}
