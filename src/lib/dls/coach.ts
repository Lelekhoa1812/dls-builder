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
  for (const k of keys.filter((k) => (weights[k] ?? 0) > 0).sort((a, b) => weights[b]! - weights[a]!)) {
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
  const ovrOf = (b: Build) => cutOvr(exactOvr(pos, toRaw(stats, b)));
  // Explicit targets come first, the ones this role cares about most before the rest.
  const wanted = keys
    .filter((k) => goal.targets[k] != null)
    .sort((a, b) => (chosen.weights[b] ?? 0) - (chosen.weights[a] ?? 0));
  const want = (k: StatKey) => r1(Math.min(STAT_CAP, goal.targets[k] as number));

  // The plan is drawn from the base card, so following it step by step never moves the targets.
  const ideal: Build = { ...base };
  let budget = DEV_POINTS_TOTAL;
  for (const k of wanted) {
    const from = ideal[k] ?? 0;
    if (want(k) <= from || !allowed.includes(k)) continue;
    const add = Math.max(0, down1(Math.min(want(k) - from, budget / DEV_COEFFICIENTS[k])));
    ideal[k] = r1(from + add);
    budget -= add * DEV_COEFFICIENTS[k];
  }
  // Whatever is left follows the role. A target above the base is a ceiling; one the card already meets is just a minimum.
  const free = allowed.filter((k) => goal.targets[k] == null || want(k) <= (base[k] ?? 0));
  const fill = (points: number) => {
    const b: Build = { ...ideal };
    let left = spread(b, free, chosen.weights, points);
    // With every coach open, a full role hands the rest to other stats. A single path keeps them for the user to decide.
    if (left > 0.5 && path === "auto") left = spread(b, free, Object.fromEntries(free.map((k) => [k, 1])), left);
    return b;
  };
  const target = goal.targetOvr;
  // A target overall is met as cheaply as the role allows: the smallest share of `max` that still reaches it.
  const cheapest = (max: number, buildAt: (x: number) => Build) => {
    if (!target || ovrOf(buildAt(max)) < target) return max;
    let lo = 0;
    let hi = max;
    for (let i = 0; i < 20; i++) {
      const mid = (lo + hi) / 2;
      if (ovrOf(buildAt(mid)) >= target) hi = mid;
      else lo = mid;
    }
    return hi;
  };
  const drawn = fill(cheapest(budget, fill));

  // What was really rolled counts first; the points still left close the gaps to the plan, evenly if they cannot all fit.
  const gaps = keys.map((k) => [k, Math.max(0, (drawn[k] ?? 0) - (cur[k] ?? 0))] as const).filter(([, g]) => g > 0.05);
  const gapCost = gaps.reduce((n, [k, g]) => n + g * DEV_COEFFICIENTS[k], 0);
  const closed = (scale: number): Build => ({ ...cur, ...Object.fromEntries(gaps.map(([k, g]) => [k, r1((cur[k] ?? 0) + (scale === 1 ? g : down1(g * scale)))])) });
  // Lucky rolls elsewhere can mean a target overall needs less than the gaps.
  const build = closed(cheapest(gapCost > left ? left / gapCost : 1, closed));

  const unmet: Plan["unmet"] = [];
  for (const k of wanted) {
    const reached = build[k] ?? 0;
    if (reached >= want(k) - 0.05) continue;
    const why = allowed.includes(k) ? "Not enough development points left." : `${STAT_LABELS[k].long} comes from a ${COACH_LABELS[coachFor(k)].inGame}, outside the ${path} path.`;
    unmet.push({ stat: k, wanted: want(k), reached, why });
  }

  const spare = left - gaps.reduce((n, [k]) => n + (build[k]! - cur[k]!) * DEV_COEFFICIENTS[k], 0);
  if (spare > 1) {
    const n = spare.toFixed(1);
    if (target && ovrOf(build) >= target) notes.push(`${n} points are left over once the card reaches ${target} overall.`);
    else if (wanted.length) notes.push(`${n} points are spare because targeted stats stop at their targets. Raise or clear a target to use them.`);
    else if (path !== "auto") notes.push(`${n} points are spare: nothing else on the ${path} path suits this style. Switch to "Best mix" to use them.`);
  }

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

export type PathSide = {
  path: Exclude<Path, "auto">;
  plan: Plan;
  /** How many of this coach's four stats the style uses, and the share of the style's weight they carry. */
  useful: number;
  fit: number;
  /** Points the style leaves unused on this path, and the overall if they go on its other stats anyway. */
  spare: number;
  full: number;
};
export type PathVerdict = { sides: PathSide[]; pick: Exclude<Path, "auto"> | null; why: string; mixOvr: number };

/**
 * The same goal planned with only Fitness coaches and with only Technical coaches. A coach picks which of its four stats
 * moves, so how many of the four the style uses matters as much as the planned overall. Null for keepers.
 */
export function comparePaths(pos: string, stats: Stats, goal: Goal, now?: Build | null): PathVerdict | null {
  if (pos === "GK") return null;
  const role = roleFor(pos, goal.role);
  const total = Object.values(role.weights).reduce((n, w) => n + w, 0);
  const sides = (["physical", "technical"] as const).map((path): PathSide => {
    const used = COACH_STATS[path].filter((k) => (role.weights[k] ?? 0) > 0);
    const plan = planUpgrade(pos, stats, { ...goal, path }, now);
    const spare = Math.max(0, plan.left - plan.steps.reduce((n, s) => n + s.cost, 0));
    const all: Build = { ...plan.build };
    spread(all, [...COACH_STATS[path]], Object.fromEntries(COACH_STATS[path].map((k) => [k, 1])), spare);
    const full = Math.max(plan.ovr, cutOvr(exactOvr(pos, toRaw(stats, all))));
    return { path, plan, useful: used.length, fit: used.reduce((n, k) => n + role.weights[k]!, 0) / total, spare, full };
  });
  const [a, b] = sides;
  const mixOvr = planUpgrade(pos, stats, { ...goal, path: "auto" }, now).ovr;
  const verdict = (win: PathSide | null, why: string) => ({ sides, pick: win?.path ?? null, why, mixOvr });
  const name = (s: PathSide) => COACH_LABELS[s.path].name;
  if (a.plan.left < 1) return verdict(null, "This card has used all its development points.");
  if (a.plan.unmet.length !== b.plan.unmet.length) {
    const win = a.plan.unmet.length < b.plan.unmet.length ? a : b;
    return verdict(win, `${name(win)} meets more of your targets.`);
  }
  const reaches = (s: PathSide) => s.plan.targetOvrReached === true;
  if (reaches(a) !== reaches(b)) {
    const win = reaches(a) ? a : b;
    return verdict(win, `Only ${name(win)} reaches ${goal.targetOvr} overall.`);
  }
  const gap = Math.abs(a.fit - b.fit);
  const byFit = () => {
    const win = a.fit > b.fit ? a : b;
    return verdict(win, `${win.useful} of its 4 stats suit a ${role.label}, so a random roll is more likely to help.`);
  };
  // A lopsided style outranks a little extra overall: a speedster wants pace even if the other coach adds more.
  if (gap >= 0.3) return byFit();
  if (!goal.targetOvr && Math.abs(a.plan.ovr - b.plan.ovr) >= 0.5) {
    const win = a.plan.ovr > b.plan.ovr ? a : b;
    return verdict(win, `${name(win)} has more room to grow for this style: ${win.plan.ovr.toFixed(1)} overall.`);
  }
  if (gap >= 0.15) return byFit();
  return verdict(null, `Both suit a ${role.label} about equally.`);
}

/** Stats the user talked about without saying what they show now: "a third went to passing". */
export function mentionedStats(pos: string, text: string): StatKey[] {
  const heard = heardStats(text);
  return upgradeableStats(pos).filter((k) => heard[k] === undefined && new RegExp(`\\b(?:${SAID[k]})\\b`, "i").test(text));
}

/** The style that plays to what the card is already good at. */
export function suggestRole(pos: string, stats: Stats): Role {
  const base = toDisplay(stats, upgradeableStats(pos));
  const score = (r: Role) => {
    const entries = Object.entries(r.weights) as [StatKey, number][];
    return entries.reduce((n, [k, w]) => n + (base[k] ?? 0) * w, 0) / entries.reduce((n, [, w]) => n + w, 0);
  };
  const [allRounder, ...named] = rolesFor(pos);
  return named.length ? named.reduce((best, r) => (score(r) > score(best) ? r : best)) : allRounder;
}

/** The coach's read of a card and what to do with it, in figures, so none of it depends on the model. */
export type Advice = { strengths: string[]; gaps: string[]; style: string; nextCoach: string; why: string; targets: string[]; ovrNow: number; plannedOvr: number };

export function adviceFor(pos: string, stats: Stats, goal: Goal, now?: Build | null): Advice {
  const plan = planUpgrade(pos, stats, goal, now);
  const versus = comparePaths(pos, stats, goal, now);
  const entries = Object.entries(plan.now) as [StatKey, number][];
  const line = ([k, v]: [StatKey, number]) => `${STAT_LABELS[k].long} ${v}`;
  const best = [...entries].sort((a, b) => b[1] - a[1]).slice(0, 3);
  const weak = entries
    .filter(([k]) => (plan.role.weights[k] ?? 0) > 0 && !best.some(([b]) => b === k))
    .sort((a, b) => a[1] - b[1])
    .slice(0, 2);
  const coach = versus?.pick ?? plan.coaches[0]?.coach;
  return {
    strengths: best.map(line),
    gaps: weak.map(line),
    style: plan.role.label,
    nextCoach: coach ? COACH_LABELS[coach].inGame : "none needed",
    why: versus?.why ?? "Keepers only train with Goalkeeping coaches.",
    targets: plan.steps.slice(0, 3).map((s) => `${STAT_LABELS[s.stat].long} ${s.from} → ${s.to}`),
    ovrNow: plan.ovrNow,
    plannedOvr: plan.ovr,
  };
}

/** Card names are typed with extras ("Messi 83 version"): the rating narrows the cards, the rest is noise. */
export function parseCardQuery(query: string) {
  const ovr = Number(query.match(/\b([4-9]\d|100)\b/)?.[1]) || null;
  const name = query.replace(/\b\d+\b|\b(version|card|ovr|overall|rated|rating|the|base|standard|normal)\b/gi, " ").replace(/\s+/g, " ").trim();
  return { name: name.length >= 2 ? name : query, ovr };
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
const SAID: Partial<Record<StatKey, string>> = {
  spe: "speed|spe|pace", acc: "accel\\w*|acc", sta: "stamina|stam|sta", str: "strength|str",
  con: "ball control|control|con|dribbl\\w*", pas: "pass\\w*|pas", sho: "shoot\\w*|shot|sho|finishing", tac: "tackl\\w*|tac",
  gkr: "reactions?|reflex\\w*|gkr", gkh: "handling|gkh",
};
const NUM = "(\\d+(?:\\.\\d+)?)";

/**
 * True when the user tied this number to this stat. "speed is 75" wins over "75 speed", so two stats named in one
 * sentence cannot swap values.
 */
function said(stat: StatKey, value: number, typed: string): boolean {
  const name = `\\b(?:${SAID[stat]})\\b`;
  const after = [...typed.matchAll(new RegExp(`${name}(?:\\s|:|=|-|\\b(?:is|are|now|at|of|up|to|currently|around|about|level|rating|stat)\\b|\\bfrom\\s+${NUM}\\b)*${NUM}`, "gi"))];
  if (after.length) return after.some((m) => Number(m[m.length - 1]) === value);
  return [...typed.matchAll(new RegExp(`${NUM}\\+?\\s*(?:in\\s+|for\\s+)?${name}`, "gi"))].some((m) => Number(m[1]) === value);
}

/**
 * Keeps only the "stats now" the user actually gave: the stat must be named with its number (or the page already holds
 * that value). A model that fills in the rest of a card from imagination would otherwise move the plan.
 */
export function statedStats(sent: Build, typed: string, known: Build | null): { now: Build; ignored: StatKey[] } {
  const entries = Object.entries(sent) as [StatKey, number][];
  const ok = ([k, v]: [StatKey, number]) => known?.[k] === v || said(k, v, typed);
  return { now: Object.fromEntries(entries.filter(ok)), ignored: entries.filter((e) => !ok(e)).map(([k]) => k) };
}

/**
 * Plain statements of what the card has now ("dribbling is 90", "speed now 92"), read without the model, which
 * sometimes drops them. The latest mention wins.
 */
export function heardStats(typed: string): Build {
  const out: Build = {};
  for (const [k, names] of Object.entries(SAID) as [StatKey, string][]) {
    const found = [...typed.matchAll(new RegExp(`\\b(?:${names})\\b\\s+(?:(?:is|are)(?:\\s+(?:now|currently|at))*|(?:now|currently)(?:\\s+(?:is|at))?)\\s+${NUM}`, "gi"))].pop();
    if (found && Number(found[1]) <= STAT_CAP) out[k] = Number(found[1]);
  }
  return out;
}

/** The same test for what the model proposes as a goal, so it cannot set targets or a coach the user never asked for. */
export function statedGoal(sent: { path?: Path; targets?: Build; focus?: StatKey[]; targetOvr?: number }, typed: string, before: Goal | null) {
  const targets = Object.entries(sent.targets ?? {}) as [StatKey, number][];
  // "Max his speed" names no number but plainly means 100.
  const ok = ([k, v]: [StatKey, number]) => before?.targets[k] === v || said(k, v, typed) || (v === STAT_CAP && new RegExp(`\\b(?:max\\w*)\\b[^.!?]*\\b(?:${SAID[k]})\\b`, "i").test(typed));
  // "More tackling" has no number: the named stat is raised as far as the points allow.
  const focus = (sent.focus ?? []).filter((k) => new RegExp(`\\b(?:${SAID[k]})\\b`, "i").test(typed)).map((k) => [k, STAT_CAP] as [StatKey, number]);
  const pathOk = !sent.path || sent.path === "auto" || sent.path === before?.path || /\b(physical|fitness|technical)\b/i.test(typed);
  const ovrOk = sent.targetOvr == null || sent.targetOvr === before?.targetOvr || (typed.match(/\d+(?:\.\d+)?/g) ?? []).map(Number).includes(sent.targetOvr);
  return {
    path: pathOk ? sent.path : undefined,
    targets: Object.fromEntries([...focus, ...targets.filter(ok)]) as Build,
    targetOvr: ovrOk ? sent.targetOvr : undefined,
    ignored: [...targets.filter((t) => !ok(t)).map(([k]) => `${STAT_LABELS[k].long} target`), ...(pathOk ? [] : ["coach path"]), ...(ovrOk ? [] : ["target overall"])],
  };
}
