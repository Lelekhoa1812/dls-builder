// Extracts the public DLS dataset exposed by the source site's PostgREST API.
// Usage: node scripts/extract-source.mjs [table ...]
import { writeFile, mkdir } from "node:fs/promises";
import { gzipSync } from "node:zlib";

const BASE = process.env.SOURCE_API ?? "https://api.dls-hung1001.io.vn/rest/v1";
// Public anon key shipped in the source site's client bundle.
const KEY =
  process.env.SOURCE_ANON_KEY ??
  "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJyb2xlIjoiYW5vbiIsImlzcyI6InN1cGFiYXNlIiwiaWF0IjoxNzAwMDAwMDAwLCJleHAiOjQxMDI0NDQ4MDB9.bKtr9xaRaF7wxGtrU9dfW8nbq2MtUlOA99pXC3zYsnw";

const TABLES = {
  players: "id",
  player_versions: "version_key,player_id",
  player_version_changes: "player_id,from_key,to_key",
  player_version_new: "version_key,player_id",
  game_versions: "key",
  seasons: "id",
  events: "id",
  drafts: "id",
  classic_tours: "id",
  special_offers: "id",
  decimal_stats_overview: "version_key",
};
const PAGE = 1000;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function fetchPage(table, order, offset) {
  const url = `${BASE}/${table}?select=*&order=${order}&offset=${offset}&limit=${PAGE}`;
  for (let attempt = 1; ; attempt++) {
    const res = await fetch(url, { headers: { apikey: KEY, Authorization: `Bearer ${KEY}` } });
    if (res.ok) return res.json();
    if (attempt >= 5) throw new Error(`${table} @${offset}: HTTP ${res.status} ${await res.text()}`);
    await sleep(1000 * attempt);
  }
}

async function extract(table) {
  const order = TABLES[table].split(",").map((c) => `${c}.asc`).join(",");
  const rows = [];
  for (;;) {
    // Advance by what arrived and stop only on an empty page: the server may cap pages below PAGE.
    const page = await fetchPage(table, order, rows.length);
    if (!page.length) break;
    rows.push(...page);
    process.stdout.write(`\r${table}: ${rows.length}`);
    await sleep(150); // be polite to the source
  }
  process.stdout.write("\n");
  await writeFile(`data/source/${table}.json.gz`, gzipSync(JSON.stringify(rows)));
  return rows.length;
}

await mkdir("data/source", { recursive: true });
const wanted = process.argv.slice(2).length ? process.argv.slice(2) : Object.keys(TABLES);
const summary = {};
for (const t of wanted) summary[t] = await extract(t);
await writeFile("data/source/manifest.json", JSON.stringify({ extractedAt: new Date().toISOString(), source: BASE, counts: summary }, null, 2));
console.log(summary);
