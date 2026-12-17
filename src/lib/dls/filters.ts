import { z } from "zod";
import { OUTFIELD_STATS, POSITIONS } from "./stats";

export const SORTS = ["ovr", "total", "name", "age", "height", "newest", ...OUTFIELD_STATS, "gkr", "gkh"] as const;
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

export const playerFilterSchema = z.object({
  q: z.string().trim().max(80).optional().catch(undefined),
  pos: csv.transform((a) => a.filter((p) => (POSITIONS as readonly string[]).includes(p))),
  secPos: csv.transform((a) => a.filter((p) => (POSITIONS as readonly string[]).includes(p))),
  canPlay: csv.transform((a) => a.filter((p) => (POSITIONS as readonly string[]).includes(p))),
  adaptable: csv.transform((a) => a.filter((p) => (POSITIONS as readonly string[]).includes(p))),
  card: csv,
  team: csv,
  country: csv,
  foot: z.enum(["Left", "Right", "Both"]).optional().catch(undefined),
  ovrMin: int(0, 100),
  ovrMax: int(0, 100),
  heightMin: int(140, 230),
  heightMax: int(140, 230),
  ageMin: int(14, 60),
  ageMax: int(14, 60),
  birthYearMin: int(1950, 2015),
  birthYearMax: int(1950, 2015),
  market: bool,
  retired: bool,
  retiredOnly: bool,
  special: bool,
  ...statMins,
  sort: z.enum(SORTS).optional().catch(undefined),
  dir: z.enum(["asc", "desc"]).optional().catch(undefined),
  page: z.coerce.number().int().min(1).max(2000).optional().catch(undefined),
  limit: z.coerce.number().int().min(1).max(100).optional().catch(undefined),
});
export type PlayerFilters = z.infer<typeof playerFilterSchema>;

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
  return playerFilterSchema.parse(obj);
}

/** Stable cache key: sorted, empty values dropped. */
export function filtersKey(f: PlayerFilters): string {
  return Object.entries(f)
    .filter(([, v]) => v !== undefined && !(Array.isArray(v) && v.length === 0))
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([k, v]) => `${k}=${Array.isArray(v) ? [...v].sort().join(",") : v}`)
    .join("&");
}
