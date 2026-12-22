import { assign } from "./assign";
import { FORMATIONS, slotFit, type Fit } from "./formations";
import { BENCH_SIZE, type SquadState } from "./squad";
import type { PlayerRow } from "./types";

const FIT_COST: Record<Fit, number> = { natural: 0, secondary: 1, adapted: 3, out: 12 };

/**
 * Changes the formation and moves the same starters to the roles that suit them. Position fit decides; between equal fits a
 * player stays as close as possible to where they were, so a left centre-back is not swapped to the right for no reason.
 * Starters stay starters and the bench stays the bench: only the user decides who is dropped.
 */
export function reseat(s: SquadState, formation: string): SquadState {
  const from = FORMATIONS[s.formation];
  const to = FORMATIONS[formation];
  if (!to || formation === s.formation) return s;
  const starters = s.slots.flatMap((p, i) => (p ? [{ p, at: from[i] }] : []));
  const slots: (PlayerRow | null)[] = Array(to.length).fill(null);
  const cost = starters.map(({ p, at }) => to.map((t) => FIT_COST[slotFit(t.role, p.pos, p.sec_pos)] * 1000 + Math.hypot(t.x - at.x, t.y - at.y)));
  assign(cost).forEach((slot, i) => {
    slots[slot] = starters[i].p;
  });
  return { ...s, formation, slots };
}

/** Puts a player where they fit best among the free slots; without a fitting one, on the bench; then in any free slot. */
export function addToSquad(s: SquadState, p: PlayerRow): { squad: SquadState; where: string } | { error: string } {
  const roles = FORMATIONS[s.formation];
  if (s.slots.some((x) => x?.id === p.id) || s.bench.some((x) => x.id === p.id)) return { error: `${p.display_name} is already in your squad.` };
  const best = roles
    .map((r, i) => ({ i, role: r.role, cost: FIT_COST[slotFit(r.role, p.pos, p.sec_pos)] }))
    .filter((x) => !s.slots[x.i])
    .sort((a, b) => a.cost - b.cost)[0];
  if (best && (best.cost < FIT_COST.out || s.bench.length >= BENCH_SIZE)) {
    return { squad: { ...s, slots: s.slots.map((x, i) => (i === best.i ? p : x)) }, where: `at ${best.role}` };
  }
  if (s.bench.length < BENCH_SIZE) return { squad: { ...s, bench: [...s.bench, p] }, where: "to the bench" };
  return { error: `Your squad is full. Remove someone to make room for ${p.display_name}.` };
}
