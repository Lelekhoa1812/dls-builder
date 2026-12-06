import { query } from "@/lib/server/db";
import { credentialsSchema, hashPassword, startSession } from "@/lib/server/auth";
import { clientFingerprint, limit } from "@/lib/server/ratelimit";

export async function POST(req: Request) {
  const fp = await clientFingerprint(req);
  if (!(await limit("signup", fp.ip, 5)).success) return Response.json({ error: "Too many attempts. Try again in a minute." }, { status: 429 });
  const parsed = credentialsSchema.safeParse(await req.json().catch(() => ({})));
  if (!parsed.success) return Response.json({ error: parsed.error.issues[0]?.message ?? "Invalid details" }, { status: 422 });
  const { username, password } = parsed.data;
  const rows = await query<{ id: string }>(
    `insert into users (username, password_hash) values ($1, $2) on conflict (username_lc) do nothing returning id::int as id`,
    [username, await hashPassword(password)],
  );
  if (!rows.length) return Response.json({ error: "That username is taken" }, { status: 409 });
  await startSession(Number(rows[0].id));
  return Response.json({ ok: true, username }, { status: 201 });
}
