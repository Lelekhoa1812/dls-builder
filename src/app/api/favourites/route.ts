import { z } from "zod";
import { FAVOURITES_MAX } from "@/lib/dls/limits";
import { currentUser, type SessionUser } from "@/lib/server/auth";
import { query } from "@/lib/server/db";
import { problem, readJson, route, tooMany } from "@/lib/server/http";

const ids = z.array(z.number().int().positive().max(Number.MAX_SAFE_INTEGER)).max(FAVOURITES_MAX).default([]);
const schema = z.object({ add: ids, remove: ids, clear: z.boolean().optional() });

const list = async (u: SessionUser) =>
  (await query<{ id: number }>(`select player_id::int as id from favourites where user_id = $1 order by created_at desc, player_id desc limit ${FAVOURITES_MAX}`, [u.id])).map((r) => r.id);

export const GET = route(async () => {
  const user = await currentUser();
  if (!user) return problem(401, "Sign in first");
  return Response.json({ ids: await list(user) }, { headers: { "Cache-Control": "no-store" } });
});

/** Adds and removes in one call and answers with the whole list, so a browser that was out of date catches up. */
export const POST = route(async (req: Request) => {
  const user = await currentUser();
  if (!user) return problem(401, "Sign in first");
  const slow = await tooMany(req, "favourites", 90);
  if (slow) return slow;
  const parsed = schema.safeParse(await readJson(req));
  if (!parsed.success) return problem(422, "Invalid favourites");
  const { add, remove, clear } = parsed.data;
  if (clear) await query(`delete from favourites where user_id = $1`, [user.id]);
  else if (remove.length) await query(`delete from favourites where user_id = $1 and player_id = any($2)`, [user.id, remove]);
  if (add.length) {
    // The first id is the most recent: later ones get slightly older times so the order survives. Unknown cards are skipped.
    await query(
      `insert into favourites (user_id, player_id, created_at)
       select $1, p.id, now() - (x.n * interval '1 millisecond')
       from (
         -- Number only the ids that are new, so ones already saved do not use up the room that is left.
         select u.id, row_number() over (order by u.n) as n
         from unnest($2::bigint[]) with ordinality as u(id, n)
         where exists (select 1 from players where id = u.id) and not exists (select 1 from favourites where user_id = $1 and player_id = u.id)
       ) x join players p on p.id = x.id
       where (select count(*) from favourites where user_id = $1) + x.n <= ${FAVOURITES_MAX}
       on conflict do nothing`,
      [user.id, add],
    );
  }
  return Response.json({ ids: await list(user) }, { headers: { "Cache-Control": "no-store" } });
});
