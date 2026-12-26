/**
 * DLS rating model, reverse-engineered from the in-game card maths.
 * Stats are stored on a 0–1000 scale (one decimal of a 0–100 stat).
 */
export const OUTFIELD_STATS = ["spe", "acc", "sta", "str", "con", "pas", "sho", "tac"] as const;
export const GK_CARD_STATS = ["spe", "acc", "gkr", "str", "con", "pas", "gkh", "tac"] as const;
export type StatKey = (typeof OUTFIELD_STATS)[number] | "gkr" | "gkh" | "gkp";
export type Stats = Partial<Record<StatKey, number>>;

export const STAT_LABELS: Record<StatKey, { short: string; long: string }> = {
  spe: { short: "SPE", long: "Speed" },
  acc: { short: "ACC", long: "Acceleration" },
  sta: { short: "STA", long: "Stamina" },
  str: { short: "STR", long: "Strength" },
  con: { short: "CON", long: "Ball control" },
  pas: { short: "PAS", long: "Passing" },
  sho: { short: "SHO", long: "Shooting" },
  tac: { short: "TAC", long: "Tackling" },
  gkr: { short: "GKR", long: "GK reactions" },
  gkh: { short: "GKH", long: "GK handling" },
  gkp: { short: "GKP", long: "GK positioning" },
};

export const OUTFIELD = {
  offset: 4_163_817,
  weights: { spe: 15731, acc: 12609, sta: 5413, str: 15288, con: 21112, pas: 10066, sho: 9913, tac: 9870 },
};
export const GOALKEEPER = {
  offset: 4_165_000,
  weights: { str: 500, sta: 500, spe: 500, acc: 1000, con: 500, sho: 500, tac: 500, pas: 1000, gkh: 45600, gkr: 49400 },
};

/** Exact (decimal) overall. The card shows Math.floor of this. */
export function exactOvr(pos: string, stats: Stats): number {
  const model = pos === "GK" ? GOALKEEPER : OUTFIELD;
  let total = model.offset;
  for (const [k, w] of Object.entries(model.weights)) total += Math.round(stats[k as StatKey] ?? 0) * w;
  return total / 1e6;
}
export const cardOvr = (pos: string, stats: Stats) => Math.floor(exactOvr(pos, stats));

/** Development-point cost per +1.0 of a stat (0–100 scale). 100 points = fully developed. */
export const DEV_COEFFICIENTS: Record<string, number> = {
  spe: 1.576, acc: 1.2641, sta: 0.5389, str: 1.5298,
  con: 2.1145, pas: 1.0077, sho: 0.9892, tac: 0.9866,
  gkr: 4.9476, gkh: 4.5596,
};
export const DEV_POINTS_TOTAL = 100;
export const STAT_CAP = 100;

/** Stats a player can develop. GKs train reactions and handling only; special cards arrive maxed. */
export function upgradeableStats(pos: string): StatKey[] {
  return pos === "GK" ? ["gkr", "gkh"] : [...OUTFIELD_STATS];
}

/** Coerce a raw stat to a number; null/undefined become 0, numeric values pass through. */
export const statValue = (raw: number | null | undefined): number => raw == null ? 0 : raw;

/** Rating colour bands used by the game itself. */
export function ratingBand(v: number): "elite" | "great" | "good" | "fair" | "low" {
  if (v >= 90) return "elite";
  if (v >= 80) return "great";
  if (v >= 70) return "good";
  if (v >= 60) return "fair";
  return "low";
}

export const POSITIONS = ["GK", "CB", "LB", "RB", "LWB", "RWB", "DM", "CM", "AM", "LM", "RM", "LW", "RW", "SS", "CF"] as const;
export const POSITION_GROUPS: Record<string, readonly string[]> = {
  Goalkeepers: ["GK"],
  Defenders: ["CB", "LB", "RB", "LWB", "RWB"],
  defense: ["CB", "LB", "RB", "LWB", "RWB"],
  Midfielders: ["DM", "CM", "AM", "LM", "RM"],
  Attackers: ["LW", "RW", "SS", "CF"],
};
export const POSITION_NAMES: Record<string, string> = {
  GK: "Goalkeeper", CB: "Centre back", LB: "Left back", RB: "Right back", LWB: "Left wing-back",
  RWB: "Right wing-back", DM: "Defensive midfielder", CM: "Central midfielder", AM: "Attacking midfielder",
  LM: "Left midfielder", RM: "Right midfielder", LW: "Left winger", RW: "Right winger", SS: "Second striker", CF: "Centre forward",
};

export const CARD_TYPES: Record<string, { label: string; tone: string }> = {
  normal: { label: "Standard", tone: "#3b4a5c" },
  classic: { label: "Classic", tone: "#6b6b6b" },
  dynamicstar: { label: "Dynamic Star", tone: "#b3122e" },
  champion: { label: "Champion", tone: "#1d3d78" },
  champion26: { label: "Champion 26", tone: "#7d6c2c" },
  dreamstar25: { label: "Dream Star 25", tone: "#7a2a86" },
  dreamstar26: { label: "Dream Star 26", tone: "#7a2a86" },
  cultheroes: { label: "Cult Heroes", tone: "#936234" },
  team2025: { label: "Team of 2025", tone: "#1f6b39" },
  team2026: { label: "Team of 2026", tone: "#1f6b39" },
  world_cup_heroes: { label: "World Cup Heroes", tone: "#1a3a63" },
  kickoff: { label: "Kick-off", tone: "#7a1d2c" },
  kickoff27: { label: "Kick-off 27", tone: "#1d3d78" },
  seasonpass: { label: "Season Pass", tone: "#866832" },
};
export const cardTypeLabel = (t: string) => CARD_TYPES[t]?.label ?? t.replace(/_/g, " ");
