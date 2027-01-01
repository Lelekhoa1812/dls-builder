/* Loads the extracted dataset into Neon. Usage: pnpm db:seed */
import "dotenv/config";
import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { neon } from "@neondatabase/serverless";
import { exactOvr, type Stats } from "../src/lib/dls/stats";
import { enrich } from "./enrich/apply";

const url = process.env.DATABASE_URL_UNPOOLED ?? process.env.DATABASE_URL;
if (!url) throw new Error("DATABASE_URL is not set");
const sql = neon(url, { fullResults: false });

/**
 * Cards the source shows but this site does not. Matched on id and name, so a reused id never hides someone else.
 * "Dream FC" is the game's own starter team: those six have placeholder birth dates (1 January 1900).
 * Bouah is a spare copy: same year and rating as the main card, which has the photo and the club.
 * Cards of the same player from another year are editions of their own and stay visible.
 */
const HIDDEN_CARDS: Record<number, string> = {
  3486: "Jason Fielder", 3490: "Jonathan Dickison", 3493: "Desi Gayle", 3499: "Tauf Putra", 3504: "Tom McKibbin", 3507: "Ross Williams",
  28872: "Devid Eugene Bouah",
};

const load = <T = Record<string, unknown>,>(name: string): T[] => JSON.parse(gunzipSync(readFileSync(`data/source/${name}.json.gz`)).toString());
const loadJson = <T,>(name: string): T => JSON.parse(readFileSync(`data/source/${name}.json`, "utf8"));

const slugify = (s: string) =>
  s.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^a-z0-9]+/g, "-").replace(/(^-|-$)/g, "");
const ascii = (s: string) =>
  s.replace(/[øØ]/g, "o").replace(/[æÆ]/g, "ae").replace(/ß/g, "ss").replace(/[đĐ]/g, "d").replace(/[łŁ]/g, "l")
    .normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();

type Load = { table: string; rows: Record<string, unknown>[]; conflict: string; /** Only ever grows, so a clear drop means a bad download. */ stable?: boolean };

/** Refuses a download that is empty or much smaller than what is live, before anything is touched. */
async function guard(loads: Load[]) {
  const problems: string[] = [];
  for (const { table, rows, stable } of loads) {
    const live = Number((await sql.query(`select count(*)::int as n from ${table}`))[0].n);
    if (!rows.length && live) problems.push(`${table}: the download is empty, ${live} rows are live`);
    else if (stable && rows.length < live * 0.9) problems.push(`${table}: ${rows.length} rows, down from ${live}`);
  }
  if (problems.length && process.env.ALLOW_SHRINK !== "1") throw new Error(`Refusing to load. Set ALLOW_SHRINK=1 if this is expected.\n${problems.join("\n")}`);
}

/** Loads rows into an empty copy of the table. The live table is not touched. Returns the columns that were filled. */
async function stage({ table, rows }: Load, batch = 1500): Promise<string[]> {
  await sql.query(`drop table if exists sync_stage.${table}`);
  await sql.query(`create unlogged table sync_stage.${table} (like public.${table} including defaults)`);
  if (!rows.length) return [];
  const known = (await sql.query(`select column_name from information_schema.columns where table_schema = 'public' and table_name = $1`, [table])).map((r) => r.column_name as string);
  // A column the source has added is ignored until the schema has it.
  const cols = known.filter((c) => rows.some((r) => c in r));
  for (let i = 0; i < rows.length; i += batch) {
    await sql.query(
      `insert into sync_stage.${table} (${cols.join(", ")}) select ${cols.join(", ")} from jsonb_populate_recordset(null::public.${table}, $1::jsonb)`,
      [JSON.stringify(rows.slice(i, i + batch))],
    );
    process.stdout.write(`\r${table}: ${Math.min(i + batch, rows.length)}/${rows.length}`);
  }
  process.stdout.write("\n");
  return cols;
}

/** Copies a loaded table over the live one. */
function promote({ table, conflict }: Load, cols: string[]) {
  const keys = conflict.split(",").map((c) => c.trim());
  const rest = cols.filter((c) => !keys.includes(c));
  return `insert into ${table} (${cols.join(", ")}) select ${cols.join(", ")} from sync_stage.${table}
    on conflict (${conflict}) ${rest.length ? `do update set ${rest.map((c) => `${c} = excluded.${c}`).join(", ")}` : "do nothing"}`;
}

type RawPlayer = Record<string, any> & { id: number; name: string; stats: Stats; pos: string };
type Team = { id: number; name: string; fullName: string; kind: string; league: string | null; formation: string; rating: number; attack: number; midfield: number; defence: number };

/** Drops cached query results so fresh data shows immediately (L1 entries expire within 10 minutes). */
async function flushCache() {
  const url = process.env.UPSTASH_REDIS_REST_URL;
  const token = process.env.UPSTASH_REDIS_REST_TOKEN;
  if (!url || !token) return;
  const { Redis } = await import("@upstash/redis");
  const redis = new Redis({ url, token });
  let cursor = "0";
  let n = 0;
  do {
    const [next, keys] = await redis.scan(cursor, { match: "dls:v*", count: 500 });
    const data = keys.filter((k) => !k.startsWith("dls:rl:"));
    if (data.length) n += await redis.del(...data);
    cursor = String(next);
  } while (cursor !== "0");
  console.log(`flushed ${n} cache keys`);
}

async function main() {
  const schema = readFileSync("db/schema.sql", "utf8");
  for (const stmt of schema.split(/;\s*\n/).map((s) => s.trim()).filter(Boolean)) {
    await sql.query(stmt.replace(/^--.*$/gm, "").trim());
  }
  console.log("schema applied");

  const teams = loadJson<Team[]>("embedded_teams");
  const used = new Set<string>();
  const teamRows = teams.map((t) => {
    let slug = slugify(t.fullName || t.name);
    if (used.has(slug)) slug = `${slug}-${t.id}`;
    used.add(slug);
    return { id: t.id, name: t.name, full_name: t.fullName || t.name, slug, kind: t.kind, league: t.league, formation: t.formation, rating: t.rating, attack: t.attack, midfield: t.midfield, defence: t.defence };
  });
  const gameNames = loadJson<Record<string, { n?: string; f?: string; l?: string }>>("embedded_game_names");
  const source = load<RawPlayer>("players");
  const extra = enrich(source);
  const players = source.map((p) => {
    const g = p.game_name ?? gameNames[p.id];
    const base = `${(p.fname ?? "").trim()} ${(p.lname ?? p.name).trim()}`.trim();
    const display = g?.n ? g.n : g?.l ? `${g.f ?? ""} ${g.l}`.trim() : base;
    const s = p.stats ?? {};
    return {
      id: p.id, name: p.name, fname: p.fname, lname: p.lname, display_name: display, pos: p.pos, ...extra(p),
      year: p.year, rating: p.rating, final_ovr: p.final_ovr, ovr_exact: Math.floor(exactOvr(p.pos, s) * 1000 + 1e-6) / 1000,
      card_type: p.card_type, card_type_priority: p.card_type_priority, pos_priority: p.pos_priority,
      team_name: p.team_name, team_id: p.team_id, country: p.country, flag_code: p.flag_code,
      height: p.height, weight: p.weight, birth_year: p.birth_year, birth_month: p.birth_month, birth_day: p.birth_day,
      foot: p.foot, spe: s.spe, acc: s.acc, sta: s.sta, str: s.str, con: s.con, pas: s.pas, sho: s.sho, tac: s.tac,
      gkr: s.gkr, gkh: s.gkh, gkp: s.gkp, total_stat: p.total_stat, stats: s, on_market: p.on_market,
      jersey_number: p.jersey_number, boot: p.boot, dynamic_level: p.dynamic_level, has_photo: !!p.has_photo,
      retired: !!p.retired, hidden: !!p.hidden || HIDDEN_CARDS[p.id] === display, game_version: p.game_version, squads: p.squads,
      search_text: ascii([display, base, p.name, p.team_name, p.country].filter(Boolean).join(" ")),
      synced_at: p.synced_at,
    };
  });
  const mismatch = players.filter((p) => Math.floor(p.ovr_exact) !== p.final_ovr).length;
  console.log(`OVR model check: ${players.length - mismatch}/${players.length} cards match floor(exact OVR)`);
  if (mismatch > players.length * 0.01) throw new Error("Over 1% of cards no longer match the overall formula. The source's stats have probably changed shape.");

  const loads: Load[] = [
    { table: "teams", rows: teamRows, conflict: "id", stable: true },
    { table: "game_versions", rows: load("game_versions"), conflict: "key", stable: true },
    { table: "players", rows: players, conflict: "id", stable: true },
    { table: "player_versions", rows: load("player_versions"), conflict: "player_id, version_key", stable: true },
    { table: "player_version_changes", rows: load("player_version_changes"), conflict: "player_id, from_key, to_key" },
    { table: "player_version_new", rows: load("player_version_new"), conflict: "version_key, player_id" },
    { table: "seasons", rows: load("seasons"), conflict: "id", stable: true },
    { table: "events", rows: load("events"), conflict: "id" },
    { table: "drafts", rows: load("drafts"), conflict: "id" },
    { table: "classic_tours", rows: load("classic_tours"), conflict: "id" },
  ];
  await guard(loads);

  await sql.query("create schema if not exists sync_stage");
  const cols = new Map<string, string[]>();
  for (const l of loads) cols.set(l.table, await stage(l));

  // One transaction: visitors see the old data or the new data, and a failure changes nothing. User tables are untouched.
  const manifest = JSON.parse(readFileSync("data/source/manifest.json", "utf8"));
  await sql.transaction([
    sql.query("truncate player_versions, player_version_changes, player_version_new, seasons, events, drafts, classic_tours, teams"),
    sql.query("delete from game_versions where key not in (select key from sync_stage.game_versions)"),
    ...loads.filter((l) => cols.get(l.table)!.length).map((l) => sql.query(promote(l, cols.get(l.table)!))),
    sql.query("select dls_fill_base_club()"),
    sql.query("insert into sync_runs (finished_at, counts, source) values (now(), $1, $2)", [JSON.stringify(manifest.counts), manifest.source]),
  ]);
  await flushCache();
  for (const l of loads) await sql.query(`drop table if exists sync_stage.${l.table}`);
  await sql.query("analyze");
  console.log("seed complete");
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
