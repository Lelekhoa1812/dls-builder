import "server-only";
import { query } from "./db";
import { cached } from "./cache";
import { LIST_COLUMNS, inTeams } from "./players";
import { FORMATIONS, normalizeFormation, slotFit } from "@/lib/dls/formations";
import { BENCH_SIZE } from "@/lib/dls/squad";
import type { PlayerRow } from "@/lib/dls/types";

export type AutofillOptions = { formation: string; team?: string; country?: string; maxOvr?: number; includeSpecial?: boolean; exPlayers?: boolean };

/** One real player can have many cards; a squad takes only one of them. */
const person = (p: PlayerRow) => `${p.display_name}|${p.birth_year}`;

/**
 * Best XI for a formation: candidates ranked by OVR, each slot filled greedily (natural fit
 * preferred, then secondary, then adaptable), hardest slots first, no player used twice.
 */
export async function autofill(o: AutofillOptions): Promise<{ slots: (PlayerRow | null)[]; bench: PlayerRow[] }> {
  const slots = FORMATIONS[o.formation];
  if (!slots) throw new Error("Unknown formation");
  const key = `autofill2:${o.formation}:${o.team ?? ""}:${o.country ?? ""}:${o.maxOvr ?? ""}:${o.includeSpecial ? 1 : 0}:${o.exPlayers ? 1 : 0}`;
  return cached(key, 3600, async () => {
    const where = ["not hidden", "not retired"];
    const params: unknown[] = [];
    if (o.team) where.push(inTeams(`$${params.push([o.team])}`, o.exPlayers));
    if (o.country) where.push(`country = $${params.push(o.country)}`);
    if (o.maxOvr) where.push(`final_ovr <= $${params.push(o.maxOvr)}`);
    if (!o.includeSpecial && !o.team) where.push("card_type = 'normal'");
    const pool = await query<PlayerRow>(
      `select ${LIST_COLUMNS} from players where ${where.join(" and ")} order by ovr_exact desc limit ${o.team || o.country ? 200 : 600}`,
      params,
    );
    const used = new Set<string>();
    const result: (PlayerRow | null)[] = slots.map(() => null);
    // Hardest roles first: fewer natural candidates.
    const order = slots
      .map((s, i) => ({ i, role: s.role, n: pool.filter((p) => p.pos === s.role).length }))
      .sort((a, b) => a.n - b.n);
    for (const pass of ["natural", "secondary", "adapted"] as const) {
      for (const { i, role } of order) {
        if (result[i]) continue;
        const pick = pool.find((p) => !used.has(person(p)) && slotFit(role, p.pos, p.sec_pos) === pass);
        if (pick) {
          result[i] = pick;
          used.add(person(pick));
        }
      }
    }
    // `add` returns false for a person already on the bench under a better card.
    const add = (key: string) => !used.has(key) && !!used.add(key);
    const bench = pool.filter((p) => add(person(p))).slice(0, BENCH_SIZE);
    return { slots: result, bench };
  }, "shared");
}

export async function getSavedSquad(id: string) {
  const rows = await query<{ id: string; name: string; formation: string; payload: { slots: (number | null)[]; bench: number[] }; created_at: string; views: number }>(
    `select id, name, formation, payload, created_at, views from squads where id = $1`,
    [id],
  );
  const row = rows[0];
  if (!row) return null;
  // Squads saved before a formation was renamed still hold the old name; map them onto the current layout.
  const normalized = normalizeFormation(row.formation, row.payload.slots);
  return { ...row, formation: normalized.formation, payload: { ...row.payload, slots: normalized.slots as (number | null)[] } };
}
