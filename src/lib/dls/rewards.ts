/** Decodes the game's own reward data for season passes, events, drafts and classic tours. */

export type Rarity = "common" | "rare" | "legendary";
export type RewardItem = { label: string; rarity?: Rarity; playerId?: number };
export type RawReward = Record<string, unknown> | null | undefined;

const RARITIES: Rarity[] = ["common", "rare", "legendary"];
/** Singular and plural names of the things a reward can hold. */
const NAMES: Record<string, [string, string]> = {
  Agents: ["agent", "agents"],
  Scouts: ["scout", "scouts"],
  Physios: ["physio", "physios"],
  FormBoosts: ["form boost", "form boosts"],
  DreamPointBoost: ["DP boost", "DP boosts"],
  FitnessCoaches: ["fitness coach", "fitness coaches"],
  TechnicalCoaches: ["technical coach", "technical coaches"],
  SpecialCoaches: ["special coach", "special coaches"],
  GKCoaches: ["GK coach", "GK coaches"],
  DreamStarAgents: ["Dream Star agent", "Dream Star agents"],
  DynamicStarAgents: ["Dynamic Star agent", "Dynamic Star agents"],
  Coins: ["coin", "coins"],
  Gems: ["gem", "gems"],
  DreamPoints: ["DP", "DP"],
};
const nf = new Intl.NumberFormat("en-AU");
const capital = (s: string) => s[0].toUpperCase() + s.slice(1);
const words = (key: string) => key.replace(/([a-z])([A-Z])/g, "$1 $2").toLowerCase();
const CURRENCY = new Set(["Coins", "Gems", "DreamPoints"]);

/**
 * Staff and boosts are stored as [common, rare, legendary] counts, currencies as a number, a special player as a card id and
 * an accessory as an item id. Text and flags are the game's internal switches, so they are skipped.
 */
export function decodeReward(raw: RawReward): RewardItem[] {
  if (!raw || typeof raw !== "object") return [];
  return Object.entries(raw).flatMap(([key, value]): RewardItem[] => {
    const [one, many] = NAMES[key] ?? [words(key), words(key)];
    if (Array.isArray(value)) {
      return value.flatMap((n, i) => (n > 0 && RARITIES[i] ? [{ label: capital(`${n > 1 ? `${n} ` : ""}${RARITIES[i]} ${n > 1 ? many : one}`), rarity: RARITIES[i] }] : [])).reverse();
    }
    if (typeof value !== "number" || value <= 0) return [];
    if (key === "SpecialPlayer") return [{ label: "Special player", playerId: value }];
    if (key === "ManagerAccessory") return [{ label: "Manager accessory" }];
    if (CURRENCY.has(key)) return [{ label: `${nf.format(value)} ${value === 1 ? one : many}` }];
    return [{ label: capital(value > 1 ? `${value} ${many}` : one) }];
  }).sort((a, b) => Number(/ (coins?|gems?|DP)$/.test(a.label)) - Number(/ (coins?|gems?|DP)$/.test(b.label)));
}

export type PassTier = { tier: number; standard: RewardItem[]; premium: RewardItem[] };
type RawTier = Record<string, unknown>;
export type RawPrizes = { Standard?: RawTier[]; Premium?: RawTier[] } | null;

const tierItems = (t: RawTier | undefined) => [...decodeReward(t?.Reward as RawReward), ...decodeReward(t?.SecondaryReward as RawReward)];

export function passTiers(prizes: RawPrizes): PassTier[] {
  const [s, p] = [prizes?.Standard ?? [], prizes?.Premium ?? []];
  return Array.from({ length: Math.max(s.length, p.length) }, (_, i) => ({ tier: i + 1, standard: tierItems(s[i]), premium: tierItems(p[i]) }));
}

/** Coins and gems across a whole track. */
export function passCurrency(tiers: RawTier[] | undefined): { coins: number; gems: number } {
  const sum = (key: string) =>
    (tiers ?? []).reduce((n, t) => n + [t.Reward, t.SecondaryReward].reduce<number>((m, r) => m + (Number((r as Record<string, unknown> | undefined)?.[key]) || 0), 0), 0);
  return { coins: sum("Coins"), gems: sum("Gems") };
}

const MEDALS = ["Bronze", "Silver", "Gold", "Diamond", "Obsidian"] as const;
export type Medal = { medal: (typeof MEDALS)[number]; need: string | null; items: RewardItem[] };
export type Competition = {
  type: number | null;
  rewards: { Reward?: RawReward }[] | null;
  wins: Record<string, number> | null;
  points: Record<string, number> | null;
  streak: Record<string, number> | null;
};

/** The competition type whose medals are earned by number of wins. */
export const CHALLENGE = 2;
/** The game's competition types: 0 knockout, 1 world tournament, 2 challenge, 3 points, 4 win streak. */
export const FORMATS: Record<number, string> = { 0: "Knockout", 1: "World tournament", 2: "Challenge", 3: "Points", 4: "Win streak" };
const FINALS: Record<string, string> = { Gold: "Win the final", Silver: "Reach the final", Bronze: "Reach the semi-final" };

function medalNeed(c: Competition, medal: string): string | null {
  if (c.type === 0 || c.type === 1) return FINALS[medal] ?? null;
  const n = (c.type === 2 ? c.wins : c.type === 3 ? c.points : c.type === 4 ? c.streak : null)?.[medal];
  if (!n) return null;
  return c.type === 2 ? `${n} ${n === 1 ? "win" : "wins"}` : c.type === 3 ? `${n} points` : `${n} wins in a row`;
}

/** Medal rewards, best first. The game stores them bronze first. */
export const medals = (c: Competition): Medal[] =>
  (c.rewards ?? [])
    .slice(0, MEDALS.length)
    .map((r, i) => ({ medal: MEDALS[i], need: medalNeed(c, MEDALS[i]), items: decodeReward(r.Reward) }))
    .filter((m) => m.items.length > 0)
    .reverse();

export type RawEntry = { Rules?: Record<string, unknown>; TeamFees?: number[]; MaxEntries?: number } | null;

/** What a squad needs before it can enter. A rule this site can't read is flagged, never dropped silently. */
export function entryRules(entry: RawEntry): string[] {
  const out: string[] = [];
  for (const [key, value] of Object.entries(entry?.Rules ?? {})) {
    const v = value as number & { Count?: number; Rating?: number };
    if (key === "MinTeamRating" && v > 0) out.push(`Team rating ${v}+`);
    else if (key === "MinStadiumCapacity" && v > 0) out.push(`Stadium with ${nf.format(v)}+ seats`);
    else if (key === "PlayerRatings" && v?.Count) out.push(`${v.Count} ${v.Count === 1 ? "player" : "players"} rated ${v.Rating}+`);
    else if (key !== "PlayerRatings" && (typeof value === "number" ? value > (key === "RequiredFormation" ? -1 : 0) : !!v?.Count) && !out.includes("Another rule shown in the game")) out.push("Another rule shown in the game");
  }
  return out;
}

/** The fee can differ between entries, so a range is shown when it does. */
export function entryFee(entry: RawEntry): string | null {
  const fees = (entry?.TeamFees ?? []).filter((n) => n > 0);
  if (!fees.length) return null;
  const [lo, hi] = [Math.min(...fees), Math.max(...fees)];
  return `${lo === hi ? nf.format(lo) : `${nf.format(lo)}–${nf.format(hi)}`} coins`;
}

/** Coins paid for each match, whatever the medal. */
export function matchCoins(r: Record<string, number> | null): string | null {
  const parts = ([["WinGame", "win"], ["DrawGame", "draw"], ["LoseGame", "loss"], ["Goals", "goal"], ["CleanSheet", "clean sheet"]] as const).flatMap(([k, label]) => (r?.[k] ? [`${label} ${r[k]}`] : []));
  return parts.length ? parts.join(", ") : null;
}
