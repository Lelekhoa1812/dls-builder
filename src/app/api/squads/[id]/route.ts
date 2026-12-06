import { query } from "@/lib/server/db";
import { getPlayersByIds } from "@/lib/server/players";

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
