import "dotenv/config";
import assert from "node:assert/strict";
import { before, test } from "node:test";
import { createServerTools, hydrateSquad } from "../src/lib/chat/server-tools";
import { getPlayersByIds, searchPlayers } from "../src/lib/server/players";
import { parseFilters } from "../src/lib/dls/filters";

const run = process.env.DATABASE_URL ? test : test.skip;
const opts = { toolCallId: "t", messages: [] } as never;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
let tools: ReturnType<typeof createServerTools>;
const call = async (name: keyof typeof tools, input: unknown): Promise<Any> => (tools[name] as Any).execute(input, opts);

before(async () => {
  if (!process.env.DATABASE_URL) return;
  const top = await searchPlayers(parseFilters({ pos: "GK,CB,LB,RB,CM,CM,LW,CF,RW", limit: "40" }));
  const by = (pos: string) => top.items.find((p) => p.pos === pos)!;
  const squad = await hydrateSquad({ name: "T", formation: "4-3-3", slots: [by("GK"), by("CB"), by("CB"), by("LB"), by("RB"), by("CM"), by("LW"), by("CF"), by("RW")].map((p) => p?.id ?? null).concat([null, null] as never[]).slice(0, 11), bench: [] });
  tools = createServerTools({ squad });
});

run("search resolves club nicknames and reports how it matched", async () => {
  const r = await call("search_players", { team: ["real madrid"], sort: "ovr", limit: 5 });
  assert.ok(r.total > 5, "Real Madrid has players");
  assert.ok(r.players.every((p: Any) => p.team === "R Madrid"));
  assert.deepEqual(r.resolved.map((x: Any) => x.matched), ["R Madrid"]);
  assert.ok(r.applied.some((a: string) => a.includes("R Madrid")));
  assert.ok(r.players[0].ovr >= r.players[4].ovr, "sorted by ovr desc");
});

run("stat filters and stat sort are honoured and surfaced", async () => {
  const r = await call("search_players", { pos: ["LW", "RW"], minStats: { spe: 90 }, sort: "spe", limit: 8 });
  assert.ok(r.total > 0);
  for (const p of r.players) {
    assert.ok(["LW", "RW"].includes(p.pos));
    assert.ok(p.spe >= 90, `spe ${p.spe}`);
  }
  const speeds = r.players.map((p: Any) => p.spe);
  assert.deepEqual(speeds, [...speeds].sort((a: number, b: number) => b - a));
  assert.ok(r.applied.some((a: string) => a.startsWith("SPE at least 90")));
});

run("name search is accent-insensitive and AND across words", async () => {
  const a = await call("search_players", { q: "odegaard", limit: 3 });
  assert.ok(a.total >= 1 && a.players[0].name.toLowerCase().includes("degaard"));
  const b = await call("search_players", { q: "odegaard martin", limit: 3 });
  assert.ok(b.total >= 1);
  const c = await call("search_players", { q: "odegaard zzzzqq", limit: 3 });
  assert.equal(c.total, 0);
});

run("impossible combinations explain themselves with relax hints", async () => {
  const r = await call("search_players", { pos: ["GK"], minStats: { spe: 99 }, ovrMin: 80 });
  assert.equal(r.total, 0);
  assert.ok(Array.isArray(r.relax) && r.relax.length > 0, "relax suggestions present");
  assert.ok(r.relax.every((x: Any) => x.total > 0));
  const hopeless = await call("search_players", { pos: ["GK"], minStats: { spe: 99, sho: 99 }, ovrMin: 99, ageMax: 15 });
  assert.equal(hopeless.total, 0);
  assert.ok(hopeless.relaxTip || hopeless.relax?.length);
});

run("unmatched names stop the search and offer alternatives", async () => {
  const r = await call("search_players", { team: ["qwertyuiop"] });
  assert.equal(r.total, 0);
  assert.match(r.problem, /Could not match/);
});

run("country, card, age, height and market filters combine", async () => {
  const r = await call("search_players", { country: ["brazil"], card: ["Dream Star 26"], ageMax: 40, heightMin: 150, special: true, limit: 5 });
  assert.ok(r.applied.some((a: string) => a.includes("Brazil")));
  assert.ok(r.applied.some((a: string) => a.includes("dreamstar26")));
  for (const p of r.players) assert.equal(p.country, "Brazil");
});

run("lookup, formations, squad, ranking and slot suggestions work end to end", async () => {
  const l = await call("lookup_names", { kind: "team", query: "man utd" });
  assert.equal(l.resolution.value, "Manchester U");
  const f = await call("get_formation", { name: "4-3-3" });
  assert.equal(f.slots.length, 11);
  const bad = await call("get_formation", { name: "9-9-9" });
  assert.ok(bad.error);
  const lf = await call("list_formations", {});
  assert.equal(lf.tabs.length, 8);
  const sq = await call("get_squad", {});
  assert.equal(sq.formation, "4-3-3");
  assert.ok(sq.filled >= 8 && sq.ratings.overall > 60);
  assert.ok(sq.emptySlots.length >= 1);
  const rk = await call("rank_formations", { top: 3 });
  assert.equal(rk.ranked.length, 3);
  assert.ok(rk.ranked[0].counts.natural >= rk.ranked[2].counts.natural);
  const sg = await call("suggest_for_slot", { slot: 9, limit: 5, ovrMin: 80 });
  assert.equal(sg.role, "CF");
  assert.ok(sg.candidates.length > 0);
  assert.ok(sg.candidates.every((c: Any) => c.fit && c.ovr >= 80));
  const ex = await call("explain_filters", { topic: "team" });
  assert.match(ex.team, /exact match/);
  const teams = await call("list_teams", { league: "La Liga" });
  assert.ok(teams.teams.some((t: Any) => t.name === "R Madrid"));
  const gp = await call("get_players", { ids: sq.slots.filter((s: Any) => s.player).slice(0, 2).map((s: Any) => s.player.id) });
  assert.equal(gp.players.length, 2);
  assert.ok(gp.players[0].stats);
});

run("plan_lineup proposes a full XI in one call with an apply payload", async () => {
  const r = await call("plan_lineup", { formation: "4-3-3", country: ["Brazil"], benchSize: 7 });
  assert.equal(r.proposal.length, 11);
  assert.ok(r.unfilled.length === 0, `unfilled ${r.unfilled}`);
  assert.ok(r.proposal.every((p: Any) => p.country === "Brazil"));
  assert.equal(new Set(r.proposal.map((p: Any) => p.id)).size, 11, "no duplicates");
  assert.equal(r.proposal[0].pos, "GK");
  assert.equal(r.apply.slots.length, 11);
  assert.ok(r.bench.filter((b: Any) => b.pos === "GK").length <= 2, "bench is not all keepers");
  assert.ok(r.bench.length >= 5 && r.bench.every((b: Any) => !r.proposal.some((p: Any) => p.id === b.id)));
  const bad = await call("plan_lineup", { team: ["qwertyuiop"] });
  assert.match(bad.problem, /Could not match/);
});

run("plan_lineup honours per-role filters and never repeats a person", async () => {
  const r = await call("plan_lineup", { formation: "4-2-3-1", roleFilters: [{ pos: ["CB"], heightMin: 188 }, { pos: ["LM", "RM", "LW", "RW"], minStats: { spe: 90 } }] });
  assert.equal(r.unfilled.length, 0);
  const cbs = r.proposal.filter((p: Any) => p.role === "CB");
  assert.ok(cbs.length === 2 && cbs.every((p: Any) => p.height >= 188), `CB heights ${cbs.map((p: Any) => p.height)}`);
  const wide = r.proposal.filter((p: Any) => ["LM", "RM"].includes(p.role));
  const fast = await call("get_players", { ids: wide.map((p: Any) => p.id) });
  assert.ok(fast.players.every((p: Any) => p.stats.spe >= 90), "wide players are fast");
  assert.equal(r.relaxed, undefined, "nothing needed relaxing");
  const names = [...r.proposal, ...r.bench].map((p: Any) => p.name);
  assert.equal(new Set(names).size, names.length, "each person once");
});

run("plan_lineup relaxes numeric limits for slots nobody satisfies, and says so", async () => {
  const r = await call("plan_lineup", { formation: "4-3-3", country: ["Brazil"], minStats: { spe: 95 }, benchSize: 0 });
  assert.equal(r.unfilled.length, 0);
  assert.ok(r.relaxed.length > 0 && r.relaxed.every((x: Any) => x.dropped));
});

run("position filters: secondary, can-play and adaptable behave as documented", async () => {
  const sec = await call("search_players", { secPos: ["RB"], limit: 25 });
  assert.ok(sec.total > 0 && sec.players.every((p: Any) => p.sec === "RB"), "secPos matches the second position only");
  assert.ok(sec.applied.some((a: string) => a.includes("secondary position is RB")));
  const can = await call("search_players", { canPlay: ["RB"], limit: 40 });
  assert.ok(can.players.every((p: Any) => p.pos === "RB" || p.sec === "RB"));
  assert.ok(can.total > sec.total, "can-play includes natural RBs too");
  const prim = await call("search_players", { pos: ["RB"], limit: 1 });
  assert.ok(can.total >= prim.total + sec.total - 1, "can-play = primary + secondary");
  const adapt = await call("search_players", { adaptable: ["RB"], limit: 40 });
  assert.ok(adapt.total > 0);
  assert.ok(adapt.players.every((p: Any) => p.pos !== "RB" && p.sec !== "RB" && p.pos !== "GK"), "adaptable excludes natural/secondary and keepers");
  assert.ok(adapt.players.every((p: Any) => ["RWB", "RM", "CB"].includes(p.pos)), `adapters ${[...new Set(adapt.players.map((p: Any) => p.pos))]}`);
  const none = await call("search_players", { adaptable: ["GK"] });
  assert.equal(none.total, 0);
});

run("market and special/normal toggles filter and are reported", async () => {
  const m = await call("search_players", { market: true, limit: 5 });
  const nm = await call("search_players", { market: false, limit: 5 });
  assert.ok(m.total > 0 && nm.total > 0);
  assert.ok(m.applied.includes("on the transfer market") && nm.applied.includes("not on the transfer market"));
  const sp = await call("search_players", { special: true, limit: 20 });
  const nr = await call("search_players", { special: false, limit: 20 });
  assert.ok(sp.players.every((p: Any) => p.card !== "normal") && nr.players.every((p: Any) => p.card === "normal"));
  const all = await call("search_players", { limit: 1 });
  assert.equal(all.total, sp.total + nr.total, "special + normal partition the pool");
  const both = await call("search_players", { market: true, special: true, canPlay: ["CM"], limit: 10 });
  assert.ok(both.players.every((p: Any) => p.card !== "normal" && (p.pos === "CM" || p.sec === "CM")));
});

run("batch lookup returns requested ids", async () => {
  const rows = await getPlayersByIds([1, 2, 3]);
  assert.ok(rows.length >= 1);
});

run("retiredOnly returns only retired cards and find_players batches names", async () => {
  const r = await call("search_players", { retiredOnly: true, pos: ["GK"], limit: 10 });
  assert.ok(r.total > 0, "retired goalkeepers exist");
  assert.ok(r.applied.includes("only retired/removed cards"));
  const cur = await call("search_players", { pos: ["GK"], limit: 1 });
  assert.ok(r.total < cur.total + r.total);
  const f = await call("find_players", { names: ["Messi", "Dani Alves", "Zzzqqq Nobody", "Messi"], perName: 2 });
  assert.equal(f.results.length, 3, "duplicates collapsed");
  assert.deepEqual(f.notFound, ["Zzzqqq Nobody"]);
  assert.ok(f.results[0].matches.length >= 1 && f.results[0].matches.length <= 2);
});

run("plan_lineup maxFit natural never uses secondary or adapted players", async () => {
  const strict = await call("plan_lineup", { formation: "4-3-3", country: ["Brazil"], maxFit: "natural" });
  const used = strict.proposal.filter((s: Any) => s.player !== null && s.fit);
  assert.ok(used.length > 0);
  assert.ok(used.every((s: Any) => s.fit === "natural"), "only natural fits");
  const loose = await call("plan_lineup", { formation: "4-3-3", country: ["Brazil"], maxFit: "adapted" });
  assert.ok(loose.proposal.filter((s: Any) => s.fit).length >= used.length, "looser matching fills at least as many roles");
});

run("web_search returns cited results or a clear error (never throws)", async () => {
  const r = await call("web_search", { query: "Dream League Soccer 2026 formations guide", numResults: 3 });
  if (r.error) { assert.match(r.error, /Web search/); return; }
  assert.ok(r.results.length >= 1 && r.results.length <= 3);
  assert.ok(r.results.every((x: Any) => /^https?:\/\//.test(x.url) && x.excerpt.length <= 700));
});
