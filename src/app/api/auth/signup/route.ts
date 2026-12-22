import { query } from "@/lib/server/db";
import { hashPassword, isAdmin, nameTaken, signupSchema, startSession } from "@/lib/server/auth";
import { problem, readJson, route, tooMany } from "@/lib/server/http";
import { nameProblem } from "@/lib/server/moderation";

export const POST = route(async (req: Request) => {
  const slow = await tooMany(req, "signup", 5, "Too many attempts. Try again in a minute.");
  if (slow) return slow;
  const parsed = signupSchema.safeParse(await readJson(req));
  if (!parsed.success) return problem(422, parsed.error.issues[0]?.message ?? "Invalid details");
  const { username, password } = parsed.data;
  const bad = nameProblem(username);
  if (bad) return problem(422, bad);
  // A moderator's name can't be claimed by signing up with it, even before that account exists.
  if (isAdmin(username) || (await nameTaken(username))) return problem(409, "That username is taken");
  const rows = await query<{ id: string }>(
    `insert into users (username, password_hash) values ($1, $2) on conflict (username_lc) do nothing returning id::int as id`,
    [username, await hashPassword(password)],
  );
  if (!rows.length) return problem(409, "That username is taken");
  await startSession(Number(rows[0].id));
  return Response.json({ ok: true }, { status: 201 });
});
