import { currentUser } from "@/lib/server/auth";
import { query } from "@/lib/server/db";
import { problem, route, tooMany } from "@/lib/server/http";

/** Everything stored about the signed-in person, as a JSON download. */
export const GET = route(async (req: Request) => {
  const user = await currentUser();
  if (!user) return problem(401, "Sign in first");
  const slow = await tooMany(req, "export", 5);
  if (slow) return slow;
  const [account, squads, reviews, favourites, likes] = await Promise.all([
    query(`select username, display_name, created_at from users where id = $1`, [user.id]),
    query(`select id, name, formation, payload, avg_ovr, is_public, likes, created_at, updated_at from squads where user_id = $1 order by created_at`, [user.id]),
    query(`select r.player_id::int as player_id, p.display_name as player, r.score, r.body, r.status, r.created_at from player_reviews r join players p on p.id = r.player_id where r.user_id = $1 order by r.created_at`, [user.id]),
    query(`select f.player_id::int as player_id, p.display_name as player, f.created_at from favourites f join players p on p.id = f.player_id where f.user_id = $1 order by f.created_at`, [user.id]),
    query(`select squad_id, created_at from squad_votes where voter = $1 order by created_at`, [`u:${user.id}`]),
  ]);
  return new Response(JSON.stringify({ exportedAt: new Date().toISOString(), account: account[0], squads, reviews, favourites, likes }, null, 2), {
    headers: { "Content-Type": "application/json", "Content-Disposition": 'attachment; filename="dls-builder-data.json"', "Cache-Control": "no-store" },
  });
});
