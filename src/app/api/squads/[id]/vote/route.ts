import { SQUAD_ID } from "@/lib/ids";
import { query } from "@/lib/server/db";
import { currentUser } from "@/lib/server/auth";
import { problem, route, tooMany } from "@/lib/server/http";
import { clientFingerprint } from "@/lib/server/ratelimit";

/** Toggle a like. Signed-in users vote as themselves; guests as a hashed device fingerprint. */
export const POST = route(async (req: Request, ctx: RouteContext<"/api/squads/[id]/vote">) => {
  const id = (await ctx.params).id;
  if (!SQUAD_ID.test(id)) return problem(400, "Invalid squad id");
  const slow = await tooMany(req, "vote", 30, "Slow down a little");
  if (slow) return slow;
  const user = await currentUser();
  const voter = user ? `u:${user.id}` : `g:${(await clientFingerprint(req)).hash}`;
  const exists = await query(`select 1 from squads where id = $1 and is_public and not hidden`, [id]);
  if (!exists.length) return problem(404, "Squad not found");
  const removed = await query(`delete from squad_votes where squad_id = $1 and voter = $2 returning 1`, [id, voter]);
  if (!removed.length) await query(`insert into squad_votes (squad_id, voter) values ($1, $2) on conflict do nothing`, [id, voter]);
  const rows = await query<{ likes: number }>(
    `update squads set likes = (select count(*)::int from squad_votes where squad_id = $1) where id = $1 returning likes`,
    [id],
  );
  return Response.json({ liked: !removed.length, likes: rows[0]?.likes ?? 0 });
});
