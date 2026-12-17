import "server-only";
import { query } from "./db";
import { cached } from "./cache";
import { filtersKey, type PlayerFilters } from "@/lib/dls/filters";
import { adaptersTo } from "@/lib/dls/formations";
import type { PlayerDetail, PlayerRow, Review, Team, VersionSnapshot } from "@/lib/dls/types";

export const LIST_COLUMNS = `id::int as id, display_name, name, fname, lname, pos, sec_pos, year, final_ovr, ovr_exact, card_type,
  team_name, team_id, country, flag_code, height, weight, birth_year, foot, stats, total_stat, on_market,
  dynamic_level, has_photo, retired`;

const SORT_SQL: Record<string, string> = {
  ovr: "ovr_exact", total: "total_stat", name: "display_name", age: "birth_year", height: "height", newest: "id",
  spe: "spe", acc: "acc", sta: "sta", str: "str", con: "con", pas: "pas", sho: "sho", tac: "tac", gkr: "gkr", gkh: "gkh",
};

export const asciiFold = (s: string) =>
  s.replace(/[øØ]/g, "o").replace(/[æÆ]/g, "ae").replace(/ß/g, "ss").replace(/[đĐ]/g, "d").replace(/[łŁ]/g, "l")
    .normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().trim();

function buildWhere(f: PlayerFilters) {
  const where: string[] = ["not hidden"];
  const params: unknown[] = [];
  const p = (v: unknown) => {
    params.push(v);
    return `$${params.length}`;
  };
  if (f.q) {
    const terms = asciiFold(f.q).split(/\s+/).filter(Boolean).slice(0, 5);
    for (const t of terms) where.push(`search_text like ${p(`%${t.replace(/[%_]/g, "")}%`)}`);
  }
  if (f.pos.length) where.push(`(pos = any(${p(f.pos)}) )`);
  if (f.secPos.length) where.push(`sec_pos = any(${p(f.secPos)})`);
  if (f.canPlay.length) where.push(`(pos = any(${p(f.canPlay)}) or sec_pos = any(${p(f.canPlay)}))`);
  if (f.adaptable.length) {
    // Can adapt to the role: primary is a close neighbour, and it is not already their primary or secondary position.
    const from = [...new Set(f.adaptable.flatMap(adaptersTo))];
    where.push(from.length ? `(pos = any(${p(from)}) and pos <> all(${p(f.adaptable)}) and coalesce(sec_pos, '') <> all(${p(f.adaptable)}))` : "false");
  }
  if (f.card.length) where.push(`card_type = any(${p(f.card)})`);
  if (f.team.length) where.push(`team_name = any(${p(f.team)})`);
  if (f.country.length) where.push(`country = any(${p(f.country)})`);
  if (f.foot) where.push(`foot = ${p(f.foot)}`);
  if (f.ovrMin != null) where.push(`final_ovr >= ${p(f.ovrMin)}`);
  if (f.ovrMax != null) where.push(`final_ovr <= ${p(f.ovrMax)}`);
  if (f.heightMin != null) where.push(`height >= ${p(f.heightMin)}`);
  if (f.heightMax != null) where.push(`height <= ${p(f.heightMax)}`);
  const year = new Date().getFullYear();
  if (f.ageMin != null) where.push(`birth_year <= ${p(year - f.ageMin)}`);
  if (f.ageMax != null) where.push(`birth_year >= ${p(year - f.ageMax)}`);
  if (f.birthYearMin != null) where.push(`birth_year >= ${p(f.birthYearMin)}`);
  if (f.birthYearMax != null) where.push(`birth_year <= ${p(f.birthYearMax)}`);
  if (f.market !== undefined) where.push(`coalesce(on_market, false) = ${p(f.market)}`);
  if (f.retiredOnly) where.push("retired");
  else if (f.retired === false || f.retired === undefined) where.push("not retired");
  if (f.special === true) where.push("card_type <> 'normal'");
  if (f.special === false) where.push("card_type = 'normal'");
  for (const s of ["spe", "acc", "sta", "str", "con", "pas", "sho", "tac", "gkr", "gkh"] as const) {
    const v = f[`min_${s}`];
    if (v != null) where.push(`${s} >= ${p(v * 10)}`);
  }
  return { where: where.join(" and "), params };
}

export type PlayerPage = { items: PlayerRow[]; total: number; page: number; limit: number };

export async function searchPlayers(f: PlayerFilters): Promise<PlayerPage> {
  const page = f.page ?? 1;
  const limit = f.limit ?? 50;
  return cached(`players:${filtersKey({ ...f, page, limit })}`, 3600, async () => {
    const { where, params } = buildWhere(f);
    const col = SORT_SQL[f.sort ?? "ovr"] ?? "ovr_exact";
    const dir = f.dir ?? (f.sort === "name" || f.sort === "age" ? "asc" : "desc");
    // "age asc" means youngest first, i.e. birth_year desc.
    const sqlDir = f.sort === "age" ? (dir === "asc" ? "desc" : "asc") : dir;
    const order = `${col} ${sqlDir} nulls last, final_ovr desc, total_stat desc nulls last, id`;
    const [rows, count] = await Promise.all([
      query<PlayerRow>(
        `select ${LIST_COLUMNS} from players where ${where} order by ${order} limit ${limit} offset ${(page - 1) * limit}`,
        params,
      ),
      query<{ n: number }>(`select count(*)::int as n from players where ${where}`, params),
    ]);
    return { items: rows, total: count[0]?.n ?? 0, page, limit };
  });
}

export async function quickSearch(q: string, opts: { pos?: string; limit?: number } = {}): Promise<PlayerRow[]> {
  const term = asciiFold(q).slice(0, 60);
  const limit = Math.min(opts.limit ?? 12, 30);
  if (!term) return [];
  return cached(`qs:${term}:${opts.pos ?? ""}:${limit}`, 3600, () =>
    query<PlayerRow>(
      `select ${LIST_COLUMNS} from players
       where not hidden and search_text like $1 ${opts.pos ? "and (pos = $3 or sec_pos = $3)" : ""}
       order by (search_text like $2) desc, final_ovr desc, retired asc, id desc limit ${limit}`,
      opts.pos ? [`%${term}%`, `${term}%`, opts.pos] : [`%${term}%`, `${term}%`],
    ),
  );
}

export async function getPlayer(id: number): Promise<PlayerDetail | null> {
  return cached(`player:${id}`, 3600, async () => {
    const rows = await query<PlayerDetail>(
      `select ${LIST_COLUMNS}, birth_month, birth_day, jersey_number, boot, game_version, synced_at from players where id = $1`,
      [id],
    );
    return rows[0] ?? null;
  });
}

export async function getPlayersByIds(ids: number[]): Promise<PlayerRow[]> {
  if (!ids.length) return [];
  return query<PlayerRow>(`select ${LIST_COLUMNS} from players where id = any($1)`, [ids]);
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
      query<{ value: string; n: number }>(`select card_type as value, count(*)::int n from players where not hidden group by 1 order by 2 desc`),
      query<{ value: string; n: number }>(`select team_name as value, count(*)::int n from players where not hidden and not retired and team_name is not null group by 1 order by 1`),
      query<{ value: string; n: number; flag: string | null }>(`select country as value, count(*)::int n, max(flag_code) flag from players where not hidden and country is not null group by 1 order by 1`),
      query<{ n: number }>(`select count(*)::int n from players where not hidden`),
      query<{ finished_at: string }>(`select finished_at from sync_runs order by id desc limit 1`),
    ]);
    return { cardTypes: cards, teams, countries, total: total[0]?.n ?? 0, lastSync: sync[0]?.finished_at ?? null };
  }, "shared");
}

export async function getTeams(): Promise<(Team & { players: number; best: number | null })[]> {
  return cached("teams", 6 * 3600, () =>
    query(
      `select t.*, count(p.id)::int as players, max(p.final_ovr) as best
       from teams t left join players p on p.team_name = t.name and not p.hidden and not p.retired
       group by t.id order by t.kind, t.league nulls last, t.rating desc nulls last`,
    ),
    "shared",
  );
}

export async function getTeamBySlug(slug: string): Promise<Team | null> {
  return cached(`team:${slug}`, 6 * 3600, async () => (await query<Team>(`select * from teams where slug = $1`, [slug]))[0] ?? null);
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
