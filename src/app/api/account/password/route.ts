import { z } from "zod";
import { credentialsSchema, currentUser, endAllSessions, hashPassword, verifyPassword } from "@/lib/server/auth";
import { query } from "@/lib/server/db";
import { problem, readJson, route, tooMany } from "@/lib/server/http";

const schema = z.object({ current: z.string().min(1, "Enter your current password").max(128), next: credentialsSchema.shape.password });

/** Changes the password and signs every other device out. */
export const POST = route(async (req: Request) => {
  const user = await currentUser();
  if (!user) return problem(401, "Sign in first");
  const slow = await tooMany(req, "password", 5, "Too many attempts. Try again in a minute.");
  if (slow) return slow;
  const parsed = schema.safeParse(await readJson(req));
  if (!parsed.success) return problem(422, parsed.error.issues[0]?.message ?? "Invalid password");
  const row = (await query<{ password_hash: string }>(`select password_hash from users where id = $1`, [user.id]))[0];
  if (!row || !(await verifyPassword(parsed.data.current, row.password_hash))) return problem(403, "Your current password isn't right");
  await query(`update users set password_hash = $2 where id = $1`, [user.id, await hashPassword(parsed.data.next)]);
  await endAllSessions(user.id, true);
  return Response.json({ ok: true });
});
