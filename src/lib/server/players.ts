import "server-only";
import { query } from "./db";
import { cached } from "./cache";
import { filtersKey, type PlayerFilters } from "@/lib/dls/filters";
import { cleanText } from "@/lib/ids";
import { adaptersTo } from "@/lib/dls/formations";
import { DEV_COEFFICIENTS, DEV_POINTS_TOTAL, GOALKEEPER, OUTFIELD, STAT_CAP, upgradeableStats } from "@/lib/dls/stats";
import { efficiencyOrder } from "@/lib/dls/upgrade";
import type { PlayerDetail, PlayerRow, Review, Team, VersionSnapshot } from "@/lib/dls/types";

/** The decimal overall is capped just under the next whole number, so a stored 77.000 on a 76 card still reads as 76.9. */
export const LIST_COLUMNS = `id::int as id, display_name, name, fname, lname, pos, sec_pos, year, final_ovr, least(ovr_exact, final_ovr + 0.999) as ovr_exact, card_type,
  case when team_name = 'Free Agent' then coalesce(base_club, team_name) else team_name end as team_name, team_id, country, flag_code, height, weight, birth_year, birth_month, birth_day, foot, stats, total_stat, on_market,
  dynamic_level, has_photo, retired`;

/**
 * cardPotential() from lib/dls/upgrade as SQL, so the whole database can be sorted by it: fill each stat in the same order
 * until the points run out, in the same 0.1 steps. tests/tools.test.ts checks the two against each other.
 */
function developedSql(pos: "GK" | "outfield"): string {
  const { offset, weights } = pos === "GK" ? GOALKEEPER : OUTFIELD;
  const w = weights as Record<string, number>;
  const keys = efficiencyOrder(upgradeableStats(pos), pos === "GK");
  const steps = keys.map(
    (k, i) => `cross join lateral (select greatest(0, least(${STAT_CAP * 10} - coalesce(${k}, 0), floor((${DEV_POINTS_TOTAL} - round(pt_spent${i}, 3)) / ${DEV_COEFFICIENTS[k]} * 10 + 0.000000001))) as pt_up${i}) u${i}
      cross join lateral (select pt_spent${i} + pt_up${i} * ${DEV_COEFFICIENTS[k]} / 10 as pt_spent${i + 1}, pt_gain${i} + pt_up${i} * ${w[k]} as pt_gain${i + 1}) s${i}`,
  );
  const base = Object.entries(w).map(([k, n]) => `coalesce(${k}, 0) * ${n}`).join(" + ");
  return `(select (${offset} + ${base} + pt_gain${keys.length}) / 1e6 from (select 0::numeric as pt_spent0, 0::numeric as pt_gain0) s ${steps.join(" ")})`;
}
export const POTENTIAL_SQL = `(case when card_type <> 'normal' then least(ovr_exact, final_ovr + 0.999) when pos = 'GK' then ${developedSql("GK")} else ${developedSql("outfield")} end)`;

const SORT_SQL: Record<string, string> = {
  ovr: "ovr_exact", potential: POTENTIAL_SQL, total: "total_stat", name: "display_name", age: "(birth_year * 10000 + coalesce(birth_month, 0) * 100 + coalesce(birth_day, 0))", height: "height", weight: "weight", newest: "id",
  spe: "spe", acc: "acc", sta: "sta", str: "str", con: "con", pas: "pas", sho: "sho", tac: "tac", gkr: "gkr", gkh: "gkh",
};

export const asciiFold = (s: string) =>
  cleanText(s).replace(/[øØ]/g, "o").replace(/[æÆ]/g, "ae").replace(/ß/g, "ss").replace(/[đĐ]/g, "d").replace(/[łŁ]/g, "l")
    .normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().trim();

/** Escapes LIKE wildcards so a typed "_" or "%" is matched literally. */
export const likeEscape = (t: string) => t.replace(/[\\%_]/g, (c) => `\\${c}`);
/** SQL for "this text, lower-cased and accent-folded" so a typed "A" matches "Álvaro" and "Ø" matches "Ødegaard". */
const fold = (col: string) => `lower(unaccent(${col}))`;
const ALL_STAT_KEYS = ["spe", "acc", "sta", "str", "con", "pas", "sho", "tac", "gkr", "gkh"] as const;

/**
 * Cards belonging to a team: their club, or a national or all-star squad they are picked for. `$n` is a text[].
 * With `ex`, also every card of a person who has played for one of those clubs (past_teams, see scripts/seed.ts).
 */
export const inTeams = (n: string, ex = false) => `(team_name = any(${n}::text[]) or coalesce(squads, '{}') && ${n}::text[]${ex ? ` or coalesce(past_teams, '{}') && ${n}::text[]` : ""})`;

/** sec_pos is a comma-separated list: a card can have several second positions. */
const SECONDS = "string_to_array(coalesce(sec_pos, ''), ',')";

export function buildWhere(f: PlayerFilters) {
  const params: unknown[] = [];
  return { where: ["not hidden", ...conditions(f, params, false)].join(" and "), params };
}

/** The SQL conditions for one set of filters and its rules. `grouped` leaves out what only applies to the whole search. */
function conditions(f: PlayerFilters, params: unknown[], grouped: boolean): string[] {
  const where: string[] = [];
  const p = (v: unknown) => {
    params.push(v);
    return `$${params.length}`;
  };
  if (f.q) {
    const terms = asciiFold(f.q).split(/\s+/).filter(Boolean).slice(0, 5);
    for (const t of terms) where.push(`search_text like ${p(`%${t.replace(/[%_]/g, "")}%`)}`);
  }
  if (f.pos.length) where.push(`(pos = any(${p(f.pos)}) )`);
  if (f.secPos.length) where.push(`${SECONDS} && ${p(f.secPos)}::text[]`);
  if (f.canPlay.length) where.push(`(pos = any(${p(f.canPlay)}) or ${SECONDS} && ${p(f.canPlay)}::text[])`);
  if (f.adaptable.length) {
    // Can adapt to the role: primary is a close neighbour, and it is not already their primary or secondary position.
    const from = [...new Set(f.adaptable.flatMap(adaptersTo))];
    where.push(from.length ? `(pos = any(${p(from)}) and pos <> all(${p(f.adaptable)}) and not ${SECONDS} && ${p(f.adaptable)}::text[])` : "false");
  }
  if (f.card.length) where.push(`card_type = any(${p(f.card)})`);
  if (f.team.length) where.push(inTeams(p(f.team), f.exPlayers));
  if (f.country.length) where.push(`country = any(${p(f.country)})`);
  // Exclusions. A card with no club or country is not "in" an excluded one, so nulls are kept.
  if (f.notCard?.length) where.push(`card_type <> all(${p(f.notCard)})`);
  // A card shown with a borrowed club (see base_club) is excluded with that club, though it is not listed under it.
  if (f.notTeam?.length) {
    const n = p(f.notTeam);
    where.push(`not coalesce(${inTeams(n)}, false) and not coalesce(base_club = any(${n}::text[]) and team_name = 'Free Agent', false)`);
  }
  if (f.notCountry?.length) where.push(`coalesce(country, '') <> all(${p(f.notCountry)})`);
  if (f.foot) where.push(`foot = ${p(f.foot)}`);
  if (f.ovrMin != null) where.push(`final_ovr >= ${p(f.ovrMin)}`);
  if (f.ovrMax != null) where.push(`final_ovr <= ${p(f.ovrMax)}`);
  if (f.heightMin != null) where.push(`height >= ${p(f.heightMin)}`);
  if (f.heightMax != null) where.push(`height <= ${p(f.heightMax)}`);
  // Same rule as age() in lib/utils, so the filter agrees with the age on the card.
  const now = new Date();
  const ageSql = () => `(${p(now.getUTCFullYear())}::int - birth_year - case when coalesce(birth_month, 0) * 100 + coalesce(birth_day, 0) > ${p((now.getUTCMonth() + 1) * 100 + now.getUTCDate())}::int then 1 else 0 end)`;
  if (f.ageMin != null) where.push(`${ageSql()} >= ${p(f.ageMin)}`);
  if (f.ageMax != null) where.push(`${ageSql()} <= ${p(f.ageMax)}`);
  if (f.newIn) where.push(`id in (select player_id from player_version_new where version_key = ${p(f.newIn)})`);
  if (f.birthYearMin != null) where.push(`birth_year >= ${p(f.birthYearMin)}`);
  if (f.birthYearMax != null) where.push(`birth_year <= ${p(f.birthYearMax)}`);
  if (f.market !== undefined) where.push(`coalesce(on_market, false) = ${p(f.market)}`);
  if (f.retiredOnly) where.push("retired");
  else if (!grouped && (f.retired === false || f.retired === undefined)) where.push("not retired");
  if (f.special === true) where.push("card_type <> 'normal'");
  if (f.special === false) where.push("card_type = 'normal'");
  for (const s of ALL_STAT_KEYS) {
    const v = f[`min_${s}`];
    if (v != null) where.push(`${s} >= ${p(v * 10)}`);
    const hi = f[`max_${s}`];
    if (hi != null) where.push(`${s} <= ${p(hi * 10 + 9)}`);
  }
  if (f.weightMin != null) where.push(`weight >= ${p(f.weightMin)}`);
  if (f.weightMax != null) where.push(`weight <= ${p(f.weightMax)}`);
  if (f.jersey != null) where.push(`jersey_number = ${p(f.jersey)}`);
  if (f.birthMonth != null) where.push(`birth_month = ${p(f.birthMonth)}`);
  if (f.hasSecPos !== undefined) where.push(f.hasSecPos ? "sec_pos is not null" : "sec_pos is null");
  // Name shape. The folded display name is what the user sees on the card; first and last name are the stored parts.
  const nameLike = (col: string, pattern: (t: string) => string, raw: string | undefined) => {
    const t = raw ? likeEscape(asciiFold(raw)) : "";
    if (t) where.push(`${fold(col)} like ${p(pattern(t))} escape '\\'`);
  };
  nameLike("display_name", (t) => `${t}%`, f.nameStarts);
  nameLike("display_name", (t) => `%${t}`, f.nameEnds);
  nameLike("fname", (t) => `${t}%`, f.firstStarts);
  nameLike("lname", (t) => `${t}%`, f.lastStarts);
  for (const w of f.nameNot ?? []) {
    const t = likeEscape(asciiFold(w));
    if (t) where.push(`search_text not like ${p(`%${t}%`)} escape '\\'`);
  }
  if (f.nameLenMin != null) where.push(`char_length(display_name) >= ${p(f.nameLenMin)}`);
  if (f.nameLenMax != null) where.push(`char_length(display_name) <= ${p(f.nameLenMax)}`);
  // A group that filters nothing is left out: as "true" it would exclude every card in noneOf and match every card in anyOf.
  const groups = (list: PlayerFilters[] = []) =>
    list.flatMap((g) => {
      const c = conditions(g, params, true);
      return c.length ? [`(${c.join(" and ")})`] : [];
    });
  where.push(...groups(f.allOf));
  const any = groups(f.anyOf);
  if (any.length) where.push(`(${any.join(" or ")})`);
  // A card with a missing value (no club, no second position) does not match the group, so it is kept.
  for (const g of groups(f.noneOf)) where.push(`not coalesce(${g}, false)`);
  return where;
}

/** Keeps one card per real person: the one that ranks first under `orderSql`. The inner query reuses the same parameters. */
const onePerPerson = (where: string, orderSql: string) =>
  `${where} and id in (select distinct on (lower(display_name)) id from players where ${where} order by lower(display_name), ${orderSql}, id)`;

export type PlayerPage = { items: PlayerRow[]; total: number; page: number; limit: number };

export async function searchPlayers(f: PlayerFilters): Promise<PlayerPage> {
  const page = f.page ?? 1;
  const limit = f.limit ?? 50;
  return cached(`players:${filtersKey({ ...f, page, limit })}`, 3600, async () => {
    const { where, params } = buildWhere(f);
    // A weighted stat mix ("spe:1,acc:1") overrides the plain sort. Only whitelisted stat columns and numbers reach the SQL.
    const mixSql = f.mix ? f.mix.split(",").map((x) => x.split(":")).filter(([k]) => (ALL_STAT_KEYS as readonly string[]).includes(k)).map(([k, w]) => `coalesce(${k}, 0) * ${Number(w)}`).join(" + ") : null;
    const col = mixSql ? `(${mixSql})` : SORT_SQL[f.sort ?? "ovr"] ?? "ovr_exact";
    const sortKey = mixSql ? "mix" : f.sort;
    const dir = f.dir ?? (sortKey === "name" || sortKey === "age" ? "asc" : "desc");
    // "age asc" means youngest first, i.e. birth_year desc.
    const sqlDir = sortKey === "age" ? (dir === "asc" ? "desc" : "asc") : dir;
    const order = `${col} ${sqlDir} nulls last, final_ovr desc, total_stat desc nulls last, id`;
    const w = f.onePerPlayer ? onePerPerson(where, `${col} ${sqlDir} nulls last, final_ovr desc`) : where;
    const [rows, count] = await Promise.all([
      query<PlayerRow>(
        `select ${LIST_COLUMNS} from players where ${w} order by ${order} limit ${limit} offset ${(page - 1) * limit}`,
        params,
      ),
      query<{ n: number }>(`select count(*)::int as n from players where ${w}`, params),
    ]);
    return { items: rows, total: count[0]?.n ?? 0, page, limit };
  });
}

export async function quickSearch(q: string, opts: { pos?: string; limit?: number } = {}): Promise<PlayerRow[]> {
  const term = asciiFold(q).slice(0, 60);
  const words = term.split(/\s+/).slice(0, 5);
  const limit = Math.min(opts.limit ?? 12, 30);
  if (!term) return [];
  return cached(`qs:${term}:${opts.pos ?? ""}:${limit}`, 3600, () =>
    query<PlayerRow>(
      `select ${LIST_COLUMNS} from players
       where not hidden and search_text like all($1::text[]) ${opts.pos ? "and (pos = $3 or $3 = any(${SECONDS}))" : ""}
       order by (search_text like $2) desc, final_ovr desc, retired asc, id desc limit ${limit}`,
      // Words match in any order, so "caicedo moises" finds Moisés Caicedo.
      [words.map((w) => `%${likeEscape(w)}%`), `${likeEscape(term)}%`, ...(opts.pos ? [opts.pos] : [])],
    ),
  );
}

export async function getPlayer(id: number): Promise<PlayerDetail | null> {
  return cached(`player2:${id}`, 3600, async () => {
    const rows = await query<PlayerDetail>(
      `select ${LIST_COLUMNS}, jersey_number, boot, game_version, synced_at, past_teams,
              (select json_build_object('id', t.id, 'slug', t.slug) from teams t where t.name = case when players.team_name = 'Free Agent' then coalesce(players.base_club, players.team_name) else players.team_name end limit 1) as club,
              exists (select 1 from players q where q.country = players.country and not q.hidden and not q.retired) as has_nation_page
       from players where id = $1`,
      [id],
    );
    return rows[0] ?? null;
  });
}

export async function getPlayersByIds(ids: number[]): Promise<PlayerRow[]> {
  // Ids reach here from share links and request bodies, so drop anything a bigint column cannot hold.
  const safe = ids.filter((n) => Number.isSafeInteger(n) && n > 0);
  if (!safe.length) return [];
  return query<PlayerRow>(`select ${LIST_COLUMNS} from players where id = any($1)`, [safe]);
}

export async function getVersionHistory(id: number): Promise<VersionSnapshot[]> {
  return cached(`versions:${id}`, 3600, () =>
    query<VersionSnapshot>(
      `select v.version_key, g.label, g.game, g.captured_at, v.pos, v.card_type, v.final_ovr, v.stats, v.team_name
       from player_versions v join game_versions g on g.key = v.version_key
       where v.player_id = $1
       order by substring(v.version_key from 4 for 4) desc, substring(v.version_key from 2 for 2) desc`,
      [id],
    ),
  );
}

/** Other cards of the same person, strongest first. Birth year separates namesakes from the same nation. */
export async function getOtherCards(p: PlayerRow): Promise<PlayerRow[]> {
  return cached(`othercards:${p.id}`, 3600, () =>
    query<PlayerRow>(
      `select ${LIST_COLUMNS} from players
       where lower(display_name) = lower($1) and country is not distinct from $2 and birth_year is not distinct from $4 and id <> $3 and not hidden
       order by retired, ovr_exact desc nulls last, id limit 8`,
      [p.display_name, p.country, p.id, p.birth_year],
    ),
  );
}

/** Same position, similar OVR, closest stat profile shape (mirrors the source's "similar players"). */
export async function getSimilar(p: PlayerRow): Promise<PlayerRow[]> {
  return cached(`similar:${p.id}`, 3600, async () => {
    const pool = await query<PlayerRow>(
      `select ${LIST_COLUMNS} from players
       where pos = $1 and id <> $2 and not hidden and not retired and final_ovr between $3 - 6 and $3 + 3
       order by abs(final_ovr - $3) limit 400`,
      [p.pos, p.id, p.final_ovr],
    );
    const keys = p.pos === "GK" ? ["spe", "acc", "str", "con", "pas", "gkr", "gkh"] : ["spe", "acc", "sta", "str", "con", "pas", "sho", "tac"];
    const shape = (s: Record<string, number | undefined>) => {
      const v = keys.map((k) => s[k] ?? 0);
      const m = v.reduce((a, b) => a + b, 0) / v.length;
      return v.map((x) => x - m);
    };
    const base = shape(p.stats as Record<string, number>);
    return pool
      .map((c) => {
        const s = shape(c.stats as Record<string, number>);
        const d = Math.sqrt(s.reduce((acc, x, i) => acc + (x - base[i]) ** 2, 0) / s.length);
        return { c, score: d + Math.abs(p.final_ovr - c.final_ovr) * 5 };
      })
      .sort((a, b) => a.score - b.score)
      .slice(0, 8)
      .map((x) => x.c);
  }, "shared");
}

export async function getReviews(id: number): Promise<{ items: Review[]; avg: number | null; count: number }> {
  const [items, agg] = await Promise.all([
    query<Review>(`select id, author, score, body, created_at from player_reviews where player_id = $1 and status = 'visible' order by created_at desc limit 50`, [id]),
    query<{ avg: string | null; n: number }>(`select avg(score)::numeric(4,2) as avg, count(*)::int as n from player_reviews where player_id = $1 and status = 'visible'`, [id]),
  ]);
  return { items, avg: agg[0]?.avg ? Number(agg[0].avg) : null, count: agg[0]?.n ?? 0 };
}

export type Facets = {
  cardTypes: { value: string; n: number }[];
  teams: { value: string; n: number }[];
  countries: { value: string; n: number; flag: string | null }[];
  total: number;
  lastSync: string | null;
};

export async function getFacets(): Promise<Facets> {
  return cached("facets", 6 * 3600, async () => {
    const [cards, teams, countries, total, sync] = await Promise.all([
      query<{ value: string; n: number }>(`select card_type as value, count(*)::int n from players where not hidden and not retired group by 1 order by 2 desc`),
      query<{ value: string; n: number }>(`select t as value, count(distinct id)::int n from players, unnest(array_append(coalesce(squads, '{}'), team_name)) t
         where not hidden and not retired and t is not null group by 1 order by 1`),
      query<{ value: string; n: number; flag: string | null }>(`select country as value, count(*)::int n, max(flag_code) flag from players where not hidden and not retired and country is not null group by 1 order by 1`),
      query<{ n: number }>(`select count(*)::int n from players where not hidden`),
      query<{ finished_at: string }>(`select finished_at from sync_runs order by id desc limit 1`),
    ]);
    return { cardTypes: cards, teams, countries, total: total[0]?.n ?? 0, lastSync: sync[0]?.finished_at ?? null };
  }, "shared");
}

export async function getTeams(): Promise<(Team & { players: number; best: number | null })[]> {
  return cached("teams", 6 * 3600, () =>
    query(
      `with member as (
         select distinct p.id, p.final_ovr, m.team from players p, unnest(array_append(coalesce(p.squads, '{}'), p.team_name)) as m(team)
         where not p.hidden and not p.retired
       )
       select t.*, count(p.id)::int as players, max(p.final_ovr) as best
       from teams t left join member p on p.team = t.name
       group by t.id order by t.kind, t.league nulls last, t.rating desc nulls last`,
    ),
    "shared",
  );
}

export async function getTeamBySlug(slug: string): Promise<Team | null> {
  return cached(`team:${slug}`, 6 * 3600, async () => (await query<Team>(`select * from teams where slug = $1`, [slug]))[0] ?? null);
}

/** Cards store short club names ("A Madrid"), users type full ones ("Atlético Madrid"). The stored name, or the text as typed. */
export async function clubName(text: string): Promise<string> {
  const fold = (s: string) => asciiFold(s).replace(/[^a-z0-9]+/g, " ").trim();
  const want = fold(text);
  const teams = await getTeams();
  const hit =
    teams.find((t) => [t.name, t.full_name, t.slug].some((n) => fold(n) === want)) ?? teams.find((t) => want.length > 3 && fold(t.full_name).startsWith(want));
  return hit?.name ?? text;
}

const GROUP_POS: Record<string, string[]> = {
  Goalkeepers: ["GK"],
  Defenders: ["CB", "LB", "RB", "LWB", "RWB"],
  Midfielders: ["DM", "CM", "AM", "LM", "RM"],
  Attackers: ["LW", "RW", "SS", "CF"],
};

export async function getTopByGroup(n = 5): Promise<{ group: string; pos: string; players: PlayerRow[] }[]> {
  return cached(`top-by-group:${n}`, 3600, () =>
    Promise.all(
      Object.entries(GROUP_POS).map(async ([group, pos]) => ({
        group,
        pos: pos.join(","),
        players: await query<PlayerRow>(
          `select ${LIST_COLUMNS} from players where not hidden and not retired and pos = any($1) order by ovr_exact desc, total_stat desc limit ${n}`,
          [pos],
        ),
      })),
    ),
    "shared",
  );
}

// ---- analytics and bulk reads for the chat assistant ---------------------------------------------------------------

export type GroupKey = "pos" | "secPos" | "team" | "country" | "card" | "foot" | "birthYear" | "ovr";
const GROUP_SQL: Record<GroupKey, string> = {
  pos: "pos", secPos: "second.role", team: "team_name", country: "country", card: "card_type", foot: "foot", birthYear: "birth_year", ovr: "final_ovr",
};
export type GroupRow = { key: string | number | null; n: number; avgOvr: number | null; maxOvr: number | null; avgStat: number | null; bestName: string | null };

/** Group the players matching `f` and summarise each group: count, average and top OVR, optional average of one stat, best card. */
export async function aggregatePlayers(f: PlayerFilters, by: GroupKey, opts: { stat?: (typeof ALL_STAT_KEYS)[number]; limit?: number; minCount?: number; order?: "n" | "avgOvr" | "maxOvr" | "avgStat" | "key"; dir?: "asc" | "desc" } = {}) {
  const built = buildWhere(f);
  const params = built.params;
  const where = f.onePerPlayer ? onePerPerson(built.where, "ovr_exact desc nulls last") : built.where;
  const col = GROUP_SQL[by];
  // A card with several second positions counts once in each of their groups.
  const from = by === "secPos" ? "players left join lateral unnest(string_to_array(sec_pos, ',')) as second(role) on true" : "players";
  const stat = opts.stat && (ALL_STAT_KEYS as readonly string[]).includes(opts.stat) ? opts.stat : null;
  const order = { n: "n", avgOvr: "avg_ovr", maxOvr: "max_ovr", avgStat: stat ? "avg_stat" : "n", key: "key" }[opts.order ?? "n"];
  const limit = Math.min(Math.max(opts.limit ?? 15, 1), 60);
  const having = opts.minCount && opts.minCount > 1 ? `having count(*) >= ${Math.floor(opts.minCount)}` : "";
  const rows = await query<{ key: string | number | null; n: number; avg_ovr: string | null; max_ovr: number | null; avg_stat: string | null; best: string | null }>(
    `select ${col} as key, count(*)::int as n, round(avg(ovr_exact)::numeric, 2) as avg_ovr, max(final_ovr)::int as max_ovr,
            ${stat ? `round((avg(${stat}) / 10)::numeric, 1)` : "null"} as avg_stat,
            (array_agg(display_name order by ovr_exact desc nulls last))[1] as best
     from ${from} where ${where} group by ${col} ${having}
     order by ${order} ${opts.dir === "asc" ? "asc" : "desc"} nulls last, n desc limit ${limit}`,
    params,
  );
  const total = await query<{ n: number; groups: number }>(`select count(distinct players.id)::int as n, count(distinct ${col})::int as groups from ${from} where ${where}`, params);
  return {
    total: total[0]?.n ?? 0,
    groups: total[0]?.groups ?? 0,
    rows: rows.map((r): GroupRow => ({ key: r.key, n: r.n, avgOvr: r.avg_ovr == null ? null : Number(r.avg_ovr), maxOvr: r.max_ovr, avgStat: r.avg_stat == null ? null : Number(r.avg_stat), bestName: r.best })),
  };
}

/**
 * The best `perPos` cards for every position, matching `f`. Cards are taken both by primary position and by second
 * position, so a lower-rated natural player never crowds a better player who can cover the role out of the pool.
 */
export async function topPerPosition(f: PlayerFilters, perPos: number, sort: "ovr" | "height" | (typeof ALL_STAT_KEYS)[number] = "ovr"): Promise<PlayerRow[]> {
  const key = `toppos:${filtersKey({ ...f, page: undefined, limit: undefined })}:${perPos}:${sort}`;
  return cached(key, 3600, async () => {
    const { where, params } = buildWhere({ ...f, pos: [], secPos: [], canPlay: [], adaptable: [] });
    const col = sort === "ovr" ? "ovr_exact" : sort;
    const run = (part: string, extra = "", from = "players") =>
      query<PlayerRow>(
        `select ${LIST_COLUMNS} from (select *, row_number() over (partition by ${part} order by ${col} desc nulls last, final_ovr desc, id) rn
           from ${from} where ${where} ${extra}) t where rn <= ${Math.floor(perPos)}`,
        params,
      );
    const [primary, secondary] = await Promise.all([run("pos"), run("second.role", "", "players cross join lateral unnest(string_to_array(sec_pos, ',')) as second(role)")]);
    return [...new Map([...primary, ...secondary].map((p) => [p.id, p])).values()];
  });
}

export type NameEntry = { id: number; name: string; ovr: number; pos: string; team: string | null; retired: boolean };
export type NameIndex = { byFull: Map<string, NameEntry[]>; bySurname: Map<string, NameEntry[]> };

const nameTokens = (s: string) => asciiFold(s).replace(/[^a-z0-9]+/g, " ").trim();

/** Every card keyed by its folded full name and by its folded surname, for linking names found in web text back to cards. */
export async function getNameIndex(): Promise<NameIndex> {
  return cached("nameindex", 6 * 3600, async () => {
    const rows = await query<{ id: number; display_name: string; fname: string | null; lname: string | null; final_ovr: number; pos: string; team_name: string | null; retired: boolean }>(
      `select id::int as id, display_name, fname, lname, final_ovr, pos, team_name, retired from players where not hidden`,
    );
    const byFull = new Map<string, NameEntry[]>();
    const bySurname = new Map<string, NameEntry[]>();
    const add = (m: Map<string, NameEntry[]>, k: string, e: NameEntry) => {
      if (!k) return;
      const a = m.get(k);
      if (!a) m.set(k, [e]);
      else if (!a.some((x) => x.id === e.id)) a.push(e);
    };
    for (const r of rows) {
      const e: NameEntry = { id: r.id, name: r.display_name, ovr: r.final_ovr, pos: r.pos, team: r.team_name, retired: r.retired };
      add(byFull, nameTokens(r.display_name), e);
      if (r.fname && r.lname) add(byFull, nameTokens(`${r.fname} ${r.lname}`), e);
      if (r.lname) add(bySurname, nameTokens(r.lname), e);
    }
    for (const m of [byFull, bySurname]) for (const a of m.values()) a.sort((x, y) => y.ovr - x.ovr);
    return { byFull, bySurname };
  });
}
export { nameTokens };
