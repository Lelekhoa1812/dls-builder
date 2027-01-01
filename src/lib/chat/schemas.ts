import { z } from "zod";
import { RULE_KEYS } from "@/lib/dls/filters";
import { FORMATION_NAMES } from "@/lib/dls/formations";
import { POSITIONS } from "@/lib/dls/stats";
import { SORTS } from "@/lib/dls/filters";

/** Tool input schemas shared by the server (which declares tools) and the browser (which runs the builder tools). */

const POS_ALIASES: Record<string, string> = { ST: "CF", STRIKER: "CF", FW: "CF", CAM: "AM", CDM: "DM", LCB: "CB", RCB: "CB", GKP: "GK", LF: "LW", RF: "RW", LWF: "LW", RWF: "RW", CMF: "CM", DMF: "DM", AMF: "AM", LMF: "LM", RMF: "RM" };
/** Accepts common position spellings (ST, CAM, CDM...) and maps them to the DLS set. */
const position = z.preprocess((v) => (typeof v === "string" ? (POS_ALIASES[v.trim().toUpperCase()] ?? v.trim().toUpperCase()) : v), z.enum(POSITIONS));
const num = (min: number, max: number) => z.coerce.number().min(min).max(max);
/** Models sometimes send one value where a list is expected; accept both. */
const GROUPS: Record<string, string[]> = { MID: ["DM", "CM", "AM", "LM", "RM"], MIDFIELDER: ["DM", "CM", "AM", "LM", "RM"], DEF: ["CB", "LB", "RB", "LWB", "RWB"], DEFENDER: ["CB", "LB", "RB", "LWB", "RWB"], FWD: ["LW", "RW", "CF", "SS"], ATT: ["LW", "RW", "CF", "SS"], FORWARD: ["LW", "RW", "CF", "SS"], WINGER: ["LW", "RW"] };
/** Expands group words (MID, DEF, FWD...) into their positions before validation. */
const expandGroups = (v: unknown) =>
  Array.isArray(v) || typeof v === "string"
    ? ([] as unknown[])
        .concat(v)
        // "[LW, RW]" and '"LW","RW"' arrive as text: drop the brackets and quotes before splitting.
        .flatMap((x) => (typeof x === "string" ? x.replace(/[[\]"']/g, " ").split(/\s*[,;/|]\s*|\s+/).filter(Boolean) : [x]))
        .flatMap((x) => (typeof x === "string" && GROUPS[x.trim().toUpperCase()]) || [x])
    : v;
const list = <T extends z.ZodType>(item: T) => z.union([z.array(item), item.transform((v) => [v] as z.infer<T>[])]);
/** Some models send arrays/objects as JSON text ("[{...}]"); parse it before validating. */
const jsonish = <T extends z.ZodType>(schema: T) =>
  z.preprocess((v) => {
    if (typeof v !== "string" || !/^\s*[[{]/.test(v)) return v;
    try {
      return JSON.parse(v);
    } catch {
      // Models sometimes drop the final bracket(s); close them and try once more.
      const open = (v.match(/[[{]/g) ?? []).length - (v.match(/[\]}]/g) ?? []).length;
      if (open > 0 && open <= 3) {
        for (const tail of ["]", "}]", "]}", "}}]", "}]}"]) {
          try {
            return JSON.parse(v + tail);
          } catch {
            /* try the next */
          }
        }
      }
      return v;
    }
  }, schema);
/** Models sometimes join several names into one comma-separated string and repeat names; split and de-duplicate. */
const names = z.preprocess((v) => {
  const parts = ([] as unknown[]).concat(v ?? []).flatMap((x) => (typeof x === "string" ? x.replace(/^\s*\[|\]\s*$/g, "").split(/\s*[,;\n]\s*/) : [x])).map((x) => (typeof x === "string" ? x.trim().replace(/^["']|["']$/g, "").trim() : x)).filter((x) => x !== "");
  return v === undefined ? undefined : [...new Set(parts)];
}, z.array(z.string()));
export const STAT_KEYS = ["spe", "acc", "sta", "str", "con", "pas", "sho", "tac", "gkr", "gkh"] as const;

const baseFilterFields = {
  q: z.string().max(80).optional().describe("Name search. Accent-insensitive; every word must appear somewhere in the player's name (AND). 'kvara' finds Kvaratskhelia."),
  pos: z.preprocess(expandGroups, list(position)).optional().describe("Primary position(s). OR within the list. Secondary positions are NOT searched. For a group pass ALL its positions: midfielders = [DM,CM,AM,LM,RM], defenders = [CB,LB,RB,LWB,RWB], forwards = [LW,RW,CF,SS], wingers = [LW,RW]. Group words MID, DEF, FWD, ATT are also accepted."),
  secPos: z.preprocess(expandGroups, list(position)).optional().describe("SECONDARY position is one of these (the second position printed on the card). Use for 'players whose second position is RB'."),
  canPlay: z.preprocess(expandGroups, list(position)).optional().describe("Can play there naturally: primary OR secondary position is one of these. Best for 'who can play RB' or 'plays CM or AM'."),
  adaptable: z.preprocess(expandGroups, list(position)).optional().describe("Can ADAPT to these positions: primary is a close neighbour (e.g. RWB/RM/CB for RB) but it is neither their primary nor secondary. Slightly worse fit than natural/secondary."),
  card: names.optional().describe("Card type(s) by label or key, e.g. 'Dream Star 26', 'classic', 'normal'. Resolved against the real list."),
  team: names.optional().describe("Club or national team names as the user says them ('Real Madrid', 'man city', 'Brazil'). Resolved to stored names; check `resolved` in the result."),
  country: names.optional().describe("Player nationality, e.g. 'Brazil'. Different from `team`: a Brazilian can play for a club."),
  exPlayers: z.boolean().optional().describe("With `team`: also everyone who has PLAYED FOR that club before (legends and special cards included). true for 'ex-players', 'former', 'legends', 'anyone who has played for'. Omit for the current squad."),
  notTeam: names.optional().describe("Exclude these clubs or national teams ('no Premier League' means listing every Premier League club: list_teams league 'Premier'). Resolved like team."),
  notCountry: names.optional().describe("Exclude these nationalities ('no Brazilians' = notCountry ['Brazil'])."),
  notCard: names.optional().describe("Exclude these card types ('no legends' = notCard ['classic'])."),
  onePerPlayer: z.boolean().optional().describe("true = one card per real person (the best by the sort), so a player with several cards does not fill the list."),
  foot: z.enum(["Left", "Right", "Both"]).optional(),
  ovrMin: num(0, 100).optional().describe("Minimum card OVR (integer, 0-100, inclusive)."),
  ovrMax: num(0, 100).optional(),
  heightMin: num(140, 230).optional().describe("Centimetres."),
  heightMax: num(140, 230).optional(),
  ageMin: num(14, 60).optional().describe("Age = current calendar year minus birth year."),
  ageMax: num(14, 60).optional(),
  birthYearMin: num(1950, 2015).optional().describe("Born in or after this year. Use for \"born in 1990\" (birthYearMin 1990 AND birthYearMax 1990) instead of guessing ages; you do not know the current year."),
  birthYearMax: num(1950, 2015).optional().describe("Born in or before this year."),
  nameStarts: z.string().max(30).optional().describe("The card's DISPLAY name (as shown, e.g. 'Nico Williams') starts with this text, accent-insensitive. Use for 'name starts with A' / 'first letter B'. For first or last name only use firstStarts / lastStarts."),
  firstStarts: z.string().max(30).optional().describe("First name starts with this. Single-name players (Rodri, Neymar) have a first name equal to the whole name."),
  lastStarts: z.string().max(30).optional().describe("Last name starts with this."),
  nameEnds: z.string().max(30).optional().describe("Display name ends with this ('ends in -inho', 'ending with son')."),
  nameNot: names.optional().describe("Words the name must NOT contain (each excluded). Use for 'not named Silva'."),
  nameLenMin: num(1, 60).optional().describe("Minimum characters in the display name (for 'short names' use nameLenMax)."),
  nameLenMax: num(1, 60).optional(),
  weightMin: num(30, 150).optional().describe("Kilograms."),
  weightMax: num(30, 150).optional(),
  jersey: num(0, 99).optional().describe("Shirt number. Only about half the cards have one."),
  birthMonth: num(1, 12).optional().describe("Born in this calendar month (1-12). Only cards with a known birth month match."),
  hasSecPos: z.boolean().optional().describe("true = has a second position, false = has none."),
  maxStats: z
    .object(Object.fromEntries(STAT_KEYS.map((k) => [k, num(0, 100).optional()])) as Record<(typeof STAT_KEYS)[number], z.ZodOptional<z.ZodCoercedNumber<unknown>>>)
    .partial()
    .optional()
    .describe("Maximum value per stat (0-100): hidden gems with low speed, slow strong defenders, { spe: 60 }."),
  mix: z.string().max(120).optional().describe("Sort by a weighted sum of stats instead of one key, 'stat:weight' comma separated, e.g. 'spe:1,acc:1' (pace), 'con:1,pas:1,sho:0.5' (playmaking). Overrides sort."),
  market: z.boolean().optional().describe("Transfer-market flag. true = only cards currently on the market (buyable), false = only cards not on it. Omit = both."),
  special: z.boolean().optional().describe("Card class. true = special cards only (any card type except 'normal': champion, dream star, classic, team of the year...), false = normal/standard cards only. Omit = both. For one specific special card type use `card` instead."),
  retired: z.boolean().optional().describe("Retired/removed cards are hidden by default. Pass true to include them ALONGSIDE current players."),
  retiredOnly: z.boolean().optional().describe("true = ONLY retired legends / removed cards (use for \"retired legends\", \"icons\", \"old greats\")."),
  minStats: z
    .object(Object.fromEntries(STAT_KEYS.map((k) => [k, num(0, 100).optional()])) as Record<(typeof STAT_KEYS)[number], z.ZodOptional<z.ZodCoercedNumber<unknown>>>)
    .partial()
    .optional()
    .describe("Minimum value per stat on the in-game 0-100 scale, e.g. { spe: 85, sho: 80 }. Goalkeepers use gkr/gkh."),
  sort: z.enum(SORTS).optional().describe("Sort key. Default ovr. Stat keys sort by that stat; 'potential' is the overall when fully developed; 'newest' sorts by id."),
  dir: z.enum(["asc", "desc"]).optional().describe("Default desc (asc for name and age: youngest first)."),
};

// ---- OR, NOT and nested rules -----------------------------------------------------------------------------------

const NOT_IN_GROUP = new Set(["sort", "dir", "mix", "onePerPlayer", "retired", "retiredOnly"]);
export type FilterGroup = FilterFields & { [K in (typeof RULE_KEYS)[number]]?: FilterGroup[] };
type FilterFields = z.infer<z.ZodObject<typeof baseFilterFields>>;
const groupFields = Object.fromEntries(Object.entries(baseFilterFields).filter(([k]) => !NOT_IN_GROUP.has(k)));
const saysSomething = (v: unknown): boolean => (Array.isArray(v) ? v.length > 0 : v && typeof v === "object" ? Object.values(v).some(saysSomething) : v !== undefined && v !== "");
/** Strict, and never empty: a mistyped or missing filter in an OR branch would silently match every card. */
const groupSchema = (depth: number): z.ZodType<FilterGroup> =>
  z
    .strictObject({ ...groupFields, ...(depth > 0 ? Object.fromEntries(RULE_KEYS.map((k) => [k, groupList(depth - 1).optional()])) : {}) })
    .refine((g) => Object.values(g).some(saysSomething), "An empty rule would match every card.") as unknown as z.ZodType<FilterGroup>;
function groupList(depth: number) {
  return z.preprocess((v) => {
    const x = typeof v === "string" ? safeJson(v) : v;
    // One group sent on its own, without the list around it.
    return x && typeof x === "object" && !Array.isArray(x) ? [x] : (x ?? undefined);
  }, z.array(z.lazy(() => groupSchema(depth))).max(8));
}
function safeJson(v: string): unknown {
  try {
    return JSON.parse(v);
  } catch {
    return v;
  }
}
/**
 * The model is shown a plain list of objects: spelling every filter out again at each level would swamp the prompt. The
 * contents are checked here, so a wrong field name comes back as an error it can correct.
 */
const rules = (describe: string) =>
  z
    .preprocess((v) => (v == null || v === "" ? undefined : v), z.array(z.record(z.string(), z.unknown())).or(z.record(z.string(), z.unknown())).or(z.string()).optional())
    .transform((v, ctx): FilterGroup[] | undefined => {
      if (v === undefined) return undefined;
      const parsed = groupList(1).safeParse(v);
      if (parsed.success) return parsed.data as FilterGroup[];
      for (const i of parsed.error.issues.slice(0, 4)) ctx.addIssue({ code: "custom", message: `rule ${i.path.join(".")}: ${i.message}` });
      return z.NEVER;
    })
    .optional()
    .describe(describe);

export const filterFields = {
  ...baseFilterFields,
  anyOf: rules("OR. A card must match AT LEAST ONE of these groups. Each group is an object of these same filters, all of which it must meet, e.g. [{country:['Brazil']},{team:['Arsenal']}] = Brazilian OR at Arsenal; [{pos:['CB'],heightMin:188},{minStats:{str:85}}]."),
  allOf: rules("AND of several rules, for (A or B) AND (C or D): [{anyOf:[A,B]},{anyOf:[C,D]}]."),
  noneOf: rules("NOT. Cards matching any of these groups are removed, e.g. [{team:['Real Madrid'],ovrMin:88}] = not (at Real Madrid AND 88+). A limit on only SOME players goes here, not in a top-level filter: 'no goalkeepers over 30' = [{pos:['GK'],ageMin:31}]."),
};

const FACETS = ["pos", "secPos", "team", "country", "card", "foot", "birthYear", "ovr"] as const;
export const searchPlayersInput = z.object({
  ...filterFields,
  limit: z.preprocess((v) => (v !== undefined && v !== null && v !== "" && Number.isFinite(Number(v)) ? Math.min(50, Math.max(1, Math.round(Number(v)))) : v), num(1, 50)).optional().describe("Rows per page, default 10, max 50 (larger values are clamped). Walk the whole list with page; pageInfo says how many pages there are."),
  page: num(1, 400).optional().describe("1-based page number. The result's pageInfo.nextPage is the next one."),
  withStats: z.boolean().optional().describe("Include the full 0-100 stat line for each row. Default false (saves tokens)."),
  countOnly: z.boolean().optional().describe("true = return only total and facets, no rows. Cheapest way to size a pool or test a filter."),
  facet: z.enum(FACETS).optional().describe("Also count ALL matching cards (not just this page) grouped by this field, e.g. facet 'pos' shows how many of the matches play each position. Use it to see where a filter set has depth before building."),
});
export type SearchPlayersInput = z.infer<typeof searchPlayersInput>;
export type FilterInput = Pick<SearchPlayersInput, keyof typeof filterFields>;

export const formationName = z.string().describe(`One of: ${FORMATION_NAMES.join(", ")}.`);

/** A list that may arrive as "[1,2]" text or a lone number. */
const jsonishList = (v: unknown) => {
  if (typeof v === "string") {
    try {
      const j = JSON.parse(v);
      return Array.isArray(j) ? j : [j];
    } catch {
      return v.split(/[\s,;]+/).filter(Boolean);
    }
  }
  return typeof v === "number" ? [v] : v;
};
const ruleFilterFields = Object.fromEntries(Object.entries(filterFields).filter(([k]) => !["pos", "secPos", "canPlay", "adaptable", "sort", "dir", "mix", "q"].includes(k)));
/**
 * One per-position rule for optimize_xi / what_if. It covers slots (indexes in the formation) and/or roles (positions, any
 * formation); its filters REPLACE the same-named top-level filters for those slots; pin seats one named player there.
 */
const slotRule = z.object({
  slots: z.preprocess(jsonishList, z.array(z.coerce.number().int().min(0).max(10))).optional().describe("Exact slot indexes (0 = GK), only when you know the formation (get_formation). To place a named player in a ROLE use roles + pin instead: the formation is then chosen to fit him."),
  roles: z.preprocess(expandGroups, list(position)).optional().describe("Slot roles this rule covers in ANY formation, e.g. [CB] or [LW,RW]. Group words work."),
  pin: z.string().max(60).optional().describe("A player (by name) who MUST start here. With one slot he takes exactly that slot, at any fit; with roles he must start in one of those roles. Nobody else is considered for a pinned slot."),
  speedWeight: num(0, 1).optional().describe("Speed share of the objective for these slots only (0-1), overriding the top-level one."),
  emphasis: z.array(z.object({ stat: z.enum(["spe", "acc", "sta", "str", "con", "pas", "sho", "tac", "gkr", "gkh", "height"]), weight: num(0, 1) })).max(3).optional().describe("Stats to favour for these slots only, e.g. [{stat:'height',weight:0.5}] for tall centre-backs. Replaces the top-level objective there."),
  maxFit: z.enum(["natural", "secondary", "adapted"]).optional().describe("Fit limit for these slots only, overriding the top-level maxFit (e.g. adapted for one hard-to-fill role while the rest stay natural)."),
  ...ruleFilterFields,
}).describe("Filters here (country, team, card, age, OVR, height, minStats, nameStarts, lastStarts...) apply ONLY to the covered slots and replace the same top-level filter.");

const emphasisStat = z.enum(["spe", "acc", "sta", "str", "con", "pas", "sho", "tac", "gkr", "gkh", "height"]);
const optimizeFields = {
  ...Object.fromEntries(Object.entries(filterFields).filter(([k]) => k !== "pos")),
  speedWeight: z.preprocess((v) => (v === null || v === "" ? undefined : v), num(0, 1).optional()).optional().describe("How much speed counts against OVR. 1 = fastest, 0 = highest OVR, 0.5 = balanced. If the request names speed AND OVR (fastest and max OVR, quick but strong), use 0.5. Use 1 only when OVR is not mentioned; use 0 only when speed is not mentioned."),
  emphasis: z
    .array(
      z.object({
        stat: emphasisStat.describe("Stat to favour. height favours tall players."),
        weight: num(0, 1).describe("Share of the objective, 0-1 (the rest stays OVR)."),
        groups: z.array(z.enum(["GK", "DEF", "MID", "ATT"])).optional().describe("Only for these lines, e.g. ['DEF'] for tall defenders."),
      }),
    )
    .max(4)
    .optional()
    .describe("Other goals beyond speed: strong defence (str, DEF), tall XI (height), creative midfield (pas+con, MID), clinical attack (sho, ATT). Combine freely."),
  fromSquad: z.preprocess((v) => (v == null || v === "" ? undefined : /^(true|yes|1)$/i.test(String(v)) ? true : /^(false|no|0)$/i.test(String(v)) ? false : v), z.boolean().optional()).optional().describe("true = use ONLY the players already in the user's squad (XI and bench): which formation and arrangement gets the most from them. false = search the whole database."),
  onlyPlayers: names.optional().describe("Use ONLY these named players (a list the user typed) and arrange them in the best formation."),
  priority: z.preprocess((v) => (v == null || v === "" ? undefined : /rat|max|ovr|high/i.test(String(v)) ? "rating" : String(v).toLowerCase()), z.enum(["rating", "balanced"]).optional()).optional().describe("rating = highest squad OVR wins and position fit only breaks ties (use for 'maximise the rating'). balanced (default) = prefer natural positions, giving up a little OVR for them."),
  maxFit: z.enum(["natural", "secondary", "adapted"]).optional().describe("Default adapted (natural, second and close-neighbour positions). natural = only listed positions, secondary = also a listed second position."),
  formations: z.preprocess((v) => (typeof v === "string" ? v.replace(/[\[\]"']/g, "").split(/\s*,\s*/).filter(Boolean) : (v ?? undefined)), z.array(formationName).optional()).optional().describe("Formations to try. Default: every formation in the game."),
  benchSize: num(0, 8).optional(),
  maxPerTeam: z.coerce.number().int().min(1).max(11).optional().describe("At most this many players from one club (1 = every player from a different club). Cards with no club do not count as one club."),
  maxPerCountry: z.coerce.number().int().min(1).max(11).optional().describe("At most this many players of one nationality (1 = a different country for every player)."),
  mustInclude: names.optional().describe("Player names that must start if any slot allows it (found by name in the database)."),
  exclude: names.optional().describe("Player names that must not be used."),
  keepCurrent: z.boolean().optional().describe("true = keep every player already in the user's XI and only optimise the rest."),
  keepSlots: z.preprocess(jsonishList, z.array(z.coerce.number().int().min(0).max(10)).max(11)).optional().describe("Slot indexes (0-10) whose CURRENT player stays exactly where he is; everything else is optimised. Uses the user's current formation."),
  onlySlots: z.preprocess(jsonishList, z.array(z.coerce.number().int().min(0).max(10)).max(11)).optional().describe("Re-optimise ONLY these slot indexes (0-10); every other slot keeps its current player. Uses the user's current formation. The way to fix one or two positions without touching the rest."),
  slotRules: jsonish(z.array(slotRule).max(11)).optional().describe("Per-position control: each rule governs some slots or roles with its OWN filters, fit limit and/or a pinned player. Slots a rule does not cover use the top-level filters. See each field."),
};

export const serverToolInputs = {
  getPlayers: z.object({ ids: jsonish(z.array(z.coerce.number().int().positive()).min(1).max(10)) }),
  webSearch: z.object({
    query: z.string().min(3).max(300).describe("A public football / Dream League Soccer question or topic to look up on the web. Never include the user's personal details."),
    numResults: z.coerce.number().int().min(1).max(8).optional().describe("Default 4."),
    recentDays: z.coerce.number().int().min(1).max(3650).optional().describe("Only pages published in the last N days (for news, new cards, updates)."),
    domains: z.array(z.string().max(60)).max(5).optional().describe("Only these sites, e.g. ['wikipedia.org','transfermarkt.com','planetfootball.com']."),
  }),
  webRead: z.object({
    url: z.string().url().max(500).describe("A public page URL, normally one returned by web_search."),
    focus: names.optional().describe("Only keep passages mentioning these words (e.g. ['bald','shaved head']). Strongly recommended for long pages."),
  }),
  analyzePlayers: z.object({
    ...filterFields,
    groupBy: z.enum(["pos", "secPos", "team", "country", "card", "foot", "birthYear", "ovr"]).describe("What to group the matching cards by."),
    stat: z.enum(STAT_KEYS).optional().describe("Also average this stat (0-100) per group."),
    orderBy: z.enum(["n", "avgOvr", "maxOvr", "avgStat", "key"]).optional().describe("Default n (group size)."),
    dir: z.enum(["asc", "desc"]).optional(),
    minCount: z.coerce.number().int().min(1).max(500).optional().describe("Hide groups smaller than this (for averages that need a sample)."),
    limit: z.coerce.number().int().min(1).max(60).optional(),
  }),
  playerHistory: z.object({
    id: z.coerce.number().int().positive().optional(),
    name: z.string().max(60).optional().describe("Name to look up when you do not have an id."),
  }),
  similarPlayers: z.object({
    id: z.coerce.number().int().positive().optional(),
    name: z.string().max(60).optional(),
  }),
  versionMovers: z.object({
    version: z.string().max(12).optional().describe("Version key like v052026. Default: the newest game version."),
    direction: z.enum(["up", "down", "same", "new"]).optional().describe("up = biggest OVR gains (default), down = biggest drops, same = stats moved but the OVR did not, new = cards new in that version."),
    pos: z.preprocess(expandGroups, list(position)).optional(),
    limit: z.coerce.number().int().min(1).max(25).optional(),
  }),
  whatIf: z.object({
    strategies: z
      .array(
        z.object({
          label: z.string().max(40).describe("Short name for this option, e.g. 'no club limit' or 'max 2 per club'."),
          ...optimizeFields,
        }),
      )
      .min(2)
      .max(5)
      .describe("2-5 alternative plans to solve side by side. Each takes the same inputs as optimize_xi."),
  }),
  planTask: z.object({
    goal: z.string().max(240).describe("What the user wants, in one sentence."),
    intent: z.enum(["build_xi", "improve_squad", "find_players", "compare", "formation_advice", "explain", "research", "mixed"]).describe("The kind of job."),
    steps: z
      .array(z.object({ do: z.string().max(160).describe("One action, naming the tool."), tool: z.string().max(40).optional(), why: z.string().max(140).optional() }))
      .min(1)
      .max(10),
    constraints: z.array(z.string().max(120)).max(10).optional().describe("Every limit the user gave (club, country, age, market, formation, speed vs OVR)."),
    risks: z.array(z.string().max(120)).max(6).optional().describe("What could go wrong or be impossible, and the fallback."),
  }),
  findPlayers: z.object({
    names: names.pipe(z.array(z.string().min(2).max(60)).min(1).max(30)).describe("Player names as the user typed them, up to 30 (e.g. ['Messi','Mbappe','Dani Alves']). Accent-insensitive substring match on the name, so give a surname or full name; a misspelling returns not found, then retry that one with a shorter fragment."),
    perName: z.coerce.number().int().min(1).max(3).optional().describe("Best matches to return per name (default 1: the highest-rated card). Use 3 to see different cards of the same player."),
    retired: z.boolean().optional().describe("Include retired legends (default true, since legends are usually asked for by name)."),
  }),
  lookupNames: z.object({
    kind: z.enum(["team", "country", "card"]),
    query: z.string().max(60).describe("What the user said, e.g. 'man utd', 'ivory coast', 'dream star'."),
  }),
  listTeams: z.object({
    league: z.string().max(60).optional().describe("League name or part of it, e.g. 'La Liga', 'Premier'."),
    kind: z.enum(["club", "national", "allstar"]).optional(),
    query: z.string().max(60).optional(),
  }),
  explainFilters: z.object({ topic: z.string().max(60).optional().describe("Optional: a filter name such as 'team', 'age', 'minStats', 'sort', or 'all'.") }),
  getFormation: z.object({ name: formationName }),
  listFormations: z.object({}),
  rankFormations: z.object({
    top: z.coerce.number().int().min(1).max(12).optional(),
  }),
  suggestForSlot: z.object({
    slot: z.coerce.number().int().min(0).max(10).describe("Slot index 0-10 of the current formation (0 = GK)."),
    allowAdapted: z.boolean().optional().describe("Also include players who can adapt to the role. Default true."),
    limit: num(1, 15).optional(),
    ...Object.fromEntries(Object.entries(filterFields).filter(([k]) => k !== "pos")),
  }),
  getSquad: z.object({}),
  positionCoverage: z.object({
    ...Object.fromEntries(Object.entries(filterFields).filter(([k]) => k !== "pos")),
    formation: formationName.optional().describe("Also say which roles of this formation can be filled. Default: the user's current formation."),
    perPosition: z.coerce.number().int().min(1).max(3).optional().describe("Best natural cards to show per position (default 2)."),
  }),
  optimizeXi: z.object(optimizeFields),
  planLineup: z.object({
    formation: formationName.optional().describe("Default: the formation currently in the builder."),
    ...Object.fromEntries(Object.entries(filterFields).filter(([k]) => k !== "pos")),
    benchSize: num(0, 8).optional(),
    maxFit: z.enum(["natural", "secondary", "adapted"]).optional().describe("How far from a player's listed position the planner may go to fill a role. natural = only primary positions; secondary = also a listed second position; adapted (default) = also close neighbour positions. Always tries the closer fits first. Tighten it when the user wants everyone in their real position, loosen it to lift the rating."),
    roleFilters: z
      .array(
        z.object({
          pos: list(position).describe("Positions this rule applies to, e.g. [CB] or [LW,RW,LM,RM]."),
          heightMin: num(140, 210).optional(),
          heightMax: num(140, 210).optional(),
          ageMin: num(15, 50).optional(),
          ageMax: num(15, 50).optional(),
          ovrMin: num(0, 100).optional(),
          minStats: filterFields.minStats,
          sort: filterFields.sort,
          dir: filterFields.dir,
        }),
      )
      .max(6)
      .optional()
      .describe("Per-position overrides, e.g. tall centre-backs [{pos:[CB],heightMin:188}] and fast wide players [{pos:[LW,RW],minStats:{spe:90}}]. Top-level numeric filters apply to every position NOT covered here. Use this instead of one global stat filter."),
  }),
};

/**
 * Models copying an apply object sometimes glue the bench into the slots string: slots: "[{...}],{\"bench\": [1,2], \"replace\": true}".
 * Split that back into its parts instead of failing the call.
 */
function repairApplyLineup(v: unknown): unknown {
  if (!v || typeof v !== "object" || typeof (v as { slots?: unknown }).slots !== "string") return v;
  const input = v as Record<string, unknown>;
  const str = (input.slots as string).trim();
  if (!str.startsWith("[")) return v;
  let depth = 0;
  let inStr = false;
  let end = -1;
  for (let i = 0; i < str.length && end < 0; i++) {
    const c = str[i];
    if (inStr) {
      if (c === "\\") i++;
      else if (c === '"') inStr = false;
    } else if (c === '"') inStr = true;
    else if (c === "[") depth++;
    else if (c === "]" && --depth === 0) end = i;
  }
  if (end < 0 || end === str.length - 1) return v;
  const rest = str.slice(end + 1);
  const out: Record<string, unknown> = { ...input, slots: str.slice(0, end + 1) };
  const bench = rest.match(/"bench"\s*:\s*(\[[^\]]*\])/);
  if (bench && input.bench === undefined) out.bench = bench[1];
  const replace = rest.match(/"replace"\s*:\s*(true|false)/);
  if (replace && input.replace === undefined) out.replace = replace[1] === "true";
  return out;
}

/** Builder-side tools. They have no server `execute`; the browser runs them against the live builder. */
export const clientToolInputs = {
  applyLineup: z.preprocess(repairApplyLineup, z.object({
    formation: formationName.optional().describe("Switch to this formation first (keeps players where possible)."),
    name: z.string().max(48).optional().describe("Squad name."),
    slots: jsonish(z.array(z.object({ slot: z.coerce.number().int().min(0).max(10), playerId: z.coerce.number().int().positive() })).max(11))
      .optional()
      .describe("Players to place on the pitch by slot index (0 = GK). Use slot indexes from the formation, not roles."),
    bench: jsonish(z.array(z.coerce.number().int().positive()).transform((a) => [...new Set(a)].slice(0, 8))).optional().describe("Player ids for the bench, in order."),
    replace: z.boolean().optional().describe("true = start from an empty squad first. Default false: merge into the current squad."),
  })),
  buildSquad: serverToolInputs.planLineup,
  setFormation: z.object({
    formation: z.string().describe(`One of: ${FORMATION_NAMES.join(", ")}, or "auto" to pick whichever formation best fits the players already in the squad.`),
    keepPlayers: z.boolean().optional().describe("Default true: re-seat the current players into the best slots of the new formation (anyone left over goes to the bench). false = only change the shape and leave players in their slot numbers."),
  }),
  removePlayers: z.object({
    slots: z.array(z.coerce.number().int().min(0).max(10)).optional(),
    playerIds: z.array(z.coerce.number().int().positive()).optional(),
    bench: z.boolean().optional().describe("true = also empty the bench."),
  }),
  clearSquad: z.object({ keepName: z.boolean().optional() }),
  swapSlot: z.object({
    slot: z.coerce.number().int().min(0).max(10).optional().describe("XI slot index 0-10 to change."),
    playerId: z.coerce.number().int().positive().optional().describe("Id of the player to put there (from a search or suggest_for_slot result)."),
    swaps: jsonish(z.array(z.object({ slot: z.coerce.number().int().min(0).max(10), playerId: z.coerce.number().int().positive() })).min(1).max(11)).optional().describe("Several slot changes in ONE call and one undo step, applied in order: [{slot, playerId}, ...]. Use instead of slot/playerId to fix many positions at once."),
  }).refine((v) => (v.swaps?.length ?? 0) > 0 || (v.slot != null && v.playerId != null), { message: "Give slot and playerId, or swaps." }),
  undoChange: z.object({ steps: z.coerce.number().int().min(1).max(20).optional().describe("How many changes to undo (default 1). To go back to an earlier point, pass the number of changes made since then.") }),
  autofillSquad: z.object({
    formation: formationName.optional(),
    team: z.string().max(80).optional().describe("Exact stored team name (use lookup_names first)."),
    country: z.string().max(80).optional().describe("Exact stored nationality."),
    exPlayers: z.boolean().optional().describe("With `team`: also anyone who has played for it before."),
    maxOvr: z.coerce.number().int().min(40).max(100).optional(),
    includeSpecial: z.boolean().optional(),
  }),
  showInPicker: z.object({
    ...filterFields,
    slot: z.coerce.number().int().min(0).max(10).optional().describe("Also select this slot so the picker is for that role."),
    reset: z.boolean().optional().describe("Clear previous picker filters first. Default true."),
  }),
  renameSquad: z.object({ name: z.string().min(1).max(48) }),
  askUser: z.object({
    questions: jsonish(z
      .array(
        z.object({
          // Over-long text is cut to size rather than failing the whole question card.
          id: z.string().transform((s) => s.slice(0, 24)).describe("Short key for this question, e.g. 'formation'."),
          header: z.string().transform((s) => s.slice(0, 14)).optional().describe("Very short chip label, e.g. 'Formation'."),
          question: z.string().transform((s) => s.slice(0, 220)),
          options: z.preprocess((v) => (Array.isArray(v) ? v.slice(0, 4) : v), z
            .array(z.object({ label: z.string().transform((s) => s.slice(0, 48)), description: z.string().transform((s) => s.slice(0, 140)).optional() }))
            .min(2)
            .max(4))
            .describe("2-4 distinct choices. Put your recommendation first and end its label with ' (Recommended)'. Do not add an 'Other' option: the UI always offers free text."),
          multiSelect: z.boolean().optional(),
        }),
      )
      .min(1)
      .max(4)),
  }),
  updateMission: z.object({
    goal: z.string().max(240).optional().describe("The user's overall objective in one sentence, e.g. 'Fast 4-3-3 of Premier League players, 85+ OVR, under 26'. Optional when only the status changes."),
    criteria: z.preprocess((v) => (typeof v === "string" ? [v] : Array.isArray(v) ? v.slice(0, 8) : v), z.array(z.string().transform((s) => s.slice(0, 120))).optional()).describe("Concrete, checkable success criteria you will evaluate against. Optional when only the status changes."),
    status: z.enum(["active", "needs_user", "satisfied"]).describe("active = still working; needs_user = waiting for the user's call; satisfied = the user confirmed they are happy."),
    notes: z.string().max(400).optional().describe("Decisions made, preferences learned, what to do next."),
  }),
};

export const squadSnapshotSchema = z.object({
  name: z.string().max(60),
  formation: z.string().max(20),
  slots: z.array(z.number().int().positive().nullable()).max(11),
  bench: z.array(z.number().int().positive()).max(8),
});
export type SquadSnapshot = z.infer<typeof squadSnapshotSchema>;
