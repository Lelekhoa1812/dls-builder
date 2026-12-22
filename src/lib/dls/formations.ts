/**
 * Formation slots. x: 0 (left touchline) → 100 (right). y: 0 (own goal line) → 100 (opponent's).
 * Each slot names its in-game role so we can judge positional fit.
 */
export type Slot = { role: string; x: number; y: number };

const GK: Slot = { role: "GK", x: 50, y: 6 };
const back4 = (y = 24): Slot[] => [
  { role: "LB", x: 13, y: y + 4 }, { role: "CB", x: 37, y }, { role: "CB", x: 63, y }, { role: "RB", x: 87, y: y + 4 },
];
const back3 = (y = 23): Slot[] => [{ role: "CB", x: 25, y }, { role: "CB", x: 50, y: y - 2 }, { role: "CB", x: 75, y }];
const back5 = (y = 23): Slot[] => [
  { role: "LWB", x: 9, y: y + 8 }, { role: "CB", x: 30, y }, { role: "CB", x: 50, y: y - 2 }, { role: "CB", x: 70, y }, { role: "RWB", x: 91, y: y + 8 },
];

export const FORMATIONS: Record<string, Slot[]> = {
  "4-3-3": [GK, ...back4(), { role: "CM", x: 28, y: 48 }, { role: "CM", x: 50, y: 44 }, { role: "CM", x: 72, y: 48 }, { role: "LW", x: 16, y: 74 }, { role: "CF", x: 50, y: 80 }, { role: "RW", x: 84, y: 74 }],
  "4-2-3-1": [GK, ...back4(), { role: "DM", x: 36, y: 42 }, { role: "DM", x: 64, y: 42 }, { role: "LM", x: 15, y: 62 }, { role: "AM", x: 50, y: 62 }, { role: "RM", x: 85, y: 62 }, { role: "CF", x: 50, y: 82 }],
  "4-4-2": [GK, ...back4(), { role: "LM", x: 13, y: 52 }, { role: "CM", x: 37, y: 48 }, { role: "CM", x: 63, y: 48 }, { role: "RM", x: 87, y: 52 }, { role: "CF", x: 36, y: 78 }, { role: "CF", x: 64, y: 78 }],
  "4-1-2-1-2": [GK, ...back4(), { role: "DM", x: 50, y: 40 }, { role: "CM", x: 28, y: 52 }, { role: "CM", x: 72, y: 52 }, { role: "AM", x: 50, y: 64 }, { role: "CF", x: 36, y: 81 }, { role: "CF", x: 64, y: 81 }],
  "4-1-4-1": [GK, ...back4(), { role: "DM", x: 50, y: 40 }, { role: "LM", x: 13, y: 58 }, { role: "CM", x: 37, y: 56 }, { role: "CM", x: 63, y: 56 }, { role: "RM", x: 87, y: 58 }, { role: "CF", x: 50, y: 81 }],
  "4-3-2-1": [GK, ...back4(), { role: "CM", x: 28, y: 46 }, { role: "CM", x: 50, y: 42 }, { role: "CM", x: 72, y: 46 }, { role: "SS", x: 34, y: 67 }, { role: "SS", x: 66, y: 67 }, { role: "CF", x: 50, y: 82 }],
  "4-4-1-1": [GK, ...back4(), { role: "LM", x: 13, y: 50 }, { role: "CM", x: 37, y: 47 }, { role: "CM", x: 63, y: 47 }, { role: "RM", x: 87, y: 50 }, { role: "SS", x: 50, y: 66 }, { role: "CF", x: 50, y: 82 }],
  "4-2-2-2": [GK, ...back4(), { role: "DM", x: 36, y: 42 }, { role: "DM", x: 64, y: 42 }, { role: "AM", x: 24, y: 63 }, { role: "AM", x: 76, y: 63 }, { role: "CF", x: 38, y: 81 }, { role: "CF", x: 62, y: 81 }],
  "4-5-1": [GK, ...back4(), { role: "LM", x: 12, y: 54 }, { role: "CM", x: 32, y: 50 }, { role: "DM", x: 50, y: 44 }, { role: "CM", x: 68, y: 50 }, { role: "RM", x: 88, y: 54 }, { role: "CF", x: 50, y: 80 }],
  "4-1-3-2": [GK, ...back4(), { role: "DM", x: 50, y: 42 }, { role: "LM", x: 14, y: 60 }, { role: "CM", x: 50, y: 62 }, { role: "RM", x: 86, y: 60 }, { role: "CF", x: 36, y: 81 }, { role: "CF", x: 64, y: 81 }],
  "4-3-1-2": [GK, ...back4(), { role: "LM", x: 16, y: 48 }, { role: "CM", x: 50, y: 44 }, { role: "RM", x: 84, y: 48 }, { role: "AM", x: 50, y: 66 }, { role: "CF", x: 36, y: 81 }, { role: "CF", x: 64, y: 81 }],
  "4-2-1-3": [GK, ...back4(), { role: "DM", x: 36, y: 42 }, { role: "DM", x: 64, y: 42 }, { role: "AM", x: 50, y: 62 }, { role: "LW", x: 18, y: 76 }, { role: "CF", x: 50, y: 82 }, { role: "RW", x: 82, y: 76 }],
  "4-1-2-3": [GK, ...back4(), { role: "DM", x: 50, y: 42 }, { role: "CM", x: 34, y: 54 }, { role: "CM", x: 66, y: 54 }, { role: "LW", x: 18, y: 76 }, { role: "CF", x: 50, y: 82 }, { role: "RW", x: 82, y: 76 }],
  "3-5-2": [GK, ...back3(), { role: "LM", x: 10, y: 52 }, { role: "CM", x: 32, y: 48 }, { role: "DM", x: 50, y: 42 }, { role: "CM", x: 68, y: 48 }, { role: "RM", x: 90, y: 52 }, { role: "CF", x: 37, y: 79 }, { role: "CF", x: 63, y: 79 }],
  "3-4-3": [GK, ...back3(), { role: "LM", x: 12, y: 50 }, { role: "CM", x: 38, y: 47 }, { role: "CM", x: 62, y: 47 }, { role: "RM", x: 88, y: 50 }, { role: "LW", x: 18, y: 75 }, { role: "CF", x: 50, y: 81 }, { role: "RW", x: 82, y: 75 }],
  "3-4-2-1": [GK, ...back3(), { role: "LM", x: 12, y: 49 }, { role: "CM", x: 38, y: 46 }, { role: "CM", x: 62, y: 46 }, { role: "RM", x: 88, y: 49 }, { role: "AM", x: 34, y: 66 }, { role: "AM", x: 66, y: 66 }, { role: "CF", x: 50, y: 82 }],
  "3-4-1-2": [GK, ...back3(), { role: "LM", x: 12, y: 50 }, { role: "DM", x: 38, y: 46 }, { role: "DM", x: 62, y: 46 }, { role: "RM", x: 88, y: 50 }, { role: "AM", x: 50, y: 66 }, { role: "CF", x: 37, y: 81 }, { role: "CF", x: 63, y: 81 }],
  "3-1-4-2": [GK, ...back3(), { role: "DM", x: 50, y: 42 }, { role: "LM", x: 12, y: 58 }, { role: "CM", x: 37, y: 56 }, { role: "CM", x: 63, y: 56 }, { role: "RM", x: 88, y: 58 }, { role: "CF", x: 37, y: 80 }, { role: "CF", x: 63, y: 80 }],
  "3-5-1-1": [GK, ...back3(), { role: "LM", x: 10, y: 52 }, { role: "CM", x: 32, y: 48 }, { role: "DM", x: 50, y: 42 }, { role: "CM", x: 68, y: 48 }, { role: "RM", x: 90, y: 52 }, { role: "AM", x: 50, y: 66 }, { role: "CF", x: 50, y: 82 }],
  "3-2-3-2": [GK, ...back3(), { role: "CM", x: 36, y: 48 }, { role: "CM", x: 64, y: 48 }, { role: "LW", x: 18, y: 66 }, { role: "AM", x: 50, y: 66 }, { role: "RW", x: 82, y: 66 }, { role: "CF", x: 37, y: 82 }, { role: "CF", x: 63, y: 82 }],
  "5-3-2": [GK, ...back5(), { role: "CM", x: 28, y: 50 }, { role: "CM", x: 50, y: 46 }, { role: "CM", x: 72, y: 50 }, { role: "CF", x: 37, y: 79 }, { role: "CF", x: 63, y: 79 }],
  "5-4-1": [GK, ...back5(), { role: "LM", x: 14, y: 56 }, { role: "CM", x: 38, y: 50 }, { role: "CM", x: 62, y: 50 }, { role: "RM", x: 86, y: 56 }, { role: "CF", x: 50, y: 80 }],
  "5-2-1-2": [GK, ...back5(), { role: "DM", x: 36, y: 46 }, { role: "DM", x: 64, y: 46 }, { role: "AM", x: 50, y: 64 }, { role: "CF", x: 37, y: 81 }, { role: "CF", x: 63, y: 81 }],
  "5-2-2-1": [GK, ...back5(), { role: "CM", x: 36, y: 48 }, { role: "CM", x: 64, y: 48 }, { role: "AM", x: 34, y: 66 }, { role: "AM", x: 66, y: 66 }, { role: "CF", x: 50, y: 82 }],
  "5-1-2-1-1": [GK, ...back5(), { role: "DM", x: 50, y: 42 }, { role: "CM", x: 36, y: 54 }, { role: "CM", x: 64, y: 54 }, { role: "AM", x: 50, y: 66 }, { role: "CF", x: 50, y: 82 }],
  "5-2-3": [GK, ...back5(), { role: "CM", x: 36, y: 48 }, { role: "CM", x: 64, y: 48 }, { role: "LW", x: 18, y: 75 }, { role: "CF", x: 50, y: 81 }, { role: "RW", x: 82, y: 75 }],
  "3-3-1-3": [GK, ...back3(), { role: "CM", x: 28, y: 48 }, { role: "CM", x: 50, y: 44 }, { role: "CM", x: 72, y: 48 }, { role: "AM", x: 50, y: 66 }, { role: "LW", x: 18, y: 83 }, { role: "CF", x: 50, y: 84 }, { role: "RW", x: 82, y: 83 }],
  "3-1-2-1-3": [GK, ...back3(), { role: "DM", x: 50, y: 42 }, { role: "CM", x: 36, y: 54 }, { role: "CM", x: 64, y: 54 }, { role: "AM", x: 50, y: 66 }, { role: "LW", x: 18, y: 83 }, { role: "CF", x: 50, y: 84 }, { role: "RW", x: 82, y: 83 }],
};
export const FORMATION_NAMES = Object.keys(FORMATIONS);
/** For names from outside. `in` would also accept inherited keys such as "constructor". */
export const isFormation = (name: string) => Object.hasOwn(FORMATIONS, name);

/**
 * Formations renamed after squads were saved. `slotMap[oldIndex]` is the slot the player moves to
 * in the new layout, so saved squads keep each player in the same role.
 */
const RENAMED_FORMATIONS: Record<string, { to: string; slotMap: number[] }> = {
  // Old 3-3-3-1 slots: GK, 3 CB, 3 CM, LW, AM, RW, CF. New 3-3-1-3 slots: GK, 3 CB, 3 CM, AM, LW, CF, RW.
  "3-3-3-1": { to: "3-3-1-3", slotMap: [0, 1, 2, 3, 4, 5, 6, 8, 7, 10, 9] },
};

/** Maps a stored formation name and its slot array onto a formation that still exists. */
export function normalizeFormation<T>(formation: string, slots: T[]): { formation: string; slots: (T | null)[] } {
  const renamed = Object.hasOwn(RENAMED_FORMATIONS, formation) ? RENAMED_FORMATIONS[formation] : undefined;
  if (!renamed) return { formation, slots };
  const moved: (T | null)[] = Array(11).fill(null);
  slots.forEach((s, i) => {
    const to = renamed.slotMap[i];
    if (to !== undefined) moved[to] = s;
  });
  return { formation: renamed.to, slots: moved };
}

/** The in-game formation screen: eight tabs, each listing its formations in the game's order. */
export const FORMATION_TABS: { key: string; names: string[] }[] = [
  { key: "4-4-2", names: ["4-4-2", "4-1-2-1-2", "4-3-1-2", "4-2-2-2", "4-4-1-1", "4-1-3-2"] },
  { key: "4-5-1", names: ["4-5-1", "4-1-4-1", "4-2-3-1", "4-3-2-1"] },
  { key: "4-3-3", names: ["4-3-3", "4-1-2-3", "4-2-1-3"] },
  { key: "5-3-2", names: ["5-3-2", "5-2-1-2"] },
  { key: "5-2-3", names: ["5-2-3", "5-2-2-1"] },
  { key: "5-4-1", names: ["5-4-1", "5-1-2-1-1"] },
  { key: "3-5-2", names: ["3-5-2", "3-2-3-2", "3-1-4-2", "3-4-1-2", "3-5-1-1"] },
  { key: "3-4-3", names: ["3-4-3", "3-4-2-1", "3-1-2-1-3", "3-3-1-3"] },
];

const GROUP: Record<string, "GK" | "DEF" | "MID" | "ATT"> = {
  GK: "GK", CB: "DEF", LB: "DEF", RB: "DEF", LWB: "DEF", RWB: "DEF",
  DM: "MID", CM: "MID", AM: "MID", LM: "MID", RM: "MID",
  LW: "ATT", RW: "ATT", SS: "ATT", CF: "ATT",
};
export const positionGroup = (pos: string) => GROUP[pos] ?? "MID";

/** Close-enough roles that a player can cover without a big drop. */
export const NEIGHBOURS: Record<string, string[]> = {
  LB: ["LWB", "LM", "CB"], RB: ["RWB", "RM", "CB"], LWB: ["LB", "LM"], RWB: ["RB", "RM"], CB: ["DM", "LB", "RB"],
  DM: ["CM", "CB"], CM: ["DM", "AM"], AM: ["CM", "SS"], LM: ["LW", "LB", "LWB", "CM"], RM: ["RW", "RB", "RWB", "CM"],
  LW: ["LM", "SS", "CF"], RW: ["RM", "SS", "CF"], SS: ["CF", "AM"], CF: ["SS"],
};

/** Primary positions whose players can "adapt" to `role` (a close neighbour), e.g. adaptersTo("RB") includes RWB, RM, CB. */
export const adaptersTo = (role: string): string[] => role === "GK" ? [] : Object.entries(NEIGHBOURS).filter(([pos, n]) => pos !== role && n.includes(role)).map(([pos]) => pos);

export type Fit = "natural" | "secondary" | "adapted" | "out";
export function slotFit(role: string, pos: string, secPos?: string | null): Fit {
  if (pos === role) return "natural";
  if (secPos && secPos.split(/[,/ ]+/).includes(role)) return "secondary";
  if (role === "GK" || pos === "GK") return "out";
  if (NEIGHBOURS[pos]?.includes(role)) return "adapted";
  return "out";
}
export const FIT_LABEL: Record<Fit, string> = {
  natural: "Natural position",
  secondary: "Secondary position",
  adapted: "Can adapt",
  out: "Out of position",
};
