import { assign } from "./assign";
import { FORMATIONS, positionGroup } from "./formations";
import { squadRatings, type SquadState } from "./squad";
import { OUTFIELD_STATS, statValue, type StatKey } from "./stats";
import type { PlayerRow } from "./types";

export type Side<T> = { a: T; b: T };
export type PairRow = { group: string; a: { role: string; player: PlayerRow | null }; b: { role: string; player: PlayerRow | null } };

const ORDER = ["ATT", "MID", "DEF", "GK"];
const mean = (xs: number[]) => (xs.length ? xs.reduce((x, y) => x + y, 0) / xs.length : null);

/** Lines up two formations slot by slot: same line of the pitch first, then nearest position. All eleven slots pair up. */
export function pairSlots(a: SquadState, b: SquadState): PairRow[] {
  const [ra, rb] = [FORMATIONS[a.formation], FORMATIONS[b.formation]];
  const cost = ra.map((x) => rb.map((y) => (positionGroup(x.role) === positionGroup(y.role) ? 0 : 1000) + (x.role === y.role ? 0 : 15) + Math.hypot(x.x - y.x, x.y - y.y)));
  return assign(cost)
    .map((j, i) => ({ group: positionGroup(ra[i].role), y: ra[i].y, x: ra[i].x, a: { role: ra[i].role, player: a.slots[i] }, b: { role: rb[j].role, player: b.slots[j] } }))
    .sort((p, q) => ORDER.indexOf(p.group) - ORDER.indexOf(q.group) || q.y - p.y || p.x - q.x)
    .map(({ group, a: pa, b: pb }) => ({ group, a: pa, b: pb }));
}

/** Average of each stat over the outfield starters (keepers are rated on different stats). */
function statAverages(s: SquadState): Record<StatKey, number | null> {
  const out = s.slots.filter((p): p is PlayerRow => !!p && p.pos !== "GK");
  return Object.fromEntries(OUTFIELD_STATS.map((k) => [k, mean(out.map((p) => statValue((p.stats as Record<string, number>)[k])))])) as Record<StatKey, number | null>;
}

export function compareSquads(a: SquadState, b: SquadState) {
  const idsA = new Set(a.slots.flatMap((p) => (p ? [p.id] : [])));
  return {
    ratings: { a: squadRatings(a), b: squadRatings(b) },
    stats: { a: statAverages(a), b: statAverages(b) },
    pairs: pairSlots(a, b),
    shared: b.slots.filter((p): p is PlayerRow => !!p && idsA.has(p.id)),
  };
}
