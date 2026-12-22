import { z } from "zod";
import { cleanText, SQUAD_ID } from "@/lib/ids";
import { query } from "@/lib/server/db";
import { currentUser } from "@/lib/server/auth";
import { problem, readJson, route, tooMany, tooManyReads } from "@/lib/server/http";
import { nameProblem } from "@/lib/server/moderation";
import { getPlayersByIds } from "@/lib/server/players";
import { getSavedSquad } from "@/lib/server/squads";

type Ctx = RouteContext<"/api/squads/[id]">;

export const GET = route(async (req: Request, ctx: Ctx) => {
  const id = (await ctx.params).id;
  if (!SQUAD_ID.test(id)) return problem(400, "Invalid squad id");
  const slow = await tooManyReads(req, "squad-read");
  if (slow) return slow;
  const squad = await getSavedSquad(id);
  if (!squad) return problem(404, "Squad not found");
  const players = await getPlayersByIds([...squad.payload.slots.filter((x): x is number => !!x), ...squad.payload.bench]);
  return Response.json({ squad: { id: squad.id, name: squad.name, formation: squad.formation, payload: squad.payload, created_at: squad.created_at }, players }, { headers: { "Cache-Control": "no-store" } });
});

const patchSchema = z.object({ isPublic: z.boolean().optional(), name: z.string().transform(cleanText).pipe(z.string().trim().min(1).max(48)).optional() });

/** Owner-only: rename or publish/unpublish. */
export const PATCH = route(async (req: Request, ctx: Ctx) => {
  const id = (await ctx.params).id;
  if (!SQUAD_ID.test(id)) return problem(400, "Invalid squad id");
  const slow = await tooMany(req, "squad", 20);
  if (slow) return slow;
  const user = await currentUser();
  if (!user) return problem(401, "Sign in first");
  const parsed = patchSchema.safeParse(await readJson(req));
  if (!parsed.success) return problem(422, "Invalid change");
  const { isPublic, name } = parsed.data;
  const cur = (
    await query<{ name: string; is_public: boolean; filled: number }>(
      `select name, is_public, (select count(*)::int from jsonb_array_elements(payload->'slots') e where e <> 'null'::jsonb) as filled
       from squads where id = $1 and user_id = $2`,
      [id, user.id],
    )
  )[0];
  if (!cur) return problem(404, "Squad not found, or it isn't yours");
  const next = isPublic ?? cur.is_public;
  if (isPublic && cur.filled < 11) return problem(422, "Fill all 11 slots before publishing");
  const badName = next ? nameProblem(name ?? cur.name) : null;
  if (badName) return problem(422, badName);
  await query(
    `update squads set name = coalesce($3, name), updated_at = now(), is_public = $4,
       published_at = case when $4 and not is_public then now() when not $4 then null else published_at end
     where id = $1 and user_id = $2`,
    [id, user.id, name ?? null, next],
  );
  return Response.json({ ok: true, isPublic: next });
});

export const DELETE = route(async (_req: Request, ctx: Ctx) => {
  const id = (await ctx.params).id;
  if (!SQUAD_ID.test(id)) return problem(400, "Invalid squad id");
  const user = await currentUser();
  if (!user) return problem(401, "Sign in first");
  const rows = await query(`delete from squads where id = $1 and (user_id = $2 or $3) returning id`, [id, user.id, user.isAdmin]);
  if (!rows.length) return problem(404, "Squad not found");
  return Response.json({ ok: true });
});
