import { FORMATIONS, positionGroup, slotFit, type Fit } from "@/lib/dls/formations";
import type { PlayerRow } from "@/lib/dls/types";
import { assign } from "@/lib/dls/assign";
export { assign };

/**
 * Whole-XI optimiser. For one formation it finds the assignment of players to slots that maximises the total
 * value, where a player's value in a slot is
 *
 *   (1 - W) x OVR + sum(weight x emphasised stat) - fit penalty        (W = the weights that apply to that slot)
 *
 * It is an exact assignment (Hungarian algorithm, or min-cost flow when a per-club or per-country cap applies), so no
 * slot is filled greedily and no player is used twice. Fit penalties keep natural positions preferred over secondary
 * and adapted ones. OVR is the decimal OVR the builder itself averages, so the numbers match get_squad after applying.
 */

export type MaxFit = "natural" | "secondary" | "adapted";
export type Group = "GK" | "DEF" | "MID" | "ATT";
export type EmphasisStat = "spe" | "acc" | "sta" | "str" | "con" | "pas" | "sho" | "tac" | "gkr" | "gkh" | "height";
/** Pull the XI towards a stat. `groups` limits it to some lines, e.g. height for defenders only. */
export type Emphasis = { stat: EmphasisStat; weight: number; groups?: Group[] };
export type Objective = { emphasis: Emphasis[] };

export type Constraints = {
  /** At most this many players from one club (cards with no club are not counted against any club). */
  maxPerTeam?: number;
  /** At most this many players of one nationality. */
  maxPerCountry?: number;
  /** Card ids that must start if any legal slot exists for them. */
  lock?: Set<number>;
  /** Card ids that may not be used. */
  exclude?: Set<number>;
  /** Per-slot gate: false forbids this card in this slot (a rule's filters, a per-slot fit limit, a pin tied to some roles). */
  eligible?: (slot: number, role: string, p: PlayerRow) => boolean;
  /** Slot index -> card id that MUST sit in that slot, at any fit (out of position costs OUT_PENALTY). Nobody else may take the slot. */
  pins?: Map<number, number>;
  /** A different objective for some slots (a rule's own speed or stat emphasis). Return undefined to use the XI-wide one. */
  slotObjective?: (slot: number, role: string) => Objective | undefined;
  /** Points taken off for each kind of fit. Default favours natural positions; RATING_FIRST only uses fit to break ties. */
  penalty?: Penalty;
};

type Penalty = Record<Exclude<Fit, "out">, number>;
const PENALTY: Penalty = { natural: 0, secondary: 2, adapted: 5 };
/** The builder's squad overall is a plain mean of OVR, so "maximise the rating" must not trade OVR away for a tidier fit. */
export const RATING_FIRST: Penalty = { natural: 0, secondary: 0.001, adapted: 0.002 };
const ALLOWED: Record<MaxFit, Fit[]> = { natural: ["natural"], secondary: ["natural", "secondary"], adapted: ["natural", "secondary", "adapted"] };
/** Cost of a pairing that is not allowed. Large enough that the solver never picks it while a legal pairing exists. */
const FORBID = 1e6;
/** Score deducted for an empty slot, so a formation that can be filled always beats one that cannot. */
const UNFILLED = 200;
/** Added to a locked player's value so the solver seats him whenever a legal slot exists. */
const LOCK_BONUS = 500;
/** Added to a pinned card so it always takes its slot, and the cost of seating a pinned card out of position. */
const PIN_BONUS = 5000;
export const OUT_PENALTY = 12;

export type SlotResult = { slot: number; role: string; player: PlayerRow | null; fit: Fit | null; value: number | null };

export type Solved = {
  formation: string;
  /** The speed share of the objective (0 when speed is not emphasised). Kept for the callers that only know speed. */
  speedWeight: number;
  slots: SlotResult[];
  bench: PlayerRow[];
  /** Total objective, including the empty-slot penalty. Compare formations on this. */
  score: number;
  unfilled: number;
  /** Mean of the decimal OVR of the XI, the same figure the builder shows as the squad overall. */
  avgOvr: number | null;
  avgSpe: number | null;
  /** Locked cards that no legal slot could take in this formation. */
  lockedUnplaced: number[];
};

/** SPE on the same 0-100 scale as OVR. The stored stat is ten times the displayed value. */
export const speOf = (p: PlayerRow) => (p.stats?.spe ?? 0) / 10;
/** The decimal OVR the builder averages, falling back to the card OVR. */
export const ovrOf = (p: PlayerRow) => Number(p.ovr_exact ?? p.final_ovr);
const statScore = (p: PlayerRow, stat: EmphasisStat) => {
  if (stat === "height") return Math.min(100, Math.max(0, ((p.height ?? 175) - 160) * 2.5));
  return ((p.stats as Record<string, number | undefined>)?.[stat] ?? 0) / 10;
};

const toObjective = (o: number | Objective): Objective => (typeof o === "number" ? { emphasis: o > 0 ? [{ stat: "spe", weight: o }] : [] } : o);

/** Player value in a slot of line `group`, before the fit penalty. */
export function baseValue(p: PlayerRow, obj: Objective, group?: Group): number {
  const used = obj.emphasis.filter((e) => e.weight > 0 && (!group || !e.groups?.length || e.groups.includes(group)));
  const total = Math.min(1, used.reduce((s, e) => s + e.weight, 0));
  if (!used.length) return ovrOf(p);
  const norm = total / used.reduce((s, e) => s + e.weight, 0);
  return (1 - total) * ovrOf(p) + used.reduce((s, e) => s + e.weight * norm * statScore(p, e.stat), 0);
}

export function valueOf(p: PlayerRow, fit: Fit, speedWeightOrObj: number | Objective, group?: Group): number {
  const penalty = fit === "out" ? Infinity : PENALTY[fit];
  return baseValue(p, toObjective(speedWeightOrObj), group) - penalty;
}

/**
 * Minimum-cost assignment of rows to columns where columns belong to groups and a group may take at most `cap` rows
 * (min-cost flow, successive shortest paths). A cost of FORBID or more means "not allowed"; a row that has nothing
 * legal is left unassigned (-1). Ungrouped columns (group null) are uncapped.
 */
export function assignCapped(cost: number[][], group: (string | null)[], cap: number): number[] {
  const n = cost.length;
  const m = group.length;
  const gid = new Map<string, number>();
  for (const g of group) if (g != null && !gid.has(g)) gid.set(g, gid.size);
  const S = 0;
  const slotNode = (i: number) => 1 + i;
  const playerNode = (j: number) => 1 + n + j;
  const groupNode = (g: number) => 1 + n + m + g;
  const T = 1 + n + m + gid.size;
  type Edge = { to: number; cap: number; cost: number };
  const edges: Edge[] = [];
  const adj: number[][] = Array.from({ length: T + 1 }, () => []);
  const add = (a: number, b: number, c: number, w: number) => {
    adj[a].push(edges.length);
    edges.push({ to: b, cap: c, cost: w });
    adj[b].push(edges.length);
    edges.push({ to: a, cap: 0, cost: -w });
    return edges.length - 2;
  };
  const slotEdges: { j: number; e: number }[][] = Array.from({ length: n }, () => []);
  for (let i = 0; i < n; i++) {
    add(S, slotNode(i), 1, 0);
    add(slotNode(i), T, 1, UNFILLED); // leaving a slot empty is allowed, at a price
    for (let j = 0; j < m; j++) if (cost[i][j] < FORBID / 2) slotEdges[i].push({ j, e: add(slotNode(i), playerNode(j), 1, cost[i][j]) });
  }
  for (let j = 0; j < m; j++) {
    const g = group[j];
    if (g == null) add(playerNode(j), T, 1, 0);
    else add(playerNode(j), groupNode(gid.get(g)!), 1, 0);
  }
  for (let g = 0; g < gid.size; g++) add(groupNode(g), T, cap, 0);
  for (let f = 0; f < n; f++) {
    const dist = new Array<number>(T + 1).fill(Infinity);
    const inQ = new Array<boolean>(T + 1).fill(false);
    const prev = new Array<number>(T + 1).fill(-1);
    dist[S] = 0;
    const q = [S];
    while (q.length) {
      const a = q.shift()!;
      inQ[a] = false;
      for (const id of adj[a]) {
        const e = edges[id];
        if (e.cap > 0 && dist[a] + e.cost < dist[e.to] - 1e-9) {
          dist[e.to] = dist[a] + e.cost;
          prev[e.to] = id;
          if (!inQ[e.to]) {
            inQ[e.to] = true;
            q.push(e.to);
          }
        }
      }
    }
    if (dist[T] === Infinity) break;
    for (let v = T; v !== S; v = edges[prev[v] ^ 1].to) {
      edges[prev[v]].cap -= 1;
      edges[prev[v] ^ 1].cap += 1;
    }
  }
  return slotEdges.map((list) => list.find(({ e }) => edges[e].cap === 0)?.j ?? -1);
}

/** One card per real person: the same player can exist as several cards. Keeps the card that scores best (a locked card always wins). */
export function dedupeByPerson(pool: PlayerRow[], obj: number | Objective, lock?: Set<number>): PlayerRow[] {
  const o = toObjective(obj);
  const best = new Map<string, PlayerRow>();
  for (const p of pool) {
    const key = p.display_name.toLowerCase();
    const cur = best.get(key);
    if (!cur) best.set(key, p);
    else if (lock?.has(cur.id)) continue;
    else if (lock?.has(p.id) || baseValue(p, o) > baseValue(cur, o)) best.set(key, p);
  }
  return [...best.values()];
}

const groupOfRole = (role: string): Group => positionGroup(role);

export function solveFormation(formation: string, pool: PlayerRow[], objective: number | Objective, maxFit: MaxFit, benchSize = 7, cons: Constraints = {}): Solved {
  const roles = FORMATIONS[formation];
  if (!roles) throw new Error(`Unknown formation ${formation}`);
  const obj = toObjective(objective);
  const pinIds = new Set(cons.pins?.values() ?? []);
  const lock = new Set([...(cons.lock ?? []), ...pinIds]);
  const players = dedupeByPerson(pool, obj, lock).filter((p) => !cons.exclude?.has(p.id) || pinIds.has(p.id));
  const allowed = new Set(ALLOWED[maxFit]);
  const pins = cons.pins ?? new Map<number, number>();
  const penalty = cons.penalty ?? PENALTY;
  const worth = (p: PlayerRow, fit: Fit, so: Objective, role: string) => baseValue(p, so, groupOfRole(role)) - (fit === "out" ? OUT_PENALTY : penalty[fit]);
  const pinnedIds = new Set(pins.values());
  const cost: number[][] = roles.map((r, i) =>
    Array.from({ length: Math.max(players.length, roles.length) }, (_, j) => {
      const p = players[j];
      if (!p) return FORBID;
      const fit = slotFit(r.role, p.pos, p.sec_pos);
      const pin = pins.get(i);
      const so = cons.slotObjective?.(i, r.role) ?? obj;
      // A pinned slot takes its card at any fit and nobody else; a pinned card sits nowhere else.
      if (pin != null) return p.id === pin ? -(worth(p, fit, so, r.role) + PIN_BONUS) : FORBID;
      if (pinnedIds.has(p.id)) return FORBID;
      // A card the user asked for may be seated by any legal fit, even when the rest of the XI must be natural.
      if (fit === "out" || (!allowed.has(fit) && !lock.has(p.id))) return FORBID;
      if (cons.eligible && !cons.eligible(i, r.role, p)) return FORBID;
      return -(worth(p, fit, so, r.role) + (lock.has(p.id) ? LOCK_BONUS : 0));
    }),
  );
  const cols = cost[0].length;
  const capped = cons.maxPerTeam != null || cons.maxPerCountry != null;
  let ans: number[];
  if (capped) {
    // One exact flow handles the tighter of the two caps; the other is enforced on the result below.
    const byTeam = cons.maxPerTeam != null && (cons.maxPerCountry == null || cons.maxPerTeam <= cons.maxPerCountry);
    const cap = byTeam ? cons.maxPerTeam! : cons.maxPerCountry!;
    const group = Array.from({ length: cols }, (_, j) => {
      const p = players[j];
      if (!p) return null;
      // "Free Agent" is a label for cards with no club, not a club, so those cards are not capped together.
      return byTeam ? (p.team_name && p.team_name !== "Free Agent" ? p.team_name : null) : p.country;
    });
    ans = assignCapped(cost, group, cap);
    // Second dimension (rare: both caps given): drop the weakest offenders until the other cap holds, then refill.
    const other = byTeam ? cons.maxPerCountry : cons.maxPerTeam;
    if (other != null) {
      const key = (p: PlayerRow) => (byTeam ? p.country : p.team_name && p.team_name !== "Free Agent" ? p.team_name : null);
      for (let guard = 0; guard < 40; guard++) {
        const counts = new Map<string, number[]>();
        ans.forEach((j, i) => {
          const p = j >= 0 && j < players.length ? players[j] : null;
          const k = p ? key(p) : null;
          if (k) counts.set(k, [...(counts.get(k) ?? []), i]);
        });
        const over = [...counts.values()].find((rows) => rows.length > other);
        if (!over) break;
        const worst = over.sort((a, b) => cost[b][ans[b]] - cost[a][ans[a]])[0];
        cost[worst][ans[worst]] = FORBID;
        ans = assignCapped(cost, group, cap);
      }
    }
  } else ans = assign(cost);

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
    const so = cons.slotObjective?.(i, r.role) ?? obj;
    const value = worth(p, fit, so, r.role);
    used.add(p.id);
    score += value;
    return { slot: i, role: r.role, player: p, fit, value };
  });
  const lockedUnplaced = [...lock].filter((id) => players.some((p) => p.id === id) && !used.has(id));
  const bench = pickBench(players.filter((p) => !used.has(p.id)), obj, benchSize);
  const filled = slots.filter((s) => s.player).map((s) => s.player as PlayerRow);
  const avg = (xs: number[]) => (xs.length ? Math.round((xs.reduce((a, b) => a + b, 0) / xs.length) * 10) / 10 : null);
  return {
    formation,
    speedWeight: obj.emphasis.filter((e) => e.stat === "spe" && !e.groups?.length).reduce((s, e) => s + e.weight, 0),
    slots,
    bench,
    score: Math.round(score * 100) / 100,
    unfilled,
    avgOvr: avg(filled.map(ovrOf)),
    avgSpe: avg(filled.map(speOf)),
    lockedUnplaced,
  };
}

/** A goalkeeper first, then cover for each line (two defenders, two midfielders, one attacker) and finally the best left. */
function pickBench(rest: PlayerRow[], obj: Objective, size: number): PlayerRow[] {
  if (size <= 0) return [];
  const ranked = [...rest].sort((a, b) => baseValue(b, obj) - baseValue(a, obj));
  const bench: PlayerRow[] = [];
  const take = (p: PlayerRow | undefined) => {
    if (p && !bench.includes(p) && bench.length < size) bench.push(p);
  };
  take(ranked.find((p) => p.pos === "GK"));
  for (const [g, n] of [["DEF", 2], ["MID", 2], ["ATT", 1]] as const) for (const p of ranked.filter((x) => positionGroup(x.pos) === g).slice(0, n)) take(p);
  for (const p of ranked) take(p);
  return bench;
}

/** Solves every formation in the list and ranks them by the objective. */
export function optimizeXi(pool: PlayerRow[], formations: string[], objective: number | Objective, maxFit: MaxFit, benchSize = 7, cons: Constraints = {}): { best: Solved; ranking: Solved[] } {
  const lockCount = (s: Solved) => (cons.lock?.size ?? 0) - s.lockedUnplaced.length;
  // A formation that seats more of the cards the user asked for wins first; the objective decides among equals.
  const ranking = formations.map((f) => solveFormation(f, pool, objective, maxFit, benchSize, cons)).sort((a, b) => lockCount(b) - lockCount(a) || b.score - a.score);
  return { best: ranking[0], ranking };
}

/** True when one request asks for speed and OVR together ("fastest... max out the OVR"): the balanced weight applies. */
export function namesSpeedAndOvr(text: string): boolean {
  const speed = /\b(fast|fastest|faster|speed|speedy|quick|quickest|quicker|pace|pacey)\b/i.test(text);
  const ovr = /\b(ovr|overall|rating|ratings)\b|\bmax(?:imi[sz]e)?\s+(?:out\s+)?(?:the\s+)?ovr/i.test(text);
  return speed && ovr;
}

const SPEED_WORDS = /\b(fast|fastest|faster|speed|speedy|quick|quickest|quicker|pace|pacey)\b/i;

/** The user wants the highest squad rating: fit should only break ties. Speed alongside rating stays a balanced request. */
export function wantsMaxRating(text: string): boolean {
  if (SPEED_WORDS.test(text) || /\b(don'?t|do not|not)\s+(care|want|need)\b[^.?!]{0,30}\b(ratings?|ovr|overall|max)/i.test(text)) return false;
  return /\b(maxx?\w{0,5}|mazimi[sz]e|highest|top|best|strongest|boost|raise|increase)\b[^.?!]{0,40}\b(ratt?(ings?|ed)|ovr|overall)\b|\b(ratt?ing|ovr|overall)\b[^.?!]{0,20}\b(max|highest|as high)|\b(as high|highest)[^.?!]{0,20}\b(rating|ovr)|\bstrongest (possible )?(xi|team|squad|line-?up|eleven)\b/i.test(text);
}

/** The request is about players the user already has, not a search for new ones. */
export function aboutOwnPlayers(text: string): boolean {
  if (/\b(sign|buy|add|new players?|better players?|database|any player|replace|transfer|market|build|dream|from scratch|in the game|in the world|all( the)? players|players from|league)\b/i.test(text)) return false;
  const noun = "(players|squad|team|xi|line-?up|eleven|lads|boys|guys|fellas|side|11)";
  // "the Spain squad" is someone else's, so after "the" the noun must follow directly.
  const mine = new RegExp(`\\b(my|these|current|listed|existing|this)\\s+((best|whole|current|own)\\s+)?${noun}\\b|\\bthe\\s+(current\\s+|listed\\s+)?(players|squad)\\b(?!\\s+(from|of))|\\bwhat i'?(ve)? (got|have)\\b|\\bplayers? (i (have|own|listed|picked)|already)\\b|\\b(listed|current) players\\b`, "i").test(text);
  const formation = /\b(formations?|shape)\b|\b\d-\d(-\d){1,3}\b|\b[345][1-5]{2,3}\b/i.test(text);
  return (mine && (formation || wantsMaxRating(text) || /\b(arrange|rearrange|optimi[sz]e|best (xi|11|eleven|team)|faster|fastest|speed)\b/i.test(text))) || (formation && wantsMaxRating(text));
}
