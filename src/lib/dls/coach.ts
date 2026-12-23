/**
 * The upgrade planner behind the Upgrade page and its coach chat. All numbers come from here: the model only chooses a
 * goal and explains the result.
 *
 * In the game, Fitness coaches raise the physical stats and Technical coaches the technical ones, and (by every source
 * found) the game picks which stat moves. So a plan is a coach type plus a target to aim for, re-planned from the stats
 * the card really has.
 */
import { DEV_COEFFICIENTS, DEV_POINTS_TOTAL, STAT_CAP, STAT_LABELS, exactOvr, upgradeableStats, type StatKey, type Stats } from "./stats";
import { pointsSpent, toDisplay, toRaw, type Build } from "./upgrade";

export type Coach = "physical" | "technical" | "goalkeeping";
export type Path = "auto" | "physical" | "technical";
export const PATHS: readonly Path[] = ["auto", "physical", "technical"];

export const COACH_STATS: Record<Coach, readonly StatKey[]> = {
  physical: ["spe", "acc", "sta", "str"],
  technical: ["con", "pas", "sho", "tac"],
  goalkeeping: ["gkr", "gkh"],
};
export const COACH_LABELS: Record<Coach, { name: string; inGame: string }> = {
  physical: { name: "Physical", inGame: "Fitness coach" },
  technical: { name: "Technical", inGame: "Technical coach" },
  goalkeeping: { name: "Goalkeeping", inGame: "Goalkeeping coach" },
};
export const coachFor = (k: StatKey): Coach => (k === "gkr" || k === "gkh" ? "goalkeeping" : COACH_STATS.physical.includes(k) ? "physical" : "technical");

/** A playing style: how much of the budget each stat should get, relative to the others. */
export type Role = { id: string; label: string; blurb: string; weights: Partial<Record<StatKey, number>> };

const role = (id: string, label: string, blurb: string, weights: Role["weights"]): Role => ({ id, label, blurb, weights });
const BALANCED = (weights: Role["weights"]) => role("balanced", "All-rounder", "A bit of everything this position uses.", weights);

const GK_ROLES = [
  BALANCED({ gkr: 5, gkh: 5 }),
  role("shot-stopper", "Shot stopper", "Reactions first, to get to more shots.", { gkr: 8, gkh: 2 }),
  role("safe-hands", "Safe hands", "Handling first, to hold on to the ball.", { gkr: 2, gkh: 8 }),
];
const CB_ROLES = [
  BALANCED({ str: 4, tac: 5, spe: 3, acc: 2, sta: 1, con: 1, pas: 1 }),
  role("stopper", "Stopper", "Wins duels: tackling and strength.", { tac: 6, str: 5, sta: 1 }),
  role("cover", "Recovery defender", "Pace to catch runners, then tackling.", { spe: 6, acc: 4, tac: 4 }),
  role("ball-playing", "Ball-playing defender", "Passes out from the back.", { pas: 5, con: 4, tac: 4, str: 2 }),
];
const FB_ROLES = [
  BALANCED({ spe: 4, acc: 3, sta: 2, tac: 4, pas: 2, con: 2, str: 1 }),
  role("overlap", "Overlapping runner", "Up and down the line all match.", { spe: 6, acc: 5, sta: 4, pas: 3, con: 2 }),
  role("lockdown", "Lockdown full back", "Stops the winger.", { tac: 6, spe: 4, str: 3, acc: 2 }),
];
const DM_ROLES = [
  BALANCED({ tac: 5, str: 3, sta: 3, pas: 3, con: 2, spe: 2 }),
  role("destroyer", "Ball winner", "Tackling, strength and the legs to repeat it.", { tac: 6, str: 5, sta: 3 }),
  role("playmaker", "Deep playmaker", "Sets the tempo from in front of the defence.", { pas: 6, con: 5, tac: 2 }),
];
const CM_ROLES = [
  BALANCED({ pas: 4, con: 4, sta: 3, spe: 2, acc: 2, tac: 2, sho: 2, str: 1 }),
  role("box-to-box", "Box to box", "Stamina and strength at both ends.", { sta: 5, str: 3, tac: 3, sho: 3, pas: 3, spe: 2 }),
  role("playmaker", "Playmaker", "Control and passing above all.", { pas: 6, con: 6, acc: 2 }),
];
const AM_ROLES = [
  BALANCED({ con: 5, pas: 4, sho: 3, acc: 3, spe: 2 }),
  role("creator", "Creator", "Finds the final ball.", { pas: 6, con: 6, acc: 2 }),
  role("goal-threat", "Goalscoring midfielder", "Arrives and shoots.", { sho: 6, con: 4, acc: 3, spe: 3 }),
];
const WIDE_ROLES = [
  BALANCED({ spe: 4, acc: 4, con: 4, pas: 2, sho: 2, sta: 2 }),
  role("speedster", "Speedster", "Beats the full back for pace.", { spe: 7, acc: 6, sta: 2, con: 2 }),
  role("inside-forward", "Inside forward", "Cuts in and finishes.", { sho: 5, con: 4, acc: 4, spe: 3 }),
  role("crosser", "Crosser", "Delivery from wide.", { pas: 6, con: 4, spe: 3, sta: 3 }),
];
const ST_ROLES = [
  BALANCED({ sho: 5, spe: 3, acc: 3, con: 3, str: 2 }),
  role("poacher", "Poacher", "First to the chance, then finishes.", { sho: 7, acc: 5, spe: 4 }),
  role("target-man", "Target man", "Holds the ball up and wins headers.", { str: 7, sho: 5, con: 4 }),
  role("pace", "Pacey forward", "Runs in behind.", { spe: 7, acc: 6, sho: 3 }),
];

const ROLES: Record<string, Role[]> = {
  GK: GK_ROLES, CB: CB_ROLES, LB: FB_ROLES, RB: FB_ROLES, LWB: FB_ROLES, RWB: FB_ROLES, DM: DM_ROLES, CM: CM_ROLES, AM: AM_ROLES,
  LM: WIDE_ROLES, RM: WIDE_ROLES, LW: WIDE_ROLES, RW: WIDE_ROLES, SS: ST_ROLES, CF: ST_ROLES,
};
export const rolesFor = (pos: string): Role[] => ROLES[pos] ?? CM_ROLES;
const slug = (s: string) => s.toLowerCase().replace(/[^a-z]/g, "");
/** A role by id or by its label, however it was typed. */
export const findRole = (pos: string, name?: string | null): Role | undefined => (name ? rolesFor(pos).find((r) => slug(r.id) === slug(name) || slug(r.label) === slug(name)) : undefined);
export const roleFor = (pos: string, id?: string | null): Role => findRole(pos, id) ?? rolesFor(pos)[0];

export type Goal = {
  role: string;
  path: Path;
  /** Values on the 0–100 scale the user wants a stat to reach. */
  targets: Partial<Record<StatKey, number>>;
  targetOvr?: number | null;
};

export type PlanStep = { stat: StatKey; coach: Coach; from: number; to: number; gain: number; cost: number };
export type Plan = {
  role: Role;
  path: Path;
  /** The card's untrained stats, and the stats it has now. */
  base: Build;
  now: Build;
  /** Where to aim. */
  build: Build;
  spent: number;
  left: number;
  ovrBase: number;
  ovrNow: number;
  ovr: number;
  /** Highest overall still reachable from here, spending in any way. */
  ovrMax: number;
  steps: PlanStep[];
  /** Share of the planned points per coach type, biggest first. */
  coaches: { coach: Coach; points: number; share: number }[];
  /** Targets that do not fit. */
  unmet: { stat: StatKey; wanted: number; reached: number; why: string }[];
  targetOvrReached: boolean | null;
  notes: string[];
};

const r1 = (v: number) => Math.round(v * 10) / 10;
const down1 = (v: number) => Math.floor(v * 10 + 1e-9) / 10;
const cutOvr = (v: number) => Math.floor(v * 10 + 1e-9) / 10;

/** The stats a card has now: never below its base, never above the cap. Real results are kept even if they break the budget. */
export function currentBuild(base: Build, keys: StatKey[], now?: Build | null): Build {
  return Object.fromEntries(
    keys.map((k) => {
      const v = now?.[k];
      const lo = base[k] ?? 0;
      return [k, Number.isFinite(v) ? r1(Math.max(lo, Math.min(STAT_CAP, v as number))) : lo];
    }),
  );
}

/** Hands `budget` points out to `keys` in proportion to their weights, moving what a capped stat cannot take to the rest. */
function spread(build: Build, keys: StatKey[], weights: Role["weights"], budget: number): number {
  let left = budget;
  for (let round = 0; round < keys.length + 1 && left > 0.05; round++) {
    const open = keys.filter((k) => (weights[k] ?? 0) > 0 && (build[k] ?? 0) < STAT_CAP);
    const total = open.reduce((n, k) => n + (weights[k] ?? 0), 0);
    if (!total) break;
    const pool = left;
    for (const k of open) {
      const share = (pool * (weights[k] ?? 0)) / total;
      const add = down1(Math.min(share / DEV_COEFFICIENTS[k], STAT_CAP - (build[k] ?? 0), left / DEV_COEFFICIENTS[k]));
      if (add <= 0) continue;
      build[k] = r1((build[k] ?? 0) + add);
      left -= add * DEV_COEFFICIENTS[k];
    }
  }
  // Rounding leaves a few tenths of a point: give them to the most wanted stat that can still move.
  for (const k of [...keys].sort((a, b) => (weights[b] ?? 0) - (weights[a] ?? 0))) {
    const add = down1(Math.min(left / DEV_COEFFICIENTS[k], STAT_CAP - (build[k] ?? 0)));
    if (add <= 0) continue;
    build[k] = r1((build[k] ?? 0) + add);
    left -= add * DEV_COEFFICIENTS[k];
  }
  return left;
}

export function planUpgrade(pos: string, stats: Stats, goal: Goal, now?: Build | null): Plan {
  const keys = upgradeableStats(pos);
  const gk = pos === "GK";
  const chosen = roleFor(pos, goal.role);
  const path: Path = gk ? "auto" : goal.path;
  const base = toDisplay(stats, keys);
  const cur = currentBuild(base, keys, now);
  const spent = pointsSpent(base, cur);
  const left = Math.max(0, DEV_POINTS_TOTAL - spent);
  const notes: string[] = [];
  if (spent > DEV_POINTS_TOTAL + 1) notes.push("These stats use more than 100 points. Check the numbers you entered; the card may also have been updated in a newer game version.");

  const allowed = path === "auto" ? keys : keys.filter((k) => COACH_STATS[path].includes(k));
  const build: Build = { ...cur };
  let budget = left;
  const unmet: Plan["unmet"] = [];

  // Explicit targets come first, the ones this role cares about most before the rest.
  const wanted = keys
    .filter((k) => goal.targets[k] != null)
    .sort((a, b) => (chosen.weights[b] ?? 0) - (chosen.weights[a] ?? 0));
  for (const k of wanted) {
    const want = r1(Math.min(STAT_CAP, goal.targets[k] as number));
    const from = build[k] ?? 0;
    if (want <= from) continue;
    if (!allowed.includes(k)) {
      unmet.push({ stat: k, wanted: want, reached: from, why: `${STAT_LABELS[k].long} comes from a ${COACH_LABELS[coachFor(k)].inGame}, outside the ${path} path.` });
      continue;
    }
    const add = down1(Math.min(want - from, budget / DEV_COEFFICIENTS[k]));
    build[k] = r1(from + Math.max(0, add));
    budget -= Math.max(0, add) * DEV_COEFFICIENTS[k];
    if (build[k]! < want - 0.05) unmet.push({ stat: k, wanted: want, reached: build[k]!, why: "Not enough development points left." });
  }

  // Whatever is left follows the role. Stats with a target stop at that target.
  const free = allowed.filter((k) => goal.targets[k] == null);
  budget = spread(build, free, chosen.weights, budget);
  if (budget > 0.5) {
    // The role's own stats are full: the rest of the path (or of the card) takes what remains, so no point is wasted.
    budget = spread(build, free, Object.fromEntries(free.map((k) => [k, 1])), budget);
  }
  if (budget > 1 && wanted.length) notes.push(`${budget.toFixed(1)} points are spare because targeted stats stop at their targets. Raise or clear a target to use them.`);
  else if (budget > 1 && path !== "auto") notes.push(`The ${path} path is full with ${budget.toFixed(1)} points to spare. Switch to "Best mix" to use them.`);

  const order = (k: StatKey) => chosen.weights[k] ?? 0;
  const steps: PlanStep[] = keys
    .filter((k) => (build[k] ?? 0) - (cur[k] ?? 0) > 0.05)
    .map((k) => ({ stat: k, coach: coachFor(k), from: cur[k]!, to: build[k]!, gain: r1(build[k]! - cur[k]!), cost: (build[k]! - cur[k]!) * DEV_COEFFICIENTS[k] }))
    .sort((a, b) => order(b.stat) - order(a.stat) || b.cost - a.cost);

  const planned = steps.reduce((n, s) => n + s.cost, 0);
  const coaches = (Object.keys(COACH_STATS) as Coach[])
    .map((coach) => {
      const points = steps.filter((s) => s.coach === coach).reduce((n, s) => n + s.cost, 0);
      return { coach, points, share: planned ? points / planned : 0 };
    })
    .filter((c) => c.points > 0.05)
    .sort((a, b) => b.points - a.points);

  const ovrOf = (b: Build) => cutOvr(exactOvr(pos, toRaw(stats, b)));
  const max: Build = { ...cur };
  // Every point buys about the same overall, so spending the rest anywhere shows the ceiling.
  spread(max, keys, Object.fromEntries(keys.map((k) => [k, 1])), left);
  const ovr = ovrOf(build);
  const ovrMax = Math.max(ovrOf(max), ovr);

  return {
    role: chosen,
    path,
    base,
    now: cur,
    build,
    spent: r1(spent),
    left: r1(left),
    ovrBase: ovrOf(base),
    ovrNow: ovrOf(cur),
    ovr,
    ovrMax,
    steps,
    coaches,
    unmet,
    targetOvrReached: goal.targetOvr ? ovr >= goal.targetOvr : null,
    notes,
  };
}

/** A goal from untrusted input (a link, saved state or the model): unknown names are dropped, numbers are clamped. */
export function cleanGoal(pos: string, raw: Partial<Goal> | null | undefined): Goal {
  const keys = upgradeableStats(pos);
  const targets: Goal["targets"] = {};
  for (const k of keys) {
    const v = Number(raw?.targets?.[k]);
    if (Number.isFinite(v) && v > 0) targets[k] = r1(Math.min(STAT_CAP, v));
  }
  const ovr = Number(raw?.targetOvr);
  return {
    role: roleFor(pos, raw?.role).id,
    path: PATHS.includes(raw?.path as Path) ? (raw!.path as Path) : "auto",
    targets,
    targetOvr: Number.isFinite(ovr) && ovr > 0 ? Math.min(100, ovr) : null,
  };
}

/** Targets in a link: "spe:90,sho:85". */
export const encodeTargets = (t: Goal["targets"]) => Object.entries(t).map(([k, v]) => `${k}:${v}`).join(",");
export const decodeTargets = (s: string | null | undefined): Goal["targets"] =>
  Object.fromEntries((s ?? "").split(",").map((p) => p.split(":")).filter((p) => p.length === 2 && p[0] in STAT_LABELS).map(([k, v]) => [k, Number(v)]));

/** How people name each stat when they type it. */
const SAID: Partial<Record<StatKey, RegExp>> = {
  spe: /\b(speed|spe|pace)\b/i, acc: /\b(accel\w*|acc)\b/i, sta: /\b(stamina|sta)\b/i, str: /\b(strength|str)\b/i,
  con: /\b(ball control|control|con|dribbl\w*)\b/i, pas: /\b(pass\w*|pas)\b/i, sho: /\b(shoot\w*|shot|sho)\b/i, tac: /\b(tackl\w*|tac)\b/i,
  gkr: /\b(reactions?|gkr)\b/i, gkh: /\b(handling|gkh)\b/i,
};

/**
 * Keeps only the "stats now" the user actually gave: the stat must be named and its number typed (or the page already
 * holds that value). A model that fills in the rest of a card from imagination would otherwise move the plan.
 */
export function statedStats(sent: Build, typed: string, known: Build | null): { now: Build; ignored: StatKey[] } {
  const numbers = new Set((typed.match(/\d+(?:\.\d+)?/g) ?? []).map(Number));
  const entries = Object.entries(sent) as [StatKey, number][];
  const ok = ([k, v]: [StatKey, number]) => known?.[k] === v || (numbers.has(v) && !!SAID[k]?.test(typed));
  return { now: Object.fromEntries(entries.filter(ok)), ignored: entries.filter((e) => !ok(e)).map(([k]) => k) };
}
