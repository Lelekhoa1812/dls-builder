import { revalidatePath } from "next/cache";
import { z } from "zod";
import { cleanText, toId } from "@/lib/ids";
import { query } from "@/lib/server/db";
import { getReviews } from "@/lib/server/players";
import { currentUser } from "@/lib/server/auth";
import { problem, readJson, route, tooMany } from "@/lib/server/http";
import { screenReview } from "@/lib/server/moderation";
import { clientFingerprint } from "@/lib/server/ratelimit";

type Ctx = RouteContext<"/api/players/[id]/reviews">;

const bodySchema = z.object({
  author: z.string().transform(cleanText).pipe(z.string().trim().min(2, "Name needs at least 2 characters").max(32)),
  score: z.coerce.number().int().min(1).max(10),
  body: z.string().transform(cleanText).pipe(z.string().trim().min(10, "Say a little more (10+ characters)").max(1200)),
});

export const GET = route(async (_req: Request, ctx: Ctx) => {
  const id = toId((await ctx.params).id);
  if (!id) return problem(400, "Invalid player id");
  return Response.json(await getReviews(id), { headers: { "Cache-Control": "no-store" } });
});

export const POST = route(async (req: Request, ctx: Ctx) => {
  const id = toId((await ctx.params).id);
  if (!id) return problem(400, "Invalid player id");
  const slow = await tooMany(req, "review", 5, "Too many reviews. Try again in a minute.");
  if (slow) return slow;
  const user = await currentUser();
  const raw = (await readJson(req)) as Record<string, unknown> | null;
  // A signed-in review always carries the account's public name, whatever the form sent.
  const parsed = bodySchema.safeParse(user ? { ...raw, author: user.name } : raw);
  if (!parsed.success) return problem(422, parsed.error.issues[0]?.message ?? "Invalid review");
  const { author, score, body } = parsed.data;
  const verdict = screenReview(`${author}\n${body}`);
  if (verdict.kind === "reject") return problem(422, verdict.reason);
  const status = verdict.kind === "hold" ? "pending" : "visible";
  const rows = await query<{ id: number }>(
    `insert into player_reviews (player_id, author, score, body, client_hash, user_id, status)
     select $1, $2, $3, $4, $5, $6, $7 where exists (select 1 from players where id = $1)
     on conflict (player_id, client_hash) do update
       set author = excluded.author, score = excluded.score, body = excluded.body, status = excluded.status, created_at = now()
     returning id`,
    [id, author, score, body, user ? `u:${user.id}` : (await clientFingerprint(req)).hash, user?.id ?? null, status],
  );
  if (!rows.length) return problem(404, "Player not found");
  revalidatePath(`/players/${id}`);
  return Response.json({ ok: true, held: status === "pending", ...(await getReviews(id)) }, { status: 201 });
});
