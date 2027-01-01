import { test } from "node:test";
import assert from "node:assert/strict";
import { enrich, personKey } from "../scripts/enrich/apply";
import { slotFit } from "../src/lib/dls/formations";
import { buildWhere } from "../src/lib/server/players";
import { parseFilters } from "../src/lib/dls/filters";
import { findParams } from "../src/lib/agents/scout";
import { stripStatus } from "../src/lib/chat/mission";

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

test("Scout passes the ex-players choice on, only with a club", () => {
  assert.equal(findParams({ team: "R Madrid", exPlayers: true }).get("exPlayers"), "1");
  assert.equal(findParams({ exPlayers: true }).get("exPlayers"), null);
});

test("former clubs are searched only when asked", () => {
  assert.ok(!buildWhere(parseFilters({ team: "R Madrid" })).where.includes("past_teams"));
  assert.ok(buildWhere(parseFilters({ team: "R Madrid", exPlayers: "1" })).where.includes("past_teams"));
});

test("a typed mission status line is hidden from the reply", () => {
  assert.equal(stripStatus("Done.\n\n*Status: needs_user*"), "Done.");
  assert.equal(stripStatus("**Status:** satisfied\nKept"), "\nKept");
  assert.equal(stripStatus("Injury status: active since May."), "Injury status: active since May.");
});

test("a legend listed by one name applies to that person's cards, and national teams are not former clubs", () => {
  const pedri = { id: 9, name: "Pedri", fname: "Pedro", lname: "Gonzalez Lopez", pos: "CM", birth_year: 2002, team_name: "Czech R" };
  const namesake = { ...pedri, id: 10, fname: "Other", lname: "Person", card_type: "normal" };
  const legends = { "pedri|2002": { p: ["LM"], sources: [] } };
  const run = enrich([{ ...pedri, card_type: "champion" }, namesake], {}, legends);
  assert.deepEqual(run({ ...pedri, card_type: "champion" }), { sec_pos: "LM", past_teams: [] });
  assert.equal(run(namesake).sec_pos, null);
});
