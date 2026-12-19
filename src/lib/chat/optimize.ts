import { FORMATIONS, slotFit, type Fit } from "@/lib/dls/formations";
import type { PlayerRow } from "@/lib/dls/types";

/**
 * Whole-XI optimiser. For one formation it finds the assignment of players to slots that maximises
 * the total value, where value = speedWeight * SPE + (1 - speedWeight) * OVR - fit penalty.
 * This is an exact assignment (Hungarian algorithm), so no slot is filled greedily and no player is
 * used twice. Fit penalties keep natural positions preferred over secondary and adapted ones.
 */

export type MaxFit = "natural" | "secondary" | "adapted";

const PENALTY: Record<Exclude<Fit, "out">, number> = { natural: 0, secondary: 2, adapted: 5 };
const ALLOWED: Record<MaxFit, Fit[]> = { natural: ["natural"], secondary: ["natural", "secondary"], adapted: ["natural", "secondary", "adapted"] };
/** Cost of a pairing that is not allowed. Large enough that the solver never picks it while a legal pairing exists. */
const FORBID = 1e6;
/** Score deducted for an empty slot, so a formation that can be filled always beats one that cannot. */
const UNFILLED = 200;

export type SlotResult = { slot: number; role: string; player: PlayerRow | null; fit: Fit | null; value: number | null };

export type Solved = {
  formation: string;
  speedWeight: number;
  slots: SlotResult[];
  bench: PlayerRow[];
  /** Total objective, including the empty-slot penalty. Compare formations on this. */
  score: number;
  unfilled: number;
  avgOvr: number | null;
  avgSpe: number | null;
};

/** SPE on the same 0-100 scale as OVR. The stored stat is ten times the displayed value. */
export const speOf = (p: PlayerRow) => (p.stats?.spe ?? 0) / 10;

export function valueOf(p: PlayerRow, fit: Fit, speedWeight: number): number {
  const penalty = fit === "out" ? Infinity : PENALTY[fit];
  return speedWeight * speOf(p) + (1 - speedWeight) * p.final_ovr - penalty;
}

/** Hungarian algorithm (minimum cost). Returns, for each row, the column it is assigned to. Rows must not outnumber columns. */
export function assign(cost: number[][]): number[] {
  const n = cost.length;
  if (n === 0) return [];
  const m = cost[0].length;
  const u = new Array<number>(n + 1).fill(0);
  const v = new Array<number>(m + 1).fill(0);
  const p = new Array<number>(m + 1).fill(0);
  const way = new Array<number>(m + 1).fill(0);
  for (let i = 1; i <= n; i++) {
    p[0] = i;
    let j0 = 0;
    const minv = new Array<number>(m + 1).fill(Infinity);
    const used = new Array<boolean>(m + 1).fill(false);
    do {
      used[j0] = true;
      const i0 = p[j0];
      let delta = Infinity;
      let j1 = 0;
      for (let j = 1; j <= m; j++) {
        if (used[j]) continue;
        const cur = cost[i0 - 1][j - 1] - u[i0] - v[j];
        if (cur < minv[j]) {
          minv[j] = cur;
          way[j] = j0;
        }
        if (minv[j] < delta) {
          delta = minv[j];
          j1 = j;
        }
      }
      for (let j = 0; j <= m; j++) {
        if (used[j]) {
          u[p[j]] += delta;
          v[j] -= delta;
        } else minv[j] -= delta;
      }
      j0 = j1;
    } while (p[j0] !== 0);
    do {
      const j1 = way[j0];
      p[j0] = p[j1];
      j0 = j1;
    } while (j0);
  }
  const ans = new Array<number>(n).fill(-1);
  for (let j = 1; j <= m; j++) if (p[j]) ans[p[j] - 1] = j - 1;
  return ans;
}

/** One card per real person: the same player can exist as several cards. Keeps the card that scores best for this objective. */
export function dedupeByPerson(pool: PlayerRow[], speedWeight: number): PlayerRow[] {
  const best = new Map<string, PlayerRow>();
  for (const p of pool) {
    const key = p.display_name.toLowerCase();
    const cur = best.get(key);
    if (!cur || speedWeight * speOf(p) + (1 - speedWeight) * p.final_ovr > speedWeight * speOf(cur) + (1 - speedWeight) * cur.final_ovr) best.set(key, p);
  }
  return [...best.values()];
}

export function solveFormation(formation: string, pool: PlayerRow[], speedWeight: number, maxFit: MaxFit, benchSize = 7): Solved {
  const roles = FORMATIONS[formation];
  if (!roles) throw new Error(`Unknown formation ${formation}`);
  const players = dedupeByPerson(pool, speedWeight);
  const allowed = new Set(ALLOWED[maxFit]);
  // Pad with dummy columns so the matrix is never wider than tall for the solver (rows = slots).
  const cols = Math.max(players.length, roles.length);
  const cost: number[][] = roles.map((r) =>
    Array.from({ length: cols }, (_, j) => {
      const p = players[j];
      if (!p) return FORBID;
      const fit = slotFit(r.role, p.pos, p.sec_pos);
      if (fit === "out" || !allowed.has(fit)) return FORBID;
      return -valueOf(p, fit, speedWeight);
    }),
  );
  const ans = assign(cost);
  const used = new Set<number>();
  let score = 0;
  let unfilled = 0;
  const slots: SlotResult[] = roles.map((r, i) => {
    const j = ans[i];
    const p = j >= 0 && j < players.length ? players[j] : null;
    if (!p || cost[i][j] >= FORBID / 2) {
      unfilled++;
      score -= UNFILLED;
      return { slot: i, role: r.role, player: null, fit: null, value: null };
    }
    const fit = slotFit(r.role, p.pos, p.sec_pos);
    const value = valueOf(p, fit, speedWeight);
    used.add(p.id);
    score += value;
    return { slot: i, role: r.role, player: p, fit, value };
  });
  // Bench: a goalkeeper first if one is left, then the best remaining by the same objective.
  const rest = players.filter((p) => !used.has(p.id)).sort((a, b) => speedWeight * speOf(b) + (1 - speedWeight) * b.final_ovr - (speedWeight * speOf(a) + (1 - speedWeight) * a.final_ovr));
  const bench: PlayerRow[] = [];
  const gk = rest.find((p) => p.pos === "GK");
  if (gk && benchSize > 0) bench.push(gk);
  for (const p of rest) {
    if (bench.length >= benchSize) break;
    if (!bench.includes(p)) bench.push(p);
  }
  const filled = slots.filter((s) => s.player).map((s) => s.player as PlayerRow);
  const avg = (xs: number[]) => (xs.length ? Math.round((xs.reduce((a, b) => a + b, 0) / xs.length) * 10) / 10 : null);
  return {
    formation,
    speedWeight,
    slots,
    bench,
    score: Math.round(score * 100) / 100,
    unfilled,
    avgOvr: avg(filled.map((p) => p.final_ovr)),
    avgSpe: avg(filled.map(speOf)),
  };
}

/** Solves every formation in the list and ranks them by the objective. */
export function optimizeXi(pool: PlayerRow[], formations: string[], speedWeight: number, maxFit: MaxFit, benchSize = 7): { best: Solved; ranking: Solved[] } {
  const ranking = formations.map((f) => solveFormation(f, pool, speedWeight, maxFit, benchSize)).sort((a, b) => b.score - a.score);
  return { best: ranking[0], ranking };
}

/** True when one request asks for speed and OVR together ("fastest... max out the OVR"): the balanced weight applies. */
export function namesSpeedAndOvr(text: string): boolean {
  const speed = /\b(fast|fastest|faster|speed|speedy|quick|quickest|quicker|pace|pacey)\b/i.test(text);
  const ovr = /\b(ovr|overall|rating|ratings)\b|\bmax(?:imi[sz]e)?\s+(?:out\s+)?(?:the\s+)?ovr/i.test(text);
  return speed && ovr;
}
