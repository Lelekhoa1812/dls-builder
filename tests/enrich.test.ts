import { test } from "node:test";
import assert from "node:assert/strict";
import { enrich, personKey } from "../scripts/enrich/apply";
import { slotFit } from "../src/lib/dls/formations";
import { buildWhere } from "../src/lib/server/players";
import { parseFilters } from "../src/lib/dls/filters";

const card = { id: 1, name: "Ødegaard", fname: "Martin", lname: "Ødegaard", pos: "AM", sec_pos: "CM", team_name: "Arsenal", birth_year: 1998, birth_month: 12, birth_day: 17 };

test("enrichment adds positions and former clubs without repeating the primary or touching keepers", () => {
  const key = personKey(card)!;
  assert.equal(key, "martin odegaard|1998-12-17");
  const got = enrich([card], { [key]: { p: ["AM", "CM", "RW"], t: ["R Madrid"] } })(card);
  assert.deepEqual(got, { sec_pos: "CM,RW", past_teams: ["Arsenal", "R Madrid"] });
  assert.equal(slotFit("RW", "AM", got.sec_pos), "secondary");
  assert.equal(enrich([card], { [key]: { p: ["CB"] } })({ ...card, pos: "GK", sec_pos: null }).sec_pos, null);
});

test("a special card with only a birth year is the same person", () => {
  const special = { ...card, id: 2, team_name: "Free Agent", birth_month: null, birth_day: null };
  const apply = enrich([card, special], { "martin odegaard|1998-12-17": { t: ["R Madrid"] } });
  assert.deepEqual(apply(special).past_teams, ["Arsenal", "R Madrid"]);
});

test("researched legend positions are added by name and birth year", () => {
  const got = enrich([card], {}, { "martin odegaard|1998": { p: ["RW", "AM"], sources: [] } })(card);
  assert.equal(got.sec_pos, "CM,RW");
});

test("former clubs are searched only when asked", () => {
  assert.ok(!buildWhere(parseFilters({ team: "R Madrid" })).where.includes("past_teams"));
  assert.ok(buildWhere(parseFilters({ team: "R Madrid", exPlayers: "1" })).where.includes("past_teams"));
});
