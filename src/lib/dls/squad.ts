import { FORMATIONS, normalizeFormation, positionGroup, slotFit, type Fit } from "./formations";
import type { PlayerRow } from "./types";
import { age } from "@/lib/utils";

export type SquadState = { name: string; formation: string; slots: (PlayerRow | null)[]; bench: PlayerRow[] };
export const BENCH_SIZE = 8;
export const emptySquad = (formation = "4-3-3"): SquadState => ({ name: "My XI", formation, slots: Array(11).fill(null), bench: [] });

const avg = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null);
const ovr = (p: PlayerRow) => Number(p.ovr_exact ?? p.final_ovr);

export function squadRatings(s: SquadState) {
  const slots = FORMATIONS[s.formation];
  const filled = s.slots.map((p, i) => (p ? { p, role: slots[i].role } : null)).filter(Boolean) as { p: PlayerRow; role: string }[];
  const byGroup = (g: string) => avg(filled.filter((f) => positionGroup(f.role) === g).map((f) => ovr(f.p)));
  const fits = filled.map((f) => slotFit(f.role, f.p.pos, f.p.sec_pos));
  const count = (k: Fit) => fits.filter((f) => f === k).length;
  return {
    filled: filled.length,
    overall: avg(filled.map((f) => ovr(f.p))),
    gk: byGroup("GK"),
    def: byGroup("DEF"),
    mid: byGroup("MID"),
    att: byGroup("ATT"),
    fit: { natural: count("natural"), secondary: count("secondary"), adapted: count("adapted"), out: count("out") },
    age: avg(filled.map((f) => age(f.p.birth_year)).filter((x): x is number => x != null)),
    height: avg(filled.map((f) => f.p.height).filter((x): x is number => x != null)),
    pace: avg(filled.filter((f) => f.p.pos !== "GK").map((f) => ((f.p.stats.spe ?? 0) + (f.p.stats.acc ?? 0)) / 20)),
  };
}

/** Compact, URL-safe encoding: formation~ids~bench~name */
export function encodeSquad(s: SquadState) {
  const ids = s.slots.map((p) => (p ? p.id.toString(36) : "")).join(".");
  const bench = s.bench.map((p) => p.id.toString(36)).join(".");
  return [s.formation, ids, bench, encodeURIComponent(s.name)].join("~");
}
export function decodeSquadIds(code: string | null | undefined) {
  if (!code) return null;
  const [rawFormation, ids = "", bench = "", name = ""] = code.split("~");
  const slots = ids.split(".").slice(0, 11).map((x) => (x ? parseInt(x, 36) : null));
  while (slots.length < 11) slots.push(null);
  const normalized = normalizeFormation(rawFormation, slots.map((n) => (n && Number.isFinite(n) ? n : null)));
  if (!(normalized.formation in FORMATIONS)) return null;
  return {
    formation: normalized.formation,
    slots: normalized.slots,
    bench: bench.split(".").filter(Boolean).map((x) => parseInt(x, 36)).filter(Number.isFinite).slice(0, BENCH_SIZE),
    name: (() => {
      try {
        return decodeURIComponent(name) || "My XI";
      } catch {
        return "My XI";
      }
    })(),
  };
}
