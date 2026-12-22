import { revalidatePath } from "next/cache";
import { z } from "zod";
import { currentUser, displayNameSchema, endAllSessions, isAdmin, nameTaken, verifyPassword } from "@/lib/server/auth";
import { query } from "@/lib/server/db";
import { problem, readJson, route, tooMany } from "@/lib/server/http";
import { nameProblem } from "@/lib/server/moderation";

/** Sets the name other people see. */
export const PATCH = route(async (req: Request) => {
  const user = await currentUser();
  if (!user) return problem(401, "Sign in first");
  const slow = await tooMany(req, "account", 10);
  if (slow) return slow;
  const parsed = z.object({ displayName: displayNameSchema }).safeParse(await readJson(req));
  if (!parsed.success) return problem(422, parsed.error.issues[0]?.message ?? "Invalid name");
  const name = parsed.data.displayName;
  const bad = nameProblem(name) ?? (!user.isAdmin && isAdmin(name) ? "That name is taken" : null);
  if (bad) return problem(422, bad);
  if (await nameTaken(name, user.id)) return problem(409, "That name is taken");
  await query(`update users set display_name = $2 where id = $1`, [user.id, name]);
  // Reviews store the author's name, so bring earlier ones into line.
  const renamed = await query<{ player_id: string }>(`update player_reviews set author = $2 where user_id = $1 returning player_id`, [user.id, name]);
  for (const r of renamed) revalidatePath(`/players/${r.player_id}`);
  return Response.json({ ok: true, name });
});

/** Deletes the account and everything it owns. Needs the password, so an unattended signed-in browser is not enough. */
export const DELETE = route(async (req: Request) => {
  const user = await currentUser();
  if (!user) return problem(401, "Sign in first");
  const slow = await tooMany(req, "password", 5, "Too many attempts. Try again in a minute.");
  if (slow) return slow;
  const parsed = z.object({ password: z.string().min(1).max(128) }).safeParse(await readJson(req));
  if (!parsed.success) return problem(422, "Enter your password to confirm");
  const row = (await query<{ password_hash: string }>(`select password_hash from users where id = $1`, [user.id]))[0];
  if (!row || !(await verifyPassword(parsed.data.password, row.password_hash))) return problem(403, "Wrong password");
  const reviewed = await query<{ player_id: string }>(`select player_id from player_reviews where user_id = $1`, [user.id]);
  // One statement, so a failure part-way cannot leave half an account. Sessions and favourites go with the user row.
  await query(
    `with liked as (delete from squad_votes where voter = 'u:' || $1::text returning squad_id),
          recount as (update squads s set likes = greatest(0, s.likes - 1) where s.id in (select squad_id from liked) and s.user_id is distinct from $1::bigint),
          gone_squads as (delete from squads where user_id = $1::bigint),
          gone_reviews as (delete from player_reviews where user_id = $1::bigint)
     delete from users where id = $1::bigint`,
    [user.id],
  );
  await endAllSessions(user.id);
  for (const r of reviewed) revalidatePath(`/players/${r.player_id}`);
  return Response.json({ ok: true });
});
