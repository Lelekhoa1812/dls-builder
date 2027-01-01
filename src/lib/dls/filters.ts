import { z } from "zod";
import { cleanText } from "@/lib/ids";
import { OUTFIELD_STATS, POSITIONS } from "./stats";

export const SORTS = ["ovr", "potential", "total", "name", "age", "height", "weight", "newest", ...OUTFIELD_STATS, "gkr", "gkh"] as const;
export type SortKey = (typeof SORTS)[number];

const csv = z
  .union([z.string(), z.array(z.string())])
  .optional()
  .transform((v) => (v == null ? [] : (Array.isArray(v) ? v : v.split(",")).map((s) => s.trim()).filter(Boolean)));
const int = (min: number, max: number) => z.coerce.number().int().min(min).max(max).optional().catch(undefined);
const bool = z
  .enum(["1", "0", "true", "false"])
  .optional()
  .catch(undefined)
  .transform((v) => (v == null ? undefined : v === "1" || v === "true"));

const statMins = Object.fromEntries([...OUTFIELD_STATS, "gkr", "gkh"].map((s) => [`min_${s}`, int(0, 100)])) as Record<
  `min_${(typeof OUTFIELD_STATS)[number] | "gkr" | "gkh"}`,
  ReturnType<typeof int>
>;

const ALL_STATS = [...OUTFIELD_STATS, "gkr", "gkh"] as const;
const maxStats = Object.fromEntries(ALL_STATS.map((s) => [`max_${s}`, int(0, 100)])) as Record<`max_${(typeof ALL_STATS)[number]}`, ReturnType<typeof int>>;
/** Name-fragment filters: a short plain string, no wildcards (the server escapes them). */
const frag = z.string().trim().max(30).optional().catch(undefined);
/** "spe:1,acc:1,con:0.5": a weighted sum of stats used as the sort key. Unknown stats and non-positive weights are dropped. */
const mix = z
  .string()
  .max(120)
  .optional()
  .catch(undefined)
  .transform((v) => {
    if (!v) return undefined;
    const parts = v
      .split(",")
      .map((x) => x.split(":"))
      .map(([k, w]) => [k?.trim().toLowerCase(), w === undefined ? 1 : Number(w)] as const)
      .filter(([k, w]) => (ALL_STATS as readonly string[]).includes(k) && Number.isFinite(w) && w > 0 && w <= 10);
    return parts.length ? [...new Map(parts).entries()].map(([k, w]) => `${k}:${w}`).join(",") : undefined;
  });

export const playerFilterSchema = z.object({
  q: z.string().trim().max(80).optional().catch(undefined),
  pos: csv.transform((a) => a.filter((p) => (POSITIONS as readonly string[]).includes(p))),
  secPos: csv.transform((a) => a.filter((p) => (POSITIONS as readonly string[]).includes(p))),
  canPlay: csv.transform((a) => a.filter((p) => (POSITIONS as readonly string[]).includes(p))),
  adaptable: csv.transform((a) => a.filter((p) => (POSITIONS as readonly string[]).includes(p))),
  card: csv,
  team: csv,
  country: csv,
  notCard: csv,
  notTeam: csv,
  notCountry: csv,
  /** With `team`: also the cards of anyone who used to play for that club. */
  exPlayers: bool,
  onePerPlayer: bool,
  foot: z.enum(["Left", "Right", "Both"]).optional().catch(undefined),
  ovrMin: int(0, 100),
  ovrMax: int(0, 100),
  heightMin: int(140, 230),
  heightMax: int(140, 230),
  ageMin: int(14, 60),
  ageMax: int(14, 60),
  birthYearMin: int(1950, 2015),
  birthYearMax: int(1950, 2015),
  weightMin: int(30, 150),
  weightMax: int(30, 150),
  jersey: int(0, 99),
  birthMonth: int(1, 12),
  hasSecPos: bool,
  nameStarts: frag,
  nameEnds: frag,
  firstStarts: frag,
  lastStarts: frag,
  nameNot: csv,
  nameLenMin: int(1, 60),
  nameLenMax: int(1, 60),
  mix,
  market: bool,
  retired: bool,
  retiredOnly: bool,
  special: bool,
  /** Cards that first appeared in this roster version, e.g. "v122026". */
  newIn: z.string().regex(/^v\d{6}$/).optional().catch(undefined),
  ...statMins,
  ...maxStats,
  sort: z.enum(SORTS).optional().catch(undefined),
  dir: z.enum(["asc", "desc"]).optional().catch(undefined),
  page: z.coerce.number().int().min(1).max(2000).optional().catch(undefined),
  limit: z.coerce.number().int().min(1).max(100).optional().catch(undefined),
});
/**
 * Rules on top of the plain filters (which must all match): every `allOf` group, at least one `anyOf` group, and no
 * `noneOf` group. A group is filters that must all match, and may hold rules of its own. Only server code sets these:
 * the URL parser drops unknown keys.
 */
export const RULE_KEYS = ["allOf", "anyOf", "noneOf"] as const;
export type PlayerFilters = z.infer<typeof playerFilterSchema> & { [K in (typeof RULE_KEYS)[number]]?: PlayerFilters[] };

export function parseFilters(input: Record<string, string | string[] | undefined> | URLSearchParams): PlayerFilters {
  const obj: Record<string, string | string[]> = {};
  if (input instanceof URLSearchParams) {
    for (const k of new Set(input.keys())) {
      const all = input.getAll(k);
      obj[k] = all.length > 1 ? all : all[0];
    }
  } else {
    for (const [k, v] of Object.entries(input)) if (v !== undefined) obj[k] = v;
  }
  for (const [k, v] of Object.entries(obj)) obj[k] = Array.isArray(v) ? v.map(cleanText) : cleanText(v);
  return playerFilterSchema.parse(obj);
}

/** Stable cache key: sorted, empty values dropped. */
export function filtersKey(f: PlayerFilters): string {
  return Object.entries(f)
    .filter(([, v]) => v !== undefined && !(Array.isArray(v) && v.length === 0))
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([k, v]) => `${k}=${(RULE_KEYS as readonly string[]).includes(k) ? JSON.stringify((v as PlayerFilters[]).map(filtersKey)) : Array.isArray(v) ? [...v].sort().join(",") : v}`)
    .join("&");
}
