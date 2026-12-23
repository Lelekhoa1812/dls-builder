import { test } from "node:test";
import assert from "node:assert/strict";
import { compareCards, parseNameQuery, pickCard, type CompareCard } from "@/lib/agents/compare";
import type { PlayerRow } from "@/lib/dls/types";

const outfield = (over: Partial<CompareCard> & { id: number; name: string }): CompareCard => ({
  pos: "CM",
  ovr: 80,
  age: 25,
  height: 180,
  stats: { spe: 800, acc: 800, sta: 800, str: 800, con: 800, pas: 800, sho: 800, tac: 800 },
  ...over,
});
const keeper = (over: Partial<CompareCard> & { id: number; name: string }): CompareCard => ({
  pos: "GK",
  ovr: 80,
  age: 28,
  height: 190,
  stats: { spe: 500, acc: 500, gkr: 800, gkh: 800, str: 500, con: 500, pas: 600, tac: 500 },
  ...over,
});

const row = (facts: [string, string][], label: string) => facts.find((f) => f[0] === label)?.[1];

test("identical cards tie on every row and lead nothing", () => {
  const cmp = compareCards([outfield({ id: 1, name: "Ann" }), outfield({ id: 2, name: "Bo" })]);
  assert.equal(cmp.mixed, false);
  assert.equal(cmp.overallLeaderId, null);
  assert.equal(row(cmp.facts, "Overall"), "Ann and Bo level at 80");
  assert.equal(row(cmp.facts, "Speed"), "Ann and Bo level at 80");
  assert.equal(row(cmp.facts, "Age"), "Ann and Bo level at 25");
  assert.ok(cmp.areas.every((a) => a.leaderId === null));
});

test("a stat lead is the winner and the margin in points", () => {
  const a = outfield({ id: 1, name: "Ann", stats: { ...outfield({ id: 0, name: "" }).stats, spe: 850 } });
  const b = outfield({ id: 2, name: "Bo", stats: { ...outfield({ id: 0, name: "" }).stats, spe: 790 } });
  const cmp = compareCards([a, b]);
  assert.match(row(cmp.facts, "Speed")!, /^Ann /);
  assert.equal(cmp.areas.find((x) => x.id === "pace")?.leaderId, 1);
  assert.equal(cmp.overallLeaderId, null, "equal overall is a tie");
});

test("overall, age and height lead with the right direction", () => {
  const a = outfield({ id: 1, name: "Ann", ovr: 84.6, age: 22, height: 186 });
  const b = outfield({ id: 2, name: "Bo", ovr: 81.2, age: 27, height: 178 });
  const cmp = compareCards([a, b]);
  assert.match(row(cmp.facts, "Overall")!, /^Ann /);
  assert.equal(cmp.overallLeaderId, 1);
  assert.match(row(cmp.facts, "Age")!, /^Ann /);
  assert.match(row(cmp.facts, "Height")!, /^Ann /);
});

test("a keeper and an outfielder are not compared on stats or overall", () => {
  const gk = keeper({ id: 1, name: "Ken" });
  const cm = outfield({ id: 2, name: "Max", ovr: 90 });
  const cmp = compareCards([gk, cm]);
  assert.equal(cmp.mixed, true);
  assert.equal(cmp.overallLeaderId, null);
  assert.deepEqual(cmp.areas, []);
  assert.equal(row(cmp.facts, "Overall"), undefined);
  assert.equal(row(cmp.facts, "Speed"), undefined);
  assert.match(row(cmp.facts, "Age")!, /^Max /);
  assert.match(cmp.note ?? "", /only age and height/);
});

test("two keepers are compared on keeper stats", () => {
  const a = keeper({ id: 1, name: "Ken", stats: { gkr: 850, gkh: 700 } });
  const b = keeper({ id: 2, name: "Ray", stats: { gkr: 800, gkh: 760 } });
  const cmp = compareCards([a, b]);
  assert.equal(cmp.mixed, false);
  assert.match(row(cmp.facts, "GK reactions")!, /^Ken /);
  assert.match(row(cmp.facts, "GK handling")!, /^Ray /);
  assert.deepEqual(cmp.areas.map((x) => x.id), ["shot-stopping", "passing", "pace"]);
  // Shot-stopping is the average of reactions and handling: Ray 780 against Ken 775.
  assert.equal(cmp.areas.find((x) => x.id === "shot-stopping")?.leaderId, 2);
});

test("a missing stat or overall is reported as not known, never as zero", () => {
  const a = outfield({ id: 1, name: "Ann", ovr: null, stats: { ...outfield({ id: 0, name: "" }).stats, sho: null } });
  const b = outfield({ id: 2, name: "Bo", ovr: 79 });
  const cmp = compareCards([a, b]);
  assert.equal(row(cmp.facts, "Overall"), "Not known for Ann");
  assert.equal(row(cmp.facts, "Shooting"), "Not known for Ann");
  assert.equal(cmp.overallLeaderId, null);
  const attack = cmp.areas.find((x) => x.id === "attack");
  assert.equal(attack?.leaderId, null);
});

test("missing age and height are not known", () => {
  const cmp = compareCards([outfield({ id: 1, name: "Ann", age: null, height: null }), outfield({ id: 2, name: "Bo" })]);
  assert.equal(row(cmp.facts, "Age"), "Not known for Ann");
  assert.equal(row(cmp.facts, "Height"), "Not known for Ann");
});

test("fewer than two cards gives a note and no facts", () => {
  const cmp = compareCards([outfield({ id: 1, name: "Ann" })]);
  assert.deepEqual(cmp.facts, []);
  assert.ok(cmp.note);
});

test("parseNameQuery splits a trailing rating", () => {
  assert.deepEqual(parseNameQuery("Messi 83"), { name: "Messi", ovr: 83 });
  assert.deepEqual(parseNameQuery("  Nico   Williams "), { name: "Nico Williams", ovr: null });
  assert.deepEqual(parseNameQuery("Player 105"), { name: "Player 105", ovr: null });
  assert.deepEqual(parseNameQuery("Kit 9"), { name: "Kit 9", ovr: null });
});

const dbRow = (over: Partial<PlayerRow> & { id: number; display_name: string }) =>
  ({ pos: "CM", final_ovr: 80, country: "Argentina", birth_year: 1987, ...over }) as PlayerRow;

test("pickCard: a rating narrows the names by overall", () => {
  const rows = [dbRow({ id: 1, display_name: "Lionel Messi", final_ovr: 90 }), dbRow({ id: 2, display_name: "Lionel Messi", final_ovr: 83, birth_year: 1987 })];
  const picked = pickCard(rows, "Messi", 83);
  assert.ok(picked && "card" in picked);
  assert.equal(picked.card.id, 2);
});

test("pickCard: several cards of one person give the highest overall", () => {
  const rows = [dbRow({ id: 1, display_name: "Nico Williams", final_ovr: 80 }), dbRow({ id: 2, display_name: "Nico Williams", final_ovr: 83 })];
  const picked = pickCard(rows, "Nico Williams", null);
  assert.ok(picked && "card" in picked);
  assert.equal(picked.card.id, 2);
});

test("pickCard: different people with no exact name are ambiguous and give candidates", () => {
  const rows = [dbRow({ id: 1, display_name: "Lionel Messi", final_ovr: 90 }), dbRow({ id: 2, display_name: "Leo Messi", final_ovr: 70, country: "Spain", birth_year: 1999 })];
  const picked = pickCard(rows, "Messi", null);
  assert.ok(picked && "candidates" in picked);
  assert.deepEqual(picked.candidates.map((c) => c.id), [1, 2]);
});

test("pickCard: nothing matches the rating gives null", () => {
  assert.equal(pickCard([dbRow({ id: 1, display_name: "Lionel Messi", final_ovr: 90 })], "Messi", 50), null);
});

test("each card's winning stats are stated outright", () => {
  const card = (id: number, name: string, spe: number) => ({ id, name, pos: "CF", ovr: 80, age: 24, height: 180, stats: { spe, tac: 400 } });
  const { facts } = compareCards([card(1, "Ann", 900), card(2, "Bo", 800)]);
  assert.equal(facts.find(([k]) => k === "Ann leads")?.[1], "speed");
  assert.equal(facts.find(([k]) => k === "Bo leads")?.[1], "no stat");
});
