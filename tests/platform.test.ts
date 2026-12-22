import { decodeReward, entryFee, entryRules, medals, passTiers } from "../src/lib/dls/rewards";
import { baselineOf, diffStats, signedShift } from "../src/lib/dls/version-diff";
import assert from "node:assert/strict";
import { age, fmtOvr } from "../src/lib/utils";
import { cardPotential, decodeBuild, pointsSpent } from "../src/lib/dls/upgrade";
import { test } from "node:test";
import { refFromText } from "../src/components/compare/squad-chooser";
import { addToSquad, reseat } from "../src/lib/dls/reseat";
import { FORMATIONS, FORMATION_NAMES, slotFit } from "../src/lib/dls/formations";
import { BENCH_SIZE, decodeSquadIds, emptySquad, encodeSquad, type SquadState } from "../src/lib/dls/squad";
import { compareSquads, pairSlots } from "../src/lib/dls/squad-compare";
import type { PlayerRow } from "../src/lib/dls/types";
import { cleanText, toId, toIds } from "../src/lib/ids";
import { displayNameSchema, signupSchema } from "../src/lib/server/auth";
import { nameProblem } from "../src/lib/server/moderation";
import { limitLocal } from "../src/lib/server/ratelimit";

let next = 1;
const P = (pos: string, ovr = 80, sec: string | null = null): PlayerRow =>
  ({ id: next++, display_name: `${pos}${next}`, name: pos, pos, sec_pos: sec, final_ovr: ovr, ovr_exact: ovr, height: 180, stats: { spe: 800, acc: 800, sta: 800, str: 800, con: 800, pas: 800, sho: 800, tac: 800 } }) as unknown as PlayerRow;
const natural = (formation: string, ovr = 80): SquadState => ({ name: "Test", formation, slots: FORMATIONS[formation].map((r) => P(r.role, ovr)), bench: [] });

test("ids from a URL: only positive safe integers get through", () => {
  for (const bad of ["1e20", "99999999999999999999", "9007199254740993", "-1", "0", "1.5", "abc", "", null, undefined, ["1"], NaN]) assert.equal(toId(bad), null, String(bad));
  assert.equal(toId("42"), 42);
  assert.deepEqual(toIds("1,2,x,2,1e9,3", 10), [1, 2, 3]);
  assert.deepEqual(toIds("1,2,3", 2), [1, 2]);
  assert.deepEqual(toIds(null, 2), []);
  assert.equal(cleanText("ab\u0000cd\n"), "abcd\n");
});

test("changing formation keeps every starter and the bench, and never makes the fit worse than leaving players in place", () => {
  const bad = (s: SquadState) => s.slots.filter((p, i) => p && slotFit(FORMATIONS[s.formation][i].role, p.pos, p.sec_pos) === "out").length;
  for (const from of ["4-3-3", FORMATION_NAMES[FORMATION_NAMES.length - 1]])
    for (const to of FORMATION_NAMES) {
      const a = { ...natural(from), bench: [P("GK")] };
      const b = reseat(a, to);
      assert.equal(b.slots.length, 11);
      assert.deepEqual(b.slots.map((p) => p!.id).sort((x, y) => x - y), a.slots.map((p) => p!.id).sort((x, y) => x - y));
      assert.deepEqual(b.bench, a.bench);
      assert.ok(bad(b) <= bad({ ...a, formation: to }), `${from} → ${to}`);
      assert.equal(b.slots[FORMATIONS[to].findIndex((r) => r.role === "GK")]!.pos, "GK");
    }
});

test("changing formation with gaps or no players is safe", () => {
  const s = natural("4-3-3");
  s.slots[3] = null;
  assert.equal(reseat(s, "4-4-2").slots.filter(Boolean).length, 10);
  assert.equal(reseat(emptySquad("4-3-3"), "4-4-2").slots.filter(Boolean).length, 0);
  assert.equal(reseat(s, "nope"), s);
});

test("adding a player: best free role, then the bench, then a clear refusal", () => {
  const s = emptySquad("4-3-3");
  const gk = P("GK");
  const r = addToSquad(s, gk);
  assert.ok("squad" in r && r.squad.slots[FORMATIONS["4-3-3"].findIndex((x) => x.role === "GK")]?.id === gk.id);
  assert.ok("error" in addToSquad((r as { squad: SquadState }).squad, gk));
  const full = natural("4-3-3");
  const benched = addToSquad(full, P("CF"));
  assert.ok("squad" in benched && benched.squad.bench.length === 1);
  assert.ok("error" in addToSquad({ ...full, bench: Array.from({ length: BENCH_SIZE }, () => P("CM")) }, P("CF")));
  const second = addToSquad((r as { squad: SquadState }).squad, P("GK"));
  assert.ok("squad" in second && second.squad.bench.length === 1, "a second keeper goes to the bench, not up front");
});

test("comparing squads: every slot is paired once, lines meet lines, and gaps are measured", () => {
  const a = natural("4-3-3", 85);
  const b = { ...natural("4-3-3", 80) };
  b.slots[0] = a.slots[0];
  const c = compareSquads(a, b);
  assert.equal(c.pairs.length, 11);
  assert.ok(c.pairs.every((p) => p.a.role === p.b.role));
  assert.deepEqual(c.shared.map((p) => p.id), [a.slots[0]!.id]);
  assert.ok(c.ratings.a.overall! > c.ratings.b.overall!);
  for (const f of FORMATION_NAMES) {
    const pairs = pairSlots(a, natural(f));
    assert.equal(new Set(pairs.map((p) => p.b.player!.id)).size, 11, f);
    assert.ok(pairs.find((p) => p.a.role === "GK")!.b.role === "GK", f);
  }
  assert.equal(compareSquads(emptySquad("4-3-3"), b).stats.a.spe, null);
});

test("a squad link of any kind is understood", () => {
  const code = encodeSquad(natural("4-3-3"));
  assert.ok(decodeSquadIds(refFromText(`https://x.test/squad-builder?s=${encodeURIComponent(code)}`)!));
  assert.equal(refFromText("https://x.test/squad-builder/abcd2345"), "abcd2345");
  assert.equal(refFromText(" abcd2345 "), "abcd2345");
  assert.equal(refFromText("https://x.test/players/12"), null);
  for (const evil of ["__proto__", "constructor", "~~~"]) assert.equal(decodeSquadIds(evil), null);
});

test("names: an email cannot become a public name, and links are refused", () => {
  const ok = (username: string) => signupSchema.safeParse({ username, password: "longenough" }).success;
  assert.ok(ok("keeper_9"));
  assert.ok(!ok("someone@example.com"));
  assert.ok(!displayNameSchema.safeParse("a@b.com").success);
  assert.ok(displayNameSchema.safeParse("Nguyễn Ánh").success);
  assert.ok(nameProblem("visit www.example.com"));
  assert.ok(nameProblem("aaaaaaaa"));
  assert.equal(nameProblem("Red Devils 99"), null);
});

test("the in-memory limit allows the maximum, blocks the next and resets", () => {
  for (let i = 0; i < 3; i++) assert.ok(limitLocal("t", "x", 3, 1000, 0).success);
  assert.ok(!limitLocal("t", "x", 3, 1000, 999).success);
  assert.ok(limitLocal("t", "y", 3, 1000, 999).success);
  assert.ok(limitLocal("t", "x", 3, 1000, 1000).success);
});

test("overall is cut to one decimal, like the game, never rounded up past the card", () => {
  assert.equal(fmtOvr("87.960"), "87.9");
  assert.equal(fmtOvr(88), "88.0");
  assert.equal(fmtOvr(87.3), "87.3");
  assert.equal(fmtOvr(null), "–");
});

test("age counts the birthday when the card has one", () => {
  const now = new Date("2026-12-22T00:00:00Z");
  assert.equal(age({ birth_year: 2000, birth_month: 12, birth_day: 22 }, now), 26);
  assert.equal(age({ birth_year: 2000, birth_month: 12, birth_day: 23 }, now), 25);
  assert.equal(age({ birth_year: 2000 }, now), 26);
  assert.equal(age({ birth_year: null }, now), null);
});

test("a shared build is refitted to the card's current stats and points", () => {
  const keys = ["spe", "acc"] as const;
  const base = { spe: 80, acc: 70 };
  assert.deepEqual(decodeBuild("700.750", [...keys], base), { spe: 80, acc: 75 });
  const greedy = decodeBuild("5000.5000", [...keys], base)!;
  assert.ok(greedy.spe! <= 100 && pointsSpent(base, greedy) <= 100);
  assert.equal(decodeBuild("1.2.3", [...keys], base), null);
});

test("versions are compared with the last complete snapshot, never with a partial list", () => {
  const keys = ["v122026", "v052026", "v022026", "v122025", "v062025", "v022025", "v122024", "v112023", "v022023", "v112018", "v112017", "v122016"];
  assert.equal(baselineOf("v122026", keys), "v052026");
  assert.equal(baselineOf("v022026", keys), "v062025");
  assert.equal(baselineOf("v062025", keys), "v022023");
  for (const k of ["v122025", "v022023", "v122016"]) assert.equal(baselineOf(k, keys), null, k);
  assert.equal(baselineOf("v012027", ["v012027", ...keys]), "v122026");
});

test("stat changes skip rounding noise, read a keeper's old handling name and use card order", () => {
  assert.deepEqual(diffStats("GK", { spe: 600, gkr: 700, gkp: 693 }, { spe: 604, gkr: 690, gkh: 706, gkp: 706 }), [{ key: "gkr", from: 700, to: 690 }, { key: "gkh", from: 693, to: 706 }]);
  assert.deepEqual(diffStats("CF", { spe: 600, gkr: 100 }, { spe: 605, gkr: 300, tac: 400 }), [{ key: "spe", from: 600, to: 605 }]);
  assert.deepEqual([signedShift(182), signedShift(-30), signedShift(0)], ["+18.2", "−3", "0"]);
});

test("rewards decode staff by rarity, keep currency last and ignore the game's internal switches", () => {
  const labels = (r: object) => decodeReward(r as never).map((x) => x.label);
  assert.deepEqual(labels({ Coins: 860, Agents: [0, 0, 1] }), ["Legendary agent", "860 coins"]);
  assert.deepEqual(labels({ TechnicalCoaches: [2, 0, 0] }), ["2 common technical coaches"]);
  assert.deepEqual(labels({ Gems: 25, DreamStarAgents: 1, DreamPoints: 450 }), ["Dream Star agent", "25 gems", "450 DP"]);
  assert.deepEqual(decodeReward({ ym3nuttr: "TXT_PLAYERSOFTHEWEEK_185", SpecialPlayer: 27191 }), [{ label: "Special player", playerId: 27191 }]);
  assert.deepEqual(labels({ ManagerAccessory: 176 }), ["Manager accessory"]);
  const tier = passTiers({ Standard: [{ Reward: { Coins: 25 } }], Premium: [{ Reward: { Coins: 500 }, "3k2xdrwd": false, SecondaryReward: { Gems: 20 } }] })[0];
  assert.deepEqual([tier.standard.length, tier.premium.length], [1, 2]);
});

test("medals run best first and say what the format asks for", () => {
  const rewards = [{ Reward: { Coins: 1 } }, { Reward: { Coins: 2 } }, { Reward: { Coins: 3 } }];
  const n = { Gold: 9, Silver: 7, Bronze: 1 };
  const need = (type: number) => medals({ type, rewards, wins: n, points: n, streak: n }).map((m) => `${m.medal} ${m.need}`);
  assert.deepEqual(need(0), ["Gold Win the final", "Silver Reach the final", "Bronze Reach the semi-final"]);
  assert.deepEqual(need(2), ["Gold 9 wins", "Silver 7 wins", "Bronze 1 win"]);
  assert.deepEqual(need(9), ["Gold null", "Silver null", "Bronze null"]);
});

test("entry rules never drop a rule silently, and a varying fee is a range", () => {
  assert.deepEqual(entryRules({ Rules: { MinTeamRating: 58, PlayerRatings: { Count: 1, Rating: 72 }, RequiredFormation: -1, MinGoldMedals: 0 } }), ["Team rating 58+", "1 player rated 72+"]);
  assert.deepEqual(entryRules({ Rules: { MinGoldMedals: 2, MinNationalPlayers: 3 } }), ["Another rule shown in the game"]);
  assert.equal(entryFee({ TeamFees: [170, 90, 190] }), "90–190 coins");
  assert.equal(entryFee({ TeamFees: [80] }), "80 coins");
});

test("potential adds a full development to a standard card and leaves a special card alone", () => {
  const stats = { spe: 750, acc: 750, sta: 750, str: 750, con: 750, pas: 750, sho: 750, tac: 750 };
  const card = (over: object) => ({ pos: "CM", card_type: "normal", stats, ovr_exact: "79.165", final_ovr: 79, ...over }) as never;
  const p = cardPotential(card({}));
  assert.ok(p > 89 && p < 89.3, `about ten points up, got ${p}`);
  assert.equal(cardPotential(card({ card_type: "classic" })), 79.165);
  // A keeper near the cap runs out of stat to buy before running out of points.
  const gk = cardPotential(card({ pos: "GK", stats: { ...stats, gkr: 980, gkh: 980 } }));
  assert.ok(gk < cardPotential(card({ pos: "GK", stats: { ...stats, gkr: 1000, gkh: 1000 } })) + 1e-9);
});
