import { findInput } from "../src/lib/agents/scout";
import { test } from "node:test";
import assert from "node:assert/strict";
import { findParams, queryOf, refinements, squadSummary, type FindInput } from "@/lib/agents/scout";
import { parseFilters } from "@/lib/dls/filters";

const search = (i: FindInput) => parseFilters(findParams(i));

test("positions, limits and card rules map to the players page parameters", () => {
  const q = queryOf(findParams({ positions: ["CB", "LB"], ageMax: 22, ovrMin: 80, standardOnly: true, onePerPlayer: true, sort: "spe", foot: "left" }));
  assert.equal(q, "pos=CB,LB&ovrMin=80&ageMax=22&foot=Left&sort=spe&card=normal&onePerPlayer=1");
  const f = search({ positions: ["CB", "LB"], ageMax: 22, ovrMin: 80, standardOnly: true, onePerPlayer: true, sort: "spe", foot: "left" });
  assert.deepEqual(f.pos, ["CB", "LB"]);
  assert.equal(f.ageMax, 22);
  assert.equal(f.ovrMin, 80);
  assert.deepEqual(f.card, ["normal"]);
  assert.equal(f.onePerPlayer, true);
  assert.equal(f.sort, "spe");
  assert.equal(f.foot, "Left");
});

test("stat minimums use the min_ keys and unknown stats are dropped", () => {
  assert.equal(queryOf(findParams({ stats: { spe: 80, bogus: 50 } })), "min_spe=80");
  const f = search({ stats: { spe: 80, sho: 70 } });
  assert.equal(f.min_spe, 80);
  assert.equal(f.min_sho, 70);
  assert.equal((f as Record<string, unknown>).min_bogus, undefined);
});

test("bad values from the model are dropped by parseFilters, not passed on", () => {
  const f = search({ ovrMin: 150, ageMax: -3, foot: "sideways", positions: ["CB", "XX"], sort: "hair", stats: { spe: 140 } });
  assert.equal(f.ovrMin, undefined);
  assert.equal(f.ageMax, undefined);
  assert.equal(f.foot, undefined);
  assert.deepEqual(f.pos, ["CB"]);
  assert.equal(f.sort, undefined);
  assert.equal(f.min_spe, undefined);
});

test("no filters gives a bare players link", () => {
  assert.equal(queryOf(findParams({})), "");
});

test("squad grouping puts each position in its group and names the strongest and weakest", () => {
  const s = squadSummary([
    { pos: "GK", final_ovr: 80 },
    { pos: "CB", final_ovr: 84 },
    { pos: "LB", final_ovr: 70 },
    { pos: "RB", final_ovr: 72 },
    { pos: "CM", final_ovr: 76 },
    { pos: "CF", final_ovr: 88 },
    { pos: "LW", final_ovr: 90 },
  ]);
  const byKey = Object.fromEntries(s.groups.map((g) => [g.key, g]));
  assert.equal(byKey.DEF.count, 3);
  assert.equal(byKey.DEF.best, 84);
  assert.equal(byKey.MID.count, 1);
  assert.equal(byKey.ATT.count, 2);
  assert.equal(byKey.ATT.top2, 89);
  assert.equal(s.strongest.key, "ATT");
  assert.equal(s.weakest.key, "MID");
});

test("a position group with no players is the weakest", () => {
  const s = squadSummary([{ pos: "GK", final_ovr: 80 }, { pos: "CB", final_ovr: 75 }, { pos: "CM", final_ovr: 70 }]);
  assert.equal(s.weakest.key, "ATT");
  assert.equal(s.weakest.count, 0);
  assert.equal(s.weakest.best, null);
});

test("refinements offer only the limits not yet set, at most four", () => {
  const open = refinements(search({}));
  assert.ok(open.includes("Only under 23"));
  assert.ok(open.length <= 4);
  const tight = refinements(search({ ageMax: 22, foot: "right", standardOnly: true, ovrMin: 80, onePerPlayer: true }));
  assert.deepEqual(tight, []);
});

test("a mangled position list is still understood", () => {
  assert.deepEqual(findInput.parse({ positions: '["RW", "LW"]arg_value>["RW", "LW"]', ovrMax: "79" }), { positions: ["RW", "LW"], ovrMax: 79 });
});
