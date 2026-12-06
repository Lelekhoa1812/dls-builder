import { query } from "@/lib/server/db";
import { currentUser } from "@/lib/server/auth";
import { clientFingerprint, limit } from "@/lib/server/ratelimit";

/** Toggle a like. Signed-in users vote as themselves; guests as a hashed device fingerprint. */
export async function POST(req: Request, ctx: RouteContext<"/api/squads/[id]/vote">) {
  const id = (await ctx.params).id;
  if (!/^[a-z0-9]{6,12}$/.test(id)) return Response.json({ error: "Invalid squad id" }, { status: 400 });
  const fp = await clientFingerprint(req);
  if (!(await limit("vote", fp.ip, 30)).success) return Response.json({ error: "Slow down a little" }, { status: 429 });
  const user = await currentUser();
  const voter = user ? `u:${user.id}` : `g:${fp.hash}`;
  const exists = await query(`select 1 from squads where id = $1 and is_public`, [id]);
  if (!exists.length) return Response.json({ error: "Squad not found" }, { status: 404 });
  const removed = await query(`delete from squad_votes where squad_id = $1 and voter = $2 returning 1`, [id, voter]);
  if (!removed.length) await query(`insert into squad_votes (squad_id, voter) values ($1, $2) on conflict do nothing`, [id, voter]);
  const rows = await query<{ likes: number }>(
    `update squads set likes = (select count(*)::int from squad_votes where squad_id = $1) where id = $1 returning likes`,
    [id],
  );
  return Response.json({ liked: !removed.length, likes: rows[0]?.likes ?? 0 });
}
