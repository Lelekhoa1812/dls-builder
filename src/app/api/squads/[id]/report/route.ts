import { SQUAD_ID } from "@/lib/ids";
import { query } from "@/lib/server/db";
import { currentUser } from "@/lib/server/auth";
import { problem, route, tooMany } from "@/lib/server/http";
import { REPORT_HIDE_THRESHOLD } from "@/lib/server/moderation";
import { clientFingerprint } from "@/lib/server/ratelimit";

/** Report a published squad. Enough distinct reports take it out of the listing until a moderator decides. */
export const POST = route(async (req: Request, ctx: RouteContext<"/api/squads/[id]/report">) => {
  const id = (await ctx.params).id;
  if (!SQUAD_ID.test(id)) return problem(400, "Invalid squad id");
  const slow = await tooMany(req, "report", 10, "Too many reports. Try again in a minute.");
  if (slow) return slow;
  const user = await currentUser();
  const reporter = user ? `u:${user.id}` : `g:${(await clientFingerprint(req)).network}`;
  const exists = await query(`select 1 from squads where id = $1 and is_public`, [id]);
  if (!exists.length) return problem(404, "Squad not found");
  await query(`insert into squad_reports (squad_id, reporter) values ($1, $2) on conflict do nothing`, [id, reporter]);
  await query(`update squads set hidden = true where id = $1 and not hidden and (select count(*) from squad_reports where squad_id = $1) >= $2`, [id, REPORT_HIDE_THRESHOLD]);
  return Response.json({ ok: true });
});
