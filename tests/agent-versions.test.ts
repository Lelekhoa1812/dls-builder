import { test } from "node:test";
import assert from "node:assert/strict";
import { formatNote, latestKey, newCardNote, rankMoves, scopeSql, signedInt, versionOnPage, type Move } from "@/lib/agents/versions";

const move = (over: Partial<Move> & Pick<Move, "id" | "from" | "to">): Move => ({ name: `P${over.id}`, pos: "CM", oldPos: null, shifts: [], ...over });

test("risers are ranked by the size of the overall change, then by the stats that moved, then by id", () => {
  const moves = [
    move({ id: 1, from: 80, to: 82 }),
    move({ id: 2, from: 70, to: 75 }),
    move({ id: 3, from: 70, to: 75, shifts: [{ key: "spe", from: 600, to: 700 }] }),
    move({ id: 4, from: 60, to: 50 }), // a faller: never a riser
  ];
  assert.deepEqual(rankMoves(moves, "up", 10).map((m) => m.id), [3, 2, 1]);
  assert.deepEqual(rankMoves(moves, "up", 2).map((m) => m.id), [3, 2]);
});

test("fallers are ranked by the size of the drop and never include a riser", () => {
  const moves = [
    move({ id: 1, from: 85, to: 84 }),
    move({ id: 2, from: 90, to: 82 }),
    move({ id: 3, from: 75, to: 79 }),
    move({ id: 4, from: 77, to: 70 }),
  ];
  assert.deepEqual(rankMoves(moves, "down", 6).map((m) => m.id), [2, 4, 1]);
  assert.deepEqual(rankMoves(moves, "up", 6).map((m) => m.id), [3]);
});

test("a limit of zero or less returns nothing rather than throwing or slicing from the end", () => {
  const moves = [move({ id: 1, from: 70, to: 72 })];
  assert.deepEqual(rankMoves(moves, "up", 0), []);
  assert.deepEqual(rankMoves(moves, "up", -3), []);
});

test("notes show the overall change, a position change and the stats that moved", () => {
  assert.equal(formatNote(move({ id: 1, from: 82, to: 85 })), "82 → 85 (+3)");
  assert.equal(
    formatNote(move({ id: 1, from: 82, to: 85, shifts: [{ key: "spe", from: 700, to: 720 }] })),
    "82 → 85 (+3), Speed +2",
  );
  assert.equal(
    formatNote(move({ id: 1, from: 80, to: 77, oldPos: "CM", pos: "DM", shifts: [{ key: "tac", from: 650, to: 600 }] })),
    "80 → 77 (−3), now DM, was CM, Tackling −5",
  );
});

test("a note names at most the three stats that moved most, biggest first", () => {
  const note = formatNote(
    move({
      id: 1,
      from: 60,
      to: 80,
      shifts: [
        { key: "spe", from: 500, to: 520 },
        { key: "acc", from: 500, to: 560 },
        { key: "sta", from: 500, to: 510 },
        { key: "pas", from: 500, to: 530 },
        { key: "tac", from: 500, to: 490 },
      ],
    }),
  );
  assert.equal(note, "60 → 80 (+20), Acceleration +6, Passing +3, Speed +2");
});

test("an unchanged position is not named", () => {
  assert.equal(formatNote(move({ id: 1, from: 70, to: 71, oldPos: "CM", pos: "CM" })), "70 → 71 (+1)");
});

test("signed whole numbers use a true minus sign and zero has no sign", () => {
  assert.equal(signedInt(3), "+3");
  assert.equal(signedInt(-3), "−3");
  assert.equal(signedInt(0), "0");
});

test("new card notes name the rating and only a non-normal card type", () => {
  assert.equal(newCardNote({ cardType: "normal", ovr: 84 }), "New card, 84 OVR");
  assert.match(newCardNote({ cardType: "icon", ovr: 90 }), /^New card, 90 OVR, /);
});

test("the version key is read only from a version page path", () => {
  assert.equal(versionOnPage("/versions/v052026"), "v052026");
  assert.equal(versionOnPage("/versions/v052026/"), "v052026");
  assert.equal(versionOnPage("/versions"), null);
  assert.equal(versionOnPage("/versions/nonsense"), null);
  assert.equal(versionOnPage("/players/v052026"), null);
});

test("the latest version is the newest by year, then month", () => {
  assert.equal(latestKey(["v122025", "v012026", "v112026", "v022026"]), "v112026");
  assert.equal(latestKey([]), null);
});

test("filters are added as numbered placeholders in the same order as their values", () => {
  const params: unknown[] = ["v052026", "v042026"];
  const sql = scopeSql({ pos: "CM", club: "Arsenal" }, "b.pos", "p.team_name", params);
  assert.equal(sql, " and b.pos = $3 and p.team_name ilike $4");
  assert.deepEqual(params, ["v052026", "v042026", "CM", "%Arsenal%"]);
});

test("club filters escape LIKE wildcards in the user's text", () => {
  const params: unknown[] = [];
  scopeSql({ club: "100%_FC" }, "b.pos", "p.team_name", params);
  assert.deepEqual(params, ["%100\\%\\_FC%"]);
});

test("no filter adds no SQL and no parameters", () => {
  const params: unknown[] = ["v052026"];
  assert.equal(scopeSql({}, "b.pos", "p.team_name", params), "");
  assert.equal(params.length, 1);
});
