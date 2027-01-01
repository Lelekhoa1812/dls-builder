import "server-only";
import { tool, type ToolSet } from "ai";
import { z } from "zod";
import { parseFilters, SORTS, type PlayerFilters } from "@/lib/dls/filters";
import { OUTFIELD_STATS, POSITIONS, STAT_LABELS, statValue, type StatKey } from "@/lib/dls/stats";
import type { PlayerRow } from "@/lib/dls/types";
import { clubName, getTeamBySlug, searchPlayers } from "@/lib/server/players";
import { getNationRoster, getNations, getTeamRoster, POSITION_GROUPS, positionGroup } from "@/lib/server/teams";
import { age, slugify } from "@/lib/utils";
import type { AgentContext, AgentDef, AgentView } from "./types";

const STATS = [...OUTFIELD_STATS, "gkr", "gkh"] as const;
const isStat = (k: string): k is StatKey => (STATS as readonly string[]).includes(k);
const FAILED = "Scout couldn't search just then. Try again.";

/** A small model sometimes sends a list as a mangled string. The position codes in it are still clear. */
function positionCodes(v: unknown) {
  if (v === undefined || v === null) return undefined;
  const found = String(v).toUpperCase().match(new RegExp(`(?<![A-Z])(${POSITIONS.join("|")})(?![A-Z])`, "g"));
  return [...new Set(found ?? [])].slice(0, 6);
}

export const findInput = z.object({
  name: z.string().max(40).optional().describe("A player name, when the user names one"),
  positions: z.preprocess(positionCodes, z.array(z.string()).max(6)).optional().describe(`Primary positions from ${POSITIONS.join(", ")}. Wingers: LW, RW. Full backs: LB, RB.`),
  ovrMin: z.coerce.number().optional().describe("Minimum overall, 0-100"),
  ovrMax: z.coerce.number().optional().describe("Maximum overall, 0-100"),
  ageMax: z.coerce.number().optional().describe("Oldest age allowed, e.g. 22 for under 23"),
  heightMin: z.coerce.number().optional().describe("Minimum height in cm"),
  foot: z.string().optional().describe("Left, Right or Both"),
  country: z.string().max(40).optional().describe("Nation name as on the site, e.g. Brazil"),
  team: z.string().max(40).optional().describe("Club name as on the site, e.g. Chelsea"),
  exPlayers: z.boolean().optional().describe("With team: also anyone who has played for that club before"),
  stats: z.record(z.string().max(4), z.number()).optional().describe(`Minimum per stat, 0-100. Keys: ${STATS.join(", ")}`),
  sort: z.string().max(12).optional().describe(`Sort by one of: ${SORTS.join(", ")}`),
  standardOnly: z.boolean().optional().describe("Standard cards only"),
  onePerPlayer: z.boolean().optional().describe("One card per real player"),
});
export type FindInput = z.infer<typeof findInput>;

/** The page's query parameters for a search. parseFilters decides what is valid, so odd values simply drop out. */
export function findParams(i: FindInput): URLSearchParams {
  const p = new URLSearchParams();
  const put = (k: string, v: string | number | undefined) => {
    if (v !== undefined && v !== "") p.set(k, String(v));
  };
  if (i.positions?.length) put("pos", i.positions.join(","));
  put("q", i.name);
  put("ovrMin", i.ovrMin);
  put("ovrMax", i.ovrMax);
  put("ageMax", i.ageMax);
  put("heightMin", i.heightMin);
  put("foot", i.foot ? i.foot[0].toUpperCase() + i.foot.slice(1).toLowerCase() : undefined);
  put("country", i.country);
  put("team", i.team);
  if (i.team && i.exPlayers) put("exPlayers", "1");
  put("sort", i.sort);
  if (i.standardOnly) put("card", "normal");
  if (i.onePerPlayer) put("onePerPlayer", "1");
  for (const [k, v] of Object.entries(i.stats ?? {})) if (isStat(k)) put(`min_${k}`, v);
  return p;
}

/** Query string as the players page writes it: commas stay readable. */
export const queryOf = (p: URLSearchParams) => p.toString().replace(/%2C/gi, ",");

/** Position groups with their best card and the average of the top two. A group with no card counts as the weakest. */
export function squadSummary(players: Pick<PlayerRow, "pos" | "final_ovr">[]) {
  const groups = POSITION_GROUPS.map(({ key, label }) => {
    const ovrs = players.filter((p) => positionGroup(p.pos) === key).map((p) => p.final_ovr).sort((a, b) => b - a);
    const top = ovrs.slice(0, 2);
    return { key, label, count: ovrs.length, best: ovrs[0] ?? null, top2: top.length ? top.reduce((s, x) => s + x, 0) / top.length : null };
  });
  const score = (g: (typeof groups)[number]) => g.top2 ?? 0;
  const strongest = groups.reduce((a, b) => (score(b) > score(a) ? b : a));
  const weakest = groups.reduce((a, b) => (score(b) < score(a) ? b : a));
  return { groups, strongest, weakest };
}

/** Replies the user could tap to narrow a search that already has results. */
export function refinements(f: PlayerFilters): string[] {
  const out: string[] = [];
  if (f.ageMax == null) out.push("Only under 23");
  if (f.foot == null) out.push("Left-footed only");
  if (!f.card.length) out.push("Standard cards only");
  if (f.ovrMin == null) out.push("Over 80 overall");
  if (!f.onePerPlayer) out.push("One card per player");
  return out.slice(0, 4);
}

/** Limits that can be dropped to find more cards, and what to call each one. */
const LIMITS = ["pos", "ovrMin", "ovrMax", "ageMax", "heightMin", "foot", "country", "team", "card", "q", "onePerPlayer", ...STATS.map((s) => `min_${s}`)];
function limitLabel(k: string): string {
  const names: Record<string, string> = { pos: "the position", ovrMin: "the minimum overall", ovrMax: "the maximum overall", ageMax: "the age limit", heightMin: "the minimum height", foot: "the foot", country: "the nation", team: "the club", card: "the card type", q: "the name", onePerPlayer: "one card per player" };
  if (k.startsWith("min_") && isStat(k.slice(4))) return `the ${STAT_LABELS[k.slice(4) as StatKey].long.toLowerCase()} minimum`;
  return names[k] ?? k;
}
const isSet = (v: unknown) => v !== undefined && !(Array.isArray(v) && v.length === 0);

/** The club or nation on a squad page, with its roster. Null on any other page. */
async function loadSquad(path: string): Promise<{ kind: "club" | "nation"; name: string; players: PlayerRow[] } | null> {
  const club = /^\/clubs\/([^/]+)$/.exec(path);
  if (club) {
    const team = await getTeamBySlug(decodeURIComponent(club[1]));
    return team ? { kind: "club", name: team.name, players: await getTeamRoster(team.name) } : null;
  }
  const nation = /^\/nations\/([^/]+)$/.exec(path);
  if (nation) {
    const slug = decodeURIComponent(nation[1]);
    const found = (await getNations()).find((n) => slugify(n.country) === slug);
    return found ? { kind: "nation", name: found.country, players: await getNationRoster(found.country) } : null;
  }
  return null;
}

const byOvr = (a: PlayerRow, b: PlayerRow) => b.final_ovr - a.final_ovr;
const isSquadPage = (path: string) => /^\/(clubs|nations)\/[^/]+$/.test(path);

/** Age, club and any stats asked about, as one short line. */
function noteFor(p: PlayerRow, stats: StatKey[] = []): string {
  const a = age(p);
  const shown = stats.filter((k) => p.stats[k] != null).map((k) => `${STAT_LABELS[k].short} ${statValue(p.stats[k]).toFixed(1)}`);
  return [a == null ? null : `${a} years old`, p.team_name, ...shown].filter(Boolean).join(" · ");
}

function scoutTools(ctx: AgentContext): ToolSet {
  const find = tool({
    description:
      "Search the player database. Returns up to six players and the total match count, plus a link to the full list. When nothing matches, the reply says which limit to drop. Use exact names from the site for club and nation.",
    inputSchema: findInput,
    execute: async (asking): Promise<AgentView> => {
      try {
        const input = asking.team ? { ...asking, team: await clubName(asking.team) } : asking;
        const f = parseFilters(findParams(input));
        const page = await searchPlayers({ ...f, page: 1, limit: 6 });
        const asked = [...new Set([...Object.keys(input.stats ?? {}), input.sort ?? ""])].filter(isStat);
        const qs = queryOf(findParams(input));
        const view: AgentView = {
          href: qs ? `/players?${qs}` : "/players",
          hrefLabel: `See all ${page.total.toLocaleString("en-AU")} in the player database`,
          players: page.items.map((p) => ({ id: p.id, name: p.display_name, pos: p.pos, ovr: p.final_ovr, note: noteFor(p, asked) })),
          facts: [
            ["Matches", page.total.toLocaleString("en-AU")],
            ["Sorted by", input.sort ?? "overall"],
          ],
        };
        if (ctx.path === "/players") view.navigate = true;
        if (page.total > 0) {
          view.replies = refinements(f);
          return view;
        }
        // Nothing matched: find the single limit whose removal gives the most cards.
        const keys = LIMITS.filter((k) => isSet((f as Record<string, unknown>)[k]));
        const counts = await Promise.all(keys.map((k) => searchPlayers({ ...f, [k]: Array.isArray(f[k as keyof PlayerFilters]) ? [] : undefined, page: 1, limit: 1 }).then((r) => r.total)));
        const best = keys.map((k, i) => ({ k, n: counts[i] })).filter((x) => x.n > 0).sort((a, b) => b.n - a.n)[0];
        view.facts = [
          ["Matches", "0"],
          ["Relax", best ? `${limitLabel(best.k)}: ${best.n.toLocaleString("en-AU")} would match` : "Try dropping one limit, such as the club or the age"],
        ];
        view.replies = best ? [`Drop ${limitLabel(best.k)}`, "Start again with fewer limits"] : ["Start again with fewer limits"];
        return view;
      } catch (e) {
        console.error("scout find_players", e instanceof Error ? e.message : e);
        return { error: FAILED };
      }
    },
  });

  const squad = tool({
    description: "Read the squad on this club or nation page: size, the best card in each position group, and the strongest and weakest group.",
    inputSchema: z.object({}),
    execute: async (): Promise<AgentView> => {
      try {
        const sq = await loadSquad(ctx.path);
        if (!sq) return { error: "This page has no squad to read." };
        const s = squadSummary(sq.players);
        const avg = (x: number | null) => (x == null ? "none" : x.toFixed(1));
        const facts: [string, string][] = [
          ["Players", String(sq.players.length)],
          ["Strongest", `${s.strongest.label}, top two average ${avg(s.strongest.top2)}`],
          ["Weakest", s.weakest.count ? `${s.weakest.label}, top two average ${avg(s.weakest.top2)}` : `${s.weakest.label}, none on the roster`],
          ...s.groups.map((g): [string, string] => [g.label, g.count ? `${g.count} players, best ${g.best}` : "None on the roster"]),
        ];
        return {
          facts,
          players: sq.players.slice().sort(byOvr).slice(0, 6).map((p) => ({ id: p.id, name: p.display_name, pos: p.pos, ovr: p.final_ovr, note: noteFor(p) })),
        };
      } catch (e) {
        console.error("scout squad_read", e instanceof Error ? e.message : e);
        return { error: FAILED };
      }
    },
  });

  return isSquadPage(ctx.path) ? { find_players: find, squad_read: squad } : { find_players: find };
}

export const agent: AgentDef = {
  instructions: `You are Scout, the player finder for Dream League Soccer cards.
- If the wish is vague (no position, no age limit, no rating range), ask one short question at a time: the position first, then the age, then the rating range. Do not search yet.
- Otherwise search at once with find_players. A wish about a quality is a stat minimum: fast means spe 85, strong str 85, good finisher sho 80, good tackler tac 80, good passer pas 80. A named player goes in name, on its own unless the user also gave limits.
- Recommend exactly one player from the results, in two or three sentences: why they fit. The dock lists the others. Only praise a stat that appears in that player's note.
- On a club or nation page, call squad_read for questions about strengths and weaknesses. For "the best keeper" or any one position, call find_players with that position and the club as team, or the nation as country.
- For former players, legends or anyone who has played for a club, set exPlayers with the team.
- If nothing matches, offer only the change the Relax fact reports. Cards have no prices: "cheaper" means a lower overall.`,
  tools: scoutTools,
  context: async (ctx) => {
    try {
      if (ctx.path === "/players") {
        const sp = new URLSearchParams(ctx.search);
        const { total } = await searchPlayers({ ...parseFilters(sp), page: 1, limit: 1 });
        // Only filters the page accepts, quoted: a crafted link must not be able to write instructions.
        const set = Object.entries(parseFilters(sp)).filter(([k, v]) => !![v].flat().join("") && !["page", "limit"].includes(k)).map(([k, v]) => `${k}=${JSON.stringify(v)}`).join(", ").slice(0, 300);
        return `On the player database. Filters on the page: ${set || "none"}. Matching cards: ${total.toLocaleString("en-AU")}.`;
      }
      const sq = await loadSquad(ctx.path);
      if (!sq) return "";
      const top = sq.players.slice().sort(byOvr).slice(0, 5).map((p) => `${p.display_name} (${p.pos}, ${p.final_ovr})`).join(", ");
      return `On the ${sq.kind === "club" ? "club" : "national team"} page for ${sq.name}: ${sq.players.length} players. Top: ${top || "none"}.`;
    } catch (e) {
      console.error("scout context", e instanceof Error ? e.message : e);
      return "";
    }
  },
};
