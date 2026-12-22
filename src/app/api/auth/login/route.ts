import { query } from "@/lib/server/db";
import { credentialsSchema, startSession, verifyPassword } from "@/lib/server/auth";
import { problem, readJson, route, tooMany } from "@/lib/server/http";
import { limit } from "@/lib/server/ratelimit";

// Dummy hash so unknown usernames cost the same as wrong passwords.
const DUMMY = "scrypt$16384$AAAAAAAAAAAAAAAAAAAAAA==$AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=";

export const POST = route(async (req: Request) => {
  const slow = await tooMany(req, "login", 10, "Too many attempts. Try again in a minute.");
  if (slow) return slow;
  const parsed = credentialsSchema.safeParse(await readJson(req));
  const bad = () => problem(401, "Wrong username or password");
  if (!parsed.success) return bad();
  const { username, password } = parsed.data;
  // Also per account, so guessing one password from many addresses is slowed down too.
  if (!(await limit("login-name", username.toLowerCase(), 20)).success) return problem(429, "Too many attempts for this account. Try again in a minute.", {}, { "Retry-After": "60" });
  const rows = await query<{ id: string; password_hash: string }>(`select id::int as id, password_hash from users where username_lc = lower($1)`, [username]);
  const u = rows[0];
  const ok = await verifyPassword(password, u?.password_hash ?? DUMMY);
  if (!u || !ok) return bad();
  await startSession(Number(u.id));
  return Response.json({ ok: true });
});
