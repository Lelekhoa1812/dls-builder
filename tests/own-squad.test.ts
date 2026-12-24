import assert from "node:assert/strict";
import { test } from "node:test";
import { exactApply } from "../src/lib/chat/client-tools";
import { assessFormation, keepEveryone } from "../src/lib/chat/formation-info";
import { RATING_FIRST, aboutOwnPlayers, solveFormation, wantsMaxRating } from "../src/lib/chat/optimize";
import { serverToolInputs } from "../src/lib/chat/schemas";
import type { PlayerRow } from "../src/lib/dls/types";

let id = 0;
const card = (pos: string, ovr: number, sec_pos: string | null = null) => ({ id: ++id, display_name: `p${id}`, pos, sec_pos, final_ovr: ovr, ovr_exact: ovr, stats: {}, height: 180, team_name: "A", country: "B" }) as unknown as PlayerRow;

test("rating priority starts the higher card even when it has to adapt", () => {
  const natural = card("CF", 80);
  const adapter = card("SS", 81);
  const pool = [natural, adapter];
  const balanced = solveFormation("5-4-1", pool, 0, "adapted", 0);
  const rating = solveFormation("5-4-1", pool, 0, "adapted", 0, { penalty: RATING_FIRST });
  assert.equal(balanced.slots.find((s) => s.role === "CF")!.player!.id, natural.id);
  assert.equal(rating.slots.find((s) => s.role === "CF")!.player!.id, adapter.id);
});

test("assessFormation assigns exactly, so a flexible player leaves the only role another can fill", () => {
  // The CB can also play RB and the other card only CB: taking the best card first for CB must not strand anyone.
  const flexible = card("CB", 90, "RB");
  const onlyCb = card("CB", 85);
  const second = card("CB", 84);
  const a = assessFormation("4-4-2", [flexible, onlyCb, second]);
  assert.equal(a.unplaced.length, 0);
});

test("assessFormation reports the average rating of those it seats", () => {
  const a = assessFormation("4-3-3", [card("GK", 80), card("CF", 90)]);
  assert.equal(a.avgOvr, 85);
});

test("wantsMaxRating reads rating goals, including a typo, but not speed goals", () => {
  for (const t of ["maximise the ratting and choose the best formation", "what is the highest OVR I can get", "max out my overall", "boost my rating"]) assert.ok(wantsMaxRating(t), t);
  for (const t of ["fastest team with the best rating", "who is the best CB", "show me 4-3-3"]) assert.ok(!wantsMaxRating(t), t);
});

test("aboutOwnPlayers is true for the user's players and false when they ask for new ones", () => {
  for (const t of ["maximise the rating and choose the best formation", "pick the best formation for my players", "arrange these players", "maximise my squad's rating"]) assert.ok(aboutOwnPlayers(t), t);
  for (const t of ["sign better players to raise my rating", "build me the highest rated team in any formation", "build the best XI from the database", "which formation suits pace?", "find my team a new striker"]) assert.ok(!aboutOwnPlayers(t), t);
});

test("keepEveryone never drops a player when the bench is full", () => {
  const spare = ["a", "b", "c", "d"];
  const { slots, bench } = keepEveryone<string>(["x", null, "y", null], spare, 3);
  assert.deepEqual([...slots, ...bench].filter(Boolean).sort(), ["a", "b", "c", "d", "x", "y"]);
  assert.equal(bench.length, 3);
});

test("everyday phrasings reach the user's own players, and other squads do not", () => {
  for (const t of ["best XI from my squad", "best formation for what I've got", "4-3-3 for my squad", "find the best formation for my squad", "highest rated XI from my squad", "which formation suits my lads"]) assert.ok(aboutOwnPlayers(t), t);
  for (const t of ["best formation for the Spain squad", "best formation for the Brazilian players", "max rating using all the players in the Premier League", "build me a team for max ovr"]) assert.ok(!aboutOwnPlayers(t), t);
  for (const t of ["highest rated XI", "top rating for my team", "maxx the rating"]) assert.ok(wantsMaxRating(t), t);
  for (const t of ["faster players with max ovr", "I don't care about rating"]) assert.ok(!wantsMaxRating(t), t);
});

test("odd values from the model still parse", () => {
  const out = serverToolInputs.optimizeXi.parse({ fromSquad: "yes", priority: "Max", speedWeight: null, formations: "4-3-3" });
  assert.deepEqual([out.fromSquad, out.priority, out.speedWeight, out.formations], [true, "rating", undefined, ["4-3-3"]]);
});

test("exactApply replaces a mistyped copy of the optimiser's lineup and leaves a different lineup alone", () => {
  const plan = { formation: "3-5-2", slots: Array.from({ length: 11 }, (_, i) => ({ slot: i, playerId: 100 + i })), bench: [200], replace: true };
  const messages = [{ role: "user", parts: [{ type: "text" }] }, { role: "assistant", parts: [{ type: "tool-optimize_xi", output: { apply: plan } }] }];
  const typo = { formation: "3-5-2", replace: true, slots: plan.slots.map((s) => (s.slot === 6 ? { slot: 6, playerId: 9999 } : s)) };
  assert.deepEqual(exactApply(typo, messages), plan);
  const own = { formation: "3-5-2", slots: [{ slot: 6, playerId: 9999 }] };
  assert.equal(exactApply(own, messages), own);
  const earlier = [...messages, { role: "user", parts: [{ type: "text" }] }];
  assert.equal(exactApply(typo, earlier), typo);
});
