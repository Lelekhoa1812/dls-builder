import { DEV_COEFFICIENTS, DEV_POINTS_TOTAL, STAT_CAP, exactOvr, upgradeableStats, type StatKey, type Stats } from "./stats";
import type { PlayerRow } from "./types";

/** Values on the 0–100 display scale, one decimal. */
export type Build = Partial<Record<StatKey, number>>;

const r1 = (v: number) => Math.round(v * 10) / 10;

export function toDisplay(stats: Stats, keys: StatKey[]): Build {
  return Object.fromEntries(keys.map((k) => [k, r1((stats[k] ?? 0) / 10)]));
}
export function toRaw(base: Stats, build: Build): Stats {
  const out: Stats = { ...base };
  for (const [k, v] of Object.entries(build)) out[k as StatKey] = Math.round((v ?? 0) * 10);
  return out;
}

export function pointsSpent(base: Build, cur: Build): number {
  let s = 0;
  for (const [k, v] of Object.entries(cur)) s += Math.max(0, (v ?? 0) - (base[k as StatKey] ?? 0)) * (DEV_COEFFICIENTS[k] ?? 0);
  return Math.round(s * 1000) / 1000;
}

/** Largest increase (0.1 steps) affordable for one stat given what's left. */
export function maxAffordable(base: Build, cur: Build, key: StatKey): number {
  const left = DEV_POINTS_TOTAL - pointsSpent(base, cur);
  const coef = DEV_COEFFICIENTS[key] ?? Infinity;
  const room = STAT_CAP - (cur[key] ?? 0);
  return Math.max(0, Math.min(room, Math.floor((left / coef) * 10 + 1e-9) / 10));
}

export function setStat(base: Build, cur: Build, key: StatKey, value: number): Build {
  const lo = base[key] ?? 0;
  const clamped = r1(Math.max(lo, Math.min(STAT_CAP, value)));
  const next = { ...cur, [key]: lo };
  const allowed = r1(lo + maxAffordable(base, next, key));
  return { ...cur, [key]: Math.min(clamped, allowed) };
}

/** Fill the given stats in order, each toward the cap, until points run out. */
export function fillStats(base: Build, cur: Build, keys: StatKey[]): Build {
  let next = { ...cur };
  for (const k of keys) next = setStat(base, next, k, STAT_CAP);
  return next;
}

/** OVR gained per development point for each stat (weight ÷ cost). Near-equal by design. */
const OUT_W: Record<string, number> = { spe: 15731, acc: 12609, sta: 5413, str: 15288, con: 21112, pas: 10066, sho: 9913, tac: 9870 };
const GK_W: Record<string, number> = { gkr: 49400, gkh: 45600 };
export function efficiencyOrder(keys: StatKey[], gk: boolean): StatKey[] {
  const w = gk ? GK_W : OUT_W;
  return [...keys].sort((a, b) => (w[b] ?? 0) / DEV_COEFFICIENTS[b] - (w[a] ?? 0) / DEV_COEFFICIENTS[a]);
}

export function buildOvr(pos: string, baseRaw: Stats, build: Build) {
  return exactOvr(pos, toRaw(baseRaw, build));
}

/** Best-case overall at 100% development. */
export function potentialOvr(pos: string, baseRaw: Stats, keys: StatKey[]) {
  const base = toDisplay(baseRaw, keys);
  const full = fillStats(base, base, efficiencyOrder(keys, pos === "GK"));
  return exactOvr(pos, toRaw(baseRaw, full));
}

/** Only standard cards have development points. Every other type arrives fully developed. */
export const canDevelop = (cardType: string) => cardType === "normal";

/** The overall a card reaches fully developed. A special card is already there, so it keeps the overall it shows. */
export function cardPotential(p: Pick<PlayerRow, "pos" | "card_type" | "stats" | "ovr_exact" | "final_ovr">): number {
  return canDevelop(p.card_type) ? potentialOvr(p.pos, p.stats, upgradeableStats(p.pos)) : Number(p.ovr_exact ?? p.final_ovr);
}

export function encodeBuild(build: Build, keys: StatKey[]) {
  return keys.map((k) => Math.round((build[k] ?? 0) * 10)).join(".");
}
/** Reads a shared build. It is refitted to the card's stats now, which may have changed since the link was made. */
export function decodeBuild(s: string | null | undefined, keys: StatKey[], base: Build): Build | null {
  if (!s) return null;
  const parts = s.split(".").map(Number);
  if (parts.length !== keys.length || parts.some((n) => !Number.isFinite(n))) return null;
  return keys.reduce((cur, k, i) => setStat(base, cur, k, parts[i] / 10), { ...base });
}
