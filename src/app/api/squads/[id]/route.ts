import { query } from "@/lib/server/db";
import { getPlayersByIds } from "@/lib/server/players";
import { currentUser } from "@/lib/server/auth";
import { z } from "zod";

export async function GET(_req: Request, ctx: RouteContext<"/api/squads/[id]">) {
  const id = (await ctx.params).id;
  if (!/^[a-z0-9]{6,12}$/.test(id)) return Response.json({ error: "Invalid squad id" }, { status: 400 });
  const rows = await query<{ id: string; name: string; formation: string; payload: { slots: (number | null)[]; bench: number[] }; created_at: string }>(
    `update squads set views = views + 1 where id = $1 returning id, name, formation, payload, created_at`,
    [id],
  );
  const squad = rows[0];
  if (!squad) return Response.json({ error: "Squad not found" }, { status: 404 });
  const ids = [...squad.payload.slots.filter((x): x is number => !!x), ...squad.payload.bench];
  const players = await getPlayersByIds(ids);
  return Response.json({ squad, players });
}

const patchSchema = z.object({ isPublic: z.boolean().optional(), name: z.string().trim().min(1).max(48).optional() });

/** Owner-only: rename or publish/unpublish. */
export async function PATCH(req: Request, ctx: RouteContext<"/api/squads/[id]">) {
  const id = (await ctx.params).id;
  const user = await currentUser();
  if (!user) return Response.json({ error: "Sign in first" }, { status: 401 });
  const parsed = patchSchema.safeParse(await req.json().catch(() => ({})));
  if (!parsed.success) return Response.json({ error: "Invalid change" }, { status: 422 });
  const { isPublic, name } = parsed.data;
  const rows = await query<{ id: string; is_public: boolean }>(
    `update squads set
       name = coalesce($3, name),
       updated_at = now(),
       is_public = coalesce($4, is_public),
       published_at = case when $4 is true and not is_public then now() when $4 is false then null else published_at end
     where id = $1 and user_id = $2
       and ($4 is not true or (select count(*) from jsonb_array_elements(payload->'slots') e where e <> 'null'::jsonb) >= 11)
     returning id, is_public`,
    [id, user.id, name ?? null, isPublic ?? null],
  );
  if (!rows.length) return Response.json({ error: "Squad not found, not yours, or not full (11 players needed to publish)" }, { status: 404 });
  return Response.json({ ok: true, isPublic: rows[0].is_public });
}

export async function DELETE(_req: Request, ctx: RouteContext<"/api/squads/[id]">) {
  const id = (await ctx.params).id;
  const user = await currentUser();
  if (!user) return Response.json({ error: "Sign in first" }, { status: 401 });
  const rows = await query(`delete from squads where id = $1 and (user_id = $2 or $3) returning id`, [id, user.id, user.isAdmin]);
  if (!rows.length) return Response.json({ error: "Squad not found" }, { status: 404 });
  return Response.json({ ok: true });
}
