import "dotenv/config";
import assert from "node:assert/strict";
import { before, test } from "node:test";
import { createServerTools, hydrateSquad } from "../src/lib/chat/server-tools";
import { LIST_COLUMNS, POTENTIAL_SQL, getPlayersByIds, searchPlayers } from "../src/lib/server/players";
import { parseFilters } from "../src/lib/dls/filters";
import { cardPotential } from "../src/lib/dls/upgrade";
import { query } from "../src/lib/server/db";
import type { PlayerRow } from "../src/lib/dls/types";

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
  const seconds = (p: Any): string[] => (p.sec ? p.sec.split(",") : []);
  const sec = await call("search_players", { secPos: ["RB"], limit: 25 });
  assert.ok(sec.total > 0 && sec.players.every((p: Any) => seconds(p).includes("RB")), "secPos matches the second position only");
  assert.ok(sec.applied.some((a: string) => a.includes("secondary position is RB")));
  const can = await call("search_players", { canPlay: ["RB"], limit: 40 });
  assert.ok(can.players.every((p: Any) => p.pos === "RB" || seconds(p).includes("RB")));
  assert.ok(can.total > sec.total, "can-play includes natural RBs too");
  const prim = await call("search_players", { pos: ["RB"], limit: 1 });
  assert.ok(can.total >= prim.total + sec.total - 1, "can-play = primary + secondary");
  const adapt = await call("search_players", { adaptable: ["RB"], limit: 40 });
  assert.ok(adapt.total > 0);
  assert.ok(adapt.players.every((p: Any) => p.pos !== "RB" && !seconds(p).includes("RB") && p.pos !== "GK"), "adaptable excludes natural/secondary and keepers");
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
  assert.ok(both.players.every((p: Any) => p.card !== "normal" && (p.pos === "CM" || String(p.sec).split(",").includes("CM"))));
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

run("name-shape filters: starts, ends, first, last, not, length are exact and accent-insensitive", async () => {
  const a = await call("search_players", { nameStarts: "A", limit: 25 });
  assert.ok(a.total > 100);
  assert.ok(a.players.every((p: Any) => /^a/i.test(p.name.normalize("NFD").replace(/[\u0300-\u036f]/g, ""))), "all start with A");
  const o = await call("search_players", { nameStarts: "Ø", limit: 10 });
  assert.ok(o.total > 0 && o.players.every((p: Any) => /^[oø]/i.test(p.name)), "Ø folds to O");
  const e = await call("search_players", { nameEnds: "inho", limit: 25 });
  assert.ok(e.total >= 5 && e.players.every((p: Any) => /inho$/i.test(p.name)));
  const l = await call("search_players", { lastStarts: "Silva", limit: 10 });
  assert.ok(l.total > 3 && l.players.every((p: Any) => /silva/i.test(p.name)));
  const n = await call("search_players", { q: "silva", nameNot: ["david", "bernardo"], limit: 25 });
  assert.ok(n.total > 0 && n.players.every((p: Any) => !/david|bernardo/i.test(p.name)));
  const short = await call("search_players", { nameLenMax: 4, limit: 25 });
  assert.ok(short.total > 0 && short.players.every((p: Any) => p.name.length <= 4));
  assert.ok(a.applied.includes('display name starts with "A"'));
  // a typed wildcard is literal, not a pattern
  const pct = await call("search_players", { nameStarts: "%", limit: 5 });
  assert.equal(pct.total, 0);
});

run("max stats, weight, shirt number, birth month, second-position flag and weighted-stat sort work", async () => {
  const slow = await call("search_players", { pos: ["CB"], maxStats: { spe: 65 }, ovrMin: 70, limit: 10, withStats: true });
  assert.ok(slow.total > 0 && slow.players.every((p: Any) => p.stats.spe <= 65.9), "max speed respected");
  const mix = await call("search_players", { pos: ["LW"], mix: "spe:1,acc:1", limit: 8, withStats: true });
  const score = mix.players.map((p: Any) => p.stats.spe + p.stats.acc);
  assert.deepEqual(score, [...score].sort((a: number, b: number) => b - a), "sorted by speed plus acceleration");
  assert.ok(mix.applied.some((a: string) => a.includes("weighted stat mix")));
  const bad = await call("search_players", { pos: ["LW"], mix: "spe:1;DROP TABLE players", limit: 2 });
  assert.ok(bad.total > 0, "a malformed mix is ignored, never reaches SQL");
  const dec = await call("search_players", { birthMonth: 12, limit: 5 });
  assert.ok(dec.total > 100 && dec.players.length === 5);
  const heavy = await call("search_players", { weightMin: 90, limit: 5 });
  assert.ok(heavy.total > 0);
  const none = await call("search_players", { hasSecPos: false, limit: 5 });
  const some = await call("search_players", { hasSecPos: true, limit: 5 });
  assert.ok(none.players.every((p: Any) => !p.sec) && some.players.every((p: Any) => !!p.sec));
  const j = await call("search_players", { jersey: 10, limit: 5 });
  assert.ok(j.total > 10);
});

run("analyze_players groups and counts, and plan_task flags unknown tools and edits before data", async () => {
  const g = await call("analyze_players", { groupBy: "pos", ovrMin: 85, stat: "spe", limit: 20 });
  assert.ok(g.matching > 0 && g.rows.length > 3);
  assert.equal(g.rows.reduce((s: number, r: Any) => s + r.n, 0), g.matching, "group sizes add up to the matches");
  assert.ok(g.rows.every((r: Any) => r.avgStat != null && r.bestName));
  const c = await call("analyze_players", { groupBy: "country", ovrMin: 80, orderBy: "avgOvr", minCount: 5, limit: 5 });
  assert.ok(c.rows.every((r: Any) => r.n >= 5));
  const bad = await call("plan_task", { goal: "build", intent: "build_xi", steps: [{ do: "put on pitch", tool: "apply_lineup" }, { do: "magic", tool: "teleport" }] });
  assert.equal(bad.accepted, false);
  assert.ok(bad.warnings.some((w: string) => w.includes("teleport")) && bad.warnings.some((w: string) => w.includes("before any search")));
  const good = await call("plan_task", { goal: "best XI", intent: "build_xi", steps: [{ do: "solve", tool: "optimize_xi" }, { do: "apply", tool: "apply_lineup" }] });
  assert.equal(good.accepted, true);
});

run("optimize_xi: caps, locks, emphasis and the builder's own overall all line up", async () => {
  const r = await call("optimize_xi", { speedWeight: 0, formations: ["4-3-3", "3-5-2"], mustInclude: ["Messi"], exclude: ["Haaland"] });
  assert.ok(r.best.slots.some((s: Any) => s.player?.name === "Lionel Messi"), "locked player starts");
  assert.ok(r.best.slots.every((s: Any) => s.player?.name !== "Erling Haaland"));
  assert.equal(r.allFormations.length, 2);
  // the reported average is the mean of decimal OVR, which is what the builder shows after applying
  const rows = await getPlayersByIds(r.apply.slots.map((s: Any) => s.playerId));
  const mean = rows.reduce((s, p) => s + Number(p.ovr_exact ?? p.final_ovr), 0) / rows.length;
  assert.ok(Math.abs(mean - r.best.avgOvr) <= 0.06, `${mean} vs ${r.best.avgOvr}`);
  const cap = await call("optimize_xi", { speedWeight: 0, maxPerCountry: 1, formations: ["4-3-3"] });
  const countries = cap.best.slots.filter((s: Any) => s.player).map((s: Any) => s.player.country);
  assert.equal(new Set(countries).size, countries.length, "every country once");
  assert.ok(cap.best.avgOvr <= r.best.avgOvr + 0.5);
  const tall = await call("optimize_xi", { emphasis: [{ stat: "height", weight: 0.5, groups: ["DEF"] }], formations: ["4-3-3"] });
  const base = await call("optimize_xi", { speedWeight: 0, formations: ["4-3-3"] });
  const dh = (x: Any) => { const d = x.best.slots.filter((s: Any) => ["CB", "LB", "RB"].includes(s.role) && s.player); return d.reduce((a: number, s: Any) => a + (s.player.height ?? 0), 0) / d.length; };
  assert.ok(dh(tall) > dh(base), "taller defence when asked");
});

run("what_if solves each option and reports the best", async () => {
  const r = await call("what_if", { strategies: [{ label: "free", speedWeight: 0, formations: ["4-3-3"] }, { label: "natural only", speedWeight: 0, maxFit: "natural", formations: ["4-3-3"] }] });
  assert.equal(r.options.length, 2);
  assert.ok(r.options.every((o: Any) => o.avgOvr != null && o.apply?.slots?.length));
  const free = r.options.find((o: Any) => o.label === "free");
  const nat = r.options.find((o: Any) => o.label === "natural only");
  assert.ok(free.avgOvr >= nat.avgOvr, "a looser rule never scores lower");
});

run("web names link back to cards: full names beat bare words, club words are not read as players", async () => {
  const { linkPlayers } = await import("../src/lib/chat/web");
  const found = await linkPlayers(["Lionel Messi and Cristiano Ronaldo met Roberto Baggio. Arjen Robben is bald."]);
  const names = found.map((x) => x.name);
  assert.ok(names.includes("Lionel Messi") && names.includes("Cristiano Ronaldo") && names.includes("Arjen Robben"), names.join());
  assert.ok(!names.includes("Roberto"), "the first name of Roberto Baggio is not the mononym card Roberto");
});

run("exclusions and one-card-per-player: no Brazilians, no club, no card type, and a person appears once", async () => {
  const r = await call("search_players", { pos: ["CB"], notCountry: ["Brazil"], ovrMin: 80, limit: 25 });
  assert.ok(r.total > 5 && r.players.every((p: Any) => p.country !== "Brazil"));
  assert.ok(r.applied.includes("nationality is NOT Brazil"));
  const t = await call("search_players", { notTeam: ["real madrid"], team: ["real madrid", "barcelona"], limit: 25 });
  assert.ok(t.total > 0 && t.players.every((p: Any) => p.team === "Barcelona"), "team minus team leaves the other");
  const k = await call("search_players", { notCard: ["normal"], limit: 25 });
  assert.ok(k.players.every((p: Any) => p.card !== "normal"));
  const dup = await call("search_players", { q: "yamal", limit: 25 });
  const one = await call("search_players", { q: "yamal", onePerPlayer: true, limit: 25 });
  assert.ok(dup.total > 1 && one.total === new Set(dup.players.map((p: Any) => p.name)).size, `cards ${dup.total} people ${one.total}`);
  const top = await call("search_players", { pos: ["LW", "RW"], sort: "spe", onePerPlayer: true, limit: 25 });
  const names = top.players.map((p: Any) => p.name);
  assert.equal(new Set(names).size, names.length, "no repeats");
  const bad = await call("search_players", { notCountry: ["Atlantis"] });
  assert.ok(bad.problem && bad.total === 0, "an unknown excluded name is reported, not ignored");
  const x = await call("optimize_xi", { speedWeight: 0, notCountry: ["Brazil"], formations: ["4-3-3"] });
  assert.ok(x.best.slots.every((s: Any) => s.player?.country !== "Brazil"));
});

run("search pages: pageInfo walks the whole list, facet counts every match, countOnly returns no rows", async () => {
  const p1 = await call("search_players", { lastStarts: "A", limit: 50 });
  assert.ok(p1.total > 50 && p1.pageInfo.hasNext && p1.pageInfo.nextPage === 2);
  assert.equal(p1.players.length, 50);
  const p2 = await call("search_players", { lastStarts: "A", limit: 50, page: 2 });
  assert.ok(p2.players.every((p: Any) => !p1.players.some((q: Any) => q.id === p.id)), "page 2 is new rows");
  const f = await call("search_players", { lastStarts: "A", countOnly: true, facet: "pos" });
  assert.equal(f.players.length, 0);
  assert.equal(f.facet.counts.reduce((n: number, r: Any) => n + r.n, 0), f.total, "facet counts add up to the total");
});

run("position_coverage shows where a tight filter has players and which roles are thin", async () => {
  const r = await call("position_coverage", { lastStarts: "A", formation: "4-3-3" });
  assert.equal(r.positions.length, 15);
  assert.equal(r.roles.length, 11);
  assert.ok(r.total > 0 && r.verdict);
  const none = await call("position_coverage", { lastStarts: "Zzzq", formation: "4-3-3" });
  assert.equal(none.total, 0);
  assert.ok(none.roles.every((x: Any) => x.canFill === "nobody"));
});

run("optimize_xi slotRules: per-role filters, pins, maxFit per slot, and empty slots explain themselves", async () => {
  // Defence must be tall and strong, the rest unrestricted; one named star is pinned to the left wing.
  const r = await call("optimize_xi", { speedWeight: 0, formations: ["4-3-3"], slotRules: [{ roles: ["CB"], heightMin: 190 }, { roles: ["LW"], pin: "Mbappe" }] });
  const cbs = r.best.slots.filter((s: Any) => s.role === "CB");
  assert.ok(cbs.length === 2 && cbs.every((s: Any) => s.player && s.player.height >= 190), "centre-backs are 190cm+");
  const lw = r.best.slots.find((s: Any) => s.role === "LW");
  assert.match(lw.player.name, /Mbapp/);
  assert.equal(r.rulesApplied.length, 2);
  assert.ok(r.slotReport.some((s: Any) => s.source === "pinned" || s.source === "requested"));
  // A rule nobody can meet leaves that slot empty and says why, instead of quietly using someone who breaks it.
  const hard = await call("optimize_xi", { speedWeight: 0, formations: ["4-3-3"], slotRules: [{ roles: ["CB"], lastStarts: "Zzzq" }] });
  assert.equal(hard.best.unfilled, 2);
  assert.ok(hard.diagnosis.length === 2 && /No card at all matches/.test(hard.diagnosis[0].why), JSON.stringify(hard.diagnosis));
  assert.ok(hard.best.slots.filter((s: Any) => s.role !== "CB").every((s: Any) => s.player), "other roles still filled");
});

run("optimize_xi onlySlots and keepSlots fix some positions and leave the rest of the squad alone", async () => {
  const cur = (tools.get_squad as Any) && (await call("get_squad", {}));
  const seen = new Set<number>();
  const filled = cur.slots.filter((s: Any) => s.player && !seen.has(s.player.id) && seen.add(s.player.id)).map((s: Any) => s.slot);
  const keep = await call("optimize_xi", { speedWeight: 0, keepSlots: filled.slice(0, 5) });
  for (const i of filled.slice(0, 5)) assert.equal(keep.slotReport[i].player, cur.slots[i].player.name, `slot ${i} kept`);
  assert.equal(keep.best.formation, cur.formation);
  const only = await call("optimize_xi", { speedWeight: 0, onlySlots: [filled[0]] });
  const same = only.slotReport.filter((s: Any) => s.slot !== filled[0] && filled.includes(s.slot));
  assert.ok(same.every((s: Any) => s.player === cur.slots[s.slot].player.name), "everything but the chosen slot is untouched");
});

run("a formation the user typed is solved even when the model forgets to pass it; a role-less pin warns", async () => {
  const named = createServerTools({ squad: null, namedFormations: ["4-3-3"] });
  const r: Any = await (named.optimize_xi as Any).execute({ speedWeight: 0 }, opts);
  assert.equal(r.allFormations.length, 1);
  assert.equal(r.best.formation, "4-3-3");
  const am = await call("optimize_xi", { speedWeight: 0, formations: ["4-3-3"], slotRules: [{ slots: [6], pin: "Isco" }] });
  assert.ok((am.notes ?? []).some((n: string) => /pin by roles/.test(n)) || am.best.slots[6].fit !== "out", JSON.stringify(am.notes));
});

run("sorting by potential in SQL agrees with the potential shown on the card", async () => {
  const rows = await query<PlayerRow & { sql: string }>(`select ${LIST_COLUMNS}, ${POTENTIAL_SQL} as sql from players where id % 15 = 0`);
  const off = rows.filter((p) => Math.abs(Number(p.sql) - cardPotential(p)) > 1e-6);
  assert.ok(rows.length > 500);
  assert.deepEqual(off.slice(0, 3).map((p) => [p.id, p.sql, cardPotential(p)]), []);
  const top: Any = await call("search_players", { sort: "potential", limit: 10 });
  const shown = top.players.map((p: Any) => p.potential);
  assert.deepEqual(shown, [...shown].sort((a, b) => b - a));
});
