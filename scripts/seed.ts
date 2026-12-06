/* Loads the extracted dataset into Neon. Usage: pnpm db:seed */
import "dotenv/config";
import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { neon } from "@neondatabase/serverless";
import { exactOvr, type Stats } from "../src/lib/dls/stats";

const url = process.env.DATABASE_URL_UNPOOLED ?? process.env.DATABASE_URL;
if (!url) throw new Error("DATABASE_URL is not set");
const sql = neon(url, { fullResults: false });

const load = <T = Record<string, unknown>,>(name: string): T[] => JSON.parse(gunzipSync(readFileSync(`data/source/${name}.json.gz`)).toString());
const loadJson = <T,>(name: string): T => JSON.parse(readFileSync(`data/source/${name}.json`, "utf8"));

const slugify = (s: string) =>
  s.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^a-z0-9]+/g, "-").replace(/(^-|-$)/g, "");
const ascii = (s: string) =>
  s.replace(/[øØ]/g, "o").replace(/[æÆ]/g, "ae").replace(/ß/g, "ss").replace(/[đĐ]/g, "d").replace(/[łŁ]/g, "l")
    .normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();

async function upsert(table: string, rows: Record<string, unknown>[], conflict: string, batch = 800) {
  if (!rows.length) return;
  const keys = new Set(conflict.split(",").map((c) => c.trim()));
  const cols = Object.keys(rows[0]).filter((c) => !keys.has(c));
  const onConflict = cols.length ? `do update set ${cols.map((c) => `${c} = excluded.${c}`).join(", ")}` : "do nothing";
  for (let i = 0; i < rows.length; i += batch) {
    const chunk = rows.slice(i, i + batch);
    await sql.query(
      `insert into ${table} (${Object.keys(rows[0]).join(", ")})
       select ${Object.keys(rows[0]).join(", ")} from jsonb_populate_recordset(null::${table}, $1::jsonb)
       on conflict (${conflict}) ${onConflict}`,
      [JSON.stringify(chunk)],
    );
    process.stdout.write(`\r${table}: ${Math.min(i + batch, rows.length)}/${rows.length}`);
  }
  process.stdout.write("\n");
}

type RawPlayer = Record<string, any> & { id: number; stats: Stats; pos: string };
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

  // Replace reference data wholesale (user tables are untouched).
  await sql.query("truncate player_versions, player_version_changes, player_version_new, seasons, events, drafts, classic_tours");
  await sql.query("delete from game_versions where key not in (select distinct version_key from player_versions)");
  await sql.query("truncate teams");

  const teams = loadJson<Team[]>("embedded_teams");
  const used = new Set<string>();
  const teamRows = teams.map((t) => {
    let slug = slugify(t.fullName || t.name);
    if (used.has(slug)) slug = `${slug}-${t.id}`;
    used.add(slug);
    return { id: t.id, name: t.name, full_name: t.fullName || t.name, slug, kind: t.kind, league: t.league, formation: t.formation, rating: t.rating, attack: t.attack, midfield: t.midfield, defence: t.defence };
  });
  await upsert("teams", teamRows, "id");

  await upsert("game_versions", load("game_versions"), "key");

  const gameNames = loadJson<Record<string, { n?: string; f?: string; l?: string }>>("embedded_game_names");
  const players = load<RawPlayer>("players").map((p) => {
    const g = p.game_name ?? gameNames[p.id];
    const base = `${(p.fname ?? "").trim()} ${(p.lname ?? p.name).trim()}`.trim();
    const display = g?.n ? g.n : g?.l ? `${g.f ?? ""} ${g.l}`.trim() : base;
    const s = p.stats ?? {};
    return {
      id: p.id, name: p.name, fname: p.fname, lname: p.lname, display_name: display, pos: p.pos, sec_pos: p.sec_pos,
      year: p.year, rating: p.rating, final_ovr: p.final_ovr, ovr_exact: Number(exactOvr(p.pos, s).toFixed(3)),
      card_type: p.card_type, card_type_priority: p.card_type_priority, pos_priority: p.pos_priority,
      team_name: p.team_name, team_id: p.team_id, country: p.country, flag_code: p.flag_code,
      height: p.height, weight: p.weight, birth_year: p.birth_year, birth_month: p.birth_month, birth_day: p.birth_day,
      foot: p.foot, spe: s.spe, acc: s.acc, sta: s.sta, str: s.str, con: s.con, pas: s.pas, sho: s.sho, tac: s.tac,
      gkr: s.gkr, gkh: s.gkh, gkp: s.gkp, total_stat: p.total_stat, stats: s, on_market: p.on_market,
      jersey_number: p.jersey_number, boot: p.boot, dynamic_level: p.dynamic_level, has_photo: !!p.has_photo,
      retired: !!p.retired, hidden: !!p.hidden, game_version: p.game_version, squads: p.squads,
      search_text: ascii([display, base, p.name, p.team_name, p.country].filter(Boolean).join(" ")),
      synced_at: p.synced_at,
    };
  });
  const mismatch = players.filter((p) => Math.floor(p.ovr_exact) !== p.final_ovr).length;
  console.log(`OVR model check: ${players.length - mismatch}/${players.length} cards match floor(exact OVR)`);
  await upsert("players", players, "id");

  await upsert("player_versions", load("player_versions"), "player_id, version_key", 1500);
  await upsert("player_version_changes", load("player_version_changes"), "player_id, from_key, to_key");
  await upsert("player_version_new", load("player_version_new"), "version_key, player_id");
  await upsert("seasons", load("seasons"), "id");
  await upsert("events", load("events"), "id");
  await upsert("drafts", load("drafts"), "id");
  await upsert("classic_tours", load("classic_tours"), "id");

  const manifest = JSON.parse(readFileSync("data/source/manifest.json", "utf8"));
  await sql.query("insert into sync_runs (finished_at, counts, source) values (now(), $1, $2)", [JSON.stringify(manifest.counts), manifest.source]);
  await sql.query("analyze");
  await flushCache();
  console.log("seed complete");
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
