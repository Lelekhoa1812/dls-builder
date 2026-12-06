import { query } from "@/lib/server/db";
import { credentialsSchema, startSession, verifyPassword } from "@/lib/server/auth";
import { clientFingerprint, limit } from "@/lib/server/ratelimit";

// Dummy hash so unknown usernames cost the same as wrong passwords.
const DUMMY = "scrypt$16384$AAAAAAAAAAAAAAAAAAAAAA==$AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=";

export async function POST(req: Request) {
  const fp = await clientFingerprint(req);
  if (!(await limit("login", fp.ip, 10)).success) return Response.json({ error: "Too many attempts. Try again in a minute." }, { status: 429 });
  const parsed = credentialsSchema.safeParse(await req.json().catch(() => ({})));
  const bad = () => Response.json({ error: "Wrong username or password" }, { status: 401 });
  if (!parsed.success) return bad();
  const { username, password } = parsed.data;
  const rows = await query<{ id: string; username: string; password_hash: string }>(
    `select id::int as id, username, password_hash from users where username_lc = lower($1)`,
    [username],
  );
  const u = rows[0];
  const ok = await verifyPassword(password, u?.password_hash ?? DUMMY);
  if (!u || !ok) return bad();
  await startSession(Number(u.id));
  return Response.json({ ok: true, username: u.username });
}
