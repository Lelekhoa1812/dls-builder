import { z } from "zod";
import { query } from "@/lib/server/db";
import { getReviews } from "@/lib/server/players";
import { currentUser } from "@/lib/server/auth";
import { screenReview } from "@/lib/server/moderation";
import { clientFingerprint, limit } from "@/lib/server/ratelimit";

const bodySchema = z.object({
  author: z.string().trim().min(2, "Name needs at least 2 characters").max(32),
  score: z.coerce.number().int().min(1).max(10),
  body: z.string().trim().min(10, "Say a little more (10+ characters)").max(1200),
});

export async function GET(_req: Request, ctx: RouteContext<"/api/players/[id]/reviews">) {
  const id = Number((await ctx.params).id);
  if (!Number.isInteger(id)) return Response.json({ error: "Invalid player id" }, { status: 400 });
  return Response.json(await getReviews(id), { headers: { "Cache-Control": "no-store" } });
}

export async function POST(req: Request, ctx: RouteContext<"/api/players/[id]/reviews">) {
  const id = Number((await ctx.params).id);
  if (!Number.isInteger(id)) return Response.json({ error: "Invalid player id" }, { status: 400 });
  const fp = await clientFingerprint(req);
  const rl = await limit("review", fp.ip, 5);
  if (!rl.success) return Response.json({ error: "Too many reviews. Try again in a minute." }, { status: 429 });
  const parsed = bodySchema.safeParse(await req.json().catch(() => ({})));
  if (!parsed.success) return Response.json({ error: parsed.error.issues[0]?.message ?? "Invalid review" }, { status: 422 });
  const { score, body } = parsed.data;
  const user = await currentUser();
  const author = user ? user.username : parsed.data.author;
  const verdict = screenReview(`${author}\n${body}`);
  if (verdict.kind === "reject") return Response.json({ error: verdict.reason }, { status: 422 });
  const status = verdict.kind === "hold" ? "pending" : "visible";
  const rows = await query<{ id: number }>(
    `insert into player_reviews (player_id, author, score, body, client_hash, user_id, status)
     select $1, $2, $3, $4, $5, $6, $7 where exists (select 1 from players where id = $1)
     on conflict (player_id, client_hash) do update
       set author = excluded.author, score = excluded.score, body = excluded.body, status = excluded.status, created_at = now()
     returning id`,
    [id, author, score, body, user ? `u:${user.id}` : fp.hash, user?.id ?? null, status],
  );
  if (!rows.length) return Response.json({ error: "Player not found" }, { status: 404 });
  return Response.json(
    { ok: true, held: status === "pending", ...(await getReviews(id)) },
    { status: 201 },
  );
}
