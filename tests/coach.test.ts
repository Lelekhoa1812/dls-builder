import { test } from "node:test";
import assert from "node:assert/strict";
import { cleanGoal, coachFor, adviceFor, comparePaths, mentionedStats, parseCardQuery, suggestRole, currentBuild, decodeTargets, encodeTargets, findRole, heardStats, planUpgrade, rolesFor, statedGoal, statedStats, type Goal } from "@/lib/dls/coach";
import { DEV_POINTS_TOTAL, POSITIONS, upgradeableStats } from "@/lib/dls/stats";
import { pointsSpent, toDisplay } from "@/lib/dls/upgrade";

const stats = { spe: 700, acc: 710, sta: 650, str: 600, con: 720, pas: 690, sho: 640, tac: 420, gkr: 660, gkh: 640 };
const goal = (g: Partial<Goal> = {}): Goal => ({ role: "balanced", path: "auto", targets: {}, ...g });

test("every role of every position plans within the budget and never lowers a stat", () => {
  for (const pos of POSITIONS) {
    const base = toDisplay(stats, upgradeableStats(pos));
    for (const r of rolesFor(pos)) {
      for (const path of ["auto", "physical", "technical"] as const) {
        const p = planUpgrade(pos, stats, goal({ role: r.id, path }));
        assert.ok(pointsSpent(base, p.build) <= DEV_POINTS_TOTAL + 1e-6, `${pos} ${r.id} ${path} overspends`);
        for (const k of upgradeableStats(pos)) assert.ok(p.build[k]! >= base[k]! && p.build[k]! <= 100);
        assert.ok(p.ovr <= p.ovrMax + 1e-9);
      }
    }
  }
});

test("a single path fills what the style wants and only touches that coach's stats", () => {
  const p = planUpgrade("CF", stats, goal({ role: "pace", path: "physical" }));
  assert.ok(p.steps.length && p.steps.every((s) => s.coach === "physical"));
  // Speed and acceleration are all this style wants from Fitness coaches: both fill, and the rest is called out.
  assert.deepEqual([p.build.spe, p.build.acc], [100, 100]);
  assert.ok(p.notes.some((n) => n.includes("spare")));
  assert.equal(p.coaches[0].coach, "physical");
  assert.equal(p.coaches[0].share, 1);
});

test("a target is met before the role's weights get any points, and is not overshot", () => {
  const p = planUpgrade("CB", stats, goal({ role: "stopper", targets: { spe: 80 } }));
  assert.equal(p.build.spe, 80);
  assert.equal(p.unmet.length, 0);
});

test("targets that do not fit are reported with what is reachable", () => {
  const p = planUpgrade("CF", stats, goal({ targets: { con: 100, spe: 100 } }));
  assert.ok(p.unmet.length >= 1);
  assert.ok(pointsSpent(p.base, p.build) <= DEV_POINTS_TOTAL + 1e-6);
  const outside = planUpgrade("CF", stats, goal({ path: "physical", targets: { sho: 90 } }));
  assert.equal(outside.unmet[0].stat, "sho");
  assert.equal(outside.build.sho, 64);
});

test("a half-upgraded card is planned from the stats it has now", () => {
  const fresh = planUpgrade("CF", stats, goal());
  const p = planUpgrade("CF", stats, goal(), { tac: 60 });
  assert.equal(p.now.tac, 60);
  assert.ok(Math.abs(p.spent - 18 * 0.9866) < 0.1);
  assert.ok(pointsSpent(p.base, p.build) <= DEV_POINTS_TOTAL + 1e-6);
  assert.ok(p.left < fresh.left);
  assert.ok(p.ovrNow > p.ovrBase);
});

test("entered stats are clamped to the card, and overspending is called out without spending more", () => {
  const base = toDisplay(stats, upgradeableStats("CF"));
  assert.equal(currentBuild(base, upgradeableStats("CF"), { spe: 10 }).spe, 70);
  const p = planUpgrade("CF", stats, goal(), { spe: 100, con: 100, str: 100 });
  assert.equal(p.left, 0);
  assert.equal(p.steps.length, 0);
  assert.ok(p.notes.length === 1);
});

test("goalkeepers use goalkeeping coaches whatever path is asked", () => {
  const p = planUpgrade("GK", stats, goal({ path: "technical", role: "shot-stopper" }));
  assert.ok(p.steps.every((s) => s.coach === "goalkeeping"));
  assert.ok(p.build.gkr! - p.base.gkr! > p.build.gkh! - p.base.gkh!);
  assert.equal(coachFor("gkr"), "goalkeeping");
});

test("a role is found by id or label, and nothing else", () => {
  assert.equal(findRole("LW", "Inside Forward")?.id, "inside-forward");
  assert.equal(findRole("LW", "SPEEDSTER")?.id, "speedster");
  assert.equal(findRole("LW", "fastest"), undefined);
});

test("goals from links and the model are cleaned", () => {
  const g = cleanGoal("CF", { role: "nope", path: "sideways" as Goal["path"], targets: { spe: 500, gkr: 90 }, targetOvr: -3 });
  assert.deepEqual(g, { role: "balanced", path: "auto", targets: { spe: 100 }, targetOvr: null });
  assert.deepEqual(decodeTargets(encodeTargets({ spe: 90, sho: 85 })), { spe: 90, sho: 85 });
  assert.deepEqual(decodeTargets("junk,<x>:1,spe:abc:2"), {});
});

test("only stats the user named, with a number they typed, are taken from the model", () => {
  const r = statedStats({ sho: 80, tac: 40, pas: 80, con: 90, spe: 71.5 }, "shooting is now 80, tackling 40 and pace 71.5", { con: 90 });
  assert.deepEqual(r.now, { sho: 80, tac: 40, con: 90, spe: 71.5 });
  assert.deepEqual(r.ignored, ["pas"]);
});

test("following the plan does not move its targets", () => {
  const first = planUpgrade("LW", stats, goal({ role: "speedster" }));
  const step = first.steps[0];
  const next = planUpgrade("LW", stats, goal({ role: "speedster" }), { [step.stat]: step.to });
  for (const k of upgradeableStats("LW")) assert.ok(Math.abs(next.build[k]! - first.build[k]!) <= 0.3, `${k} moved`);
});

test("a target overall is met as cheaply as possible and the rest is left over", () => {
  const full = planUpgrade("CF", stats, goal());
  const want = Math.floor(full.ovrBase + 3);
  const p = planUpgrade("CF", stats, goal({ targetOvr: want }));
  assert.ok(p.targetOvrReached && p.ovr < want + 0.3);
  assert.ok(pointsSpent(p.base, p.build) < 60);
  assert.ok(p.notes.some((n) => n.includes("left over")));
});

test("a single path does not spend points on stats the style has no use for", () => {
  const p = planUpgrade("CF", stats, goal({ role: "poacher", path: "technical" }));
  assert.equal(p.build.tac, p.base.tac);
});

test("a target the card already meets does not freeze the stat", () => {
  const p = planUpgrade("LW", stats, goal({ role: "speedster", targets: { spe: 65 } }));
  assert.ok(p.build.spe! > 70);
});

test("two stats in one sentence cannot swap numbers", () => {
  assert.deepEqual(statedStats({ spe: 80, sho: 75 }, "speed is 75 and shooting is 80", null).now, {});
  assert.deepEqual(statedStats({ spe: 75, sho: 80 }, "75 speed, 80 shooting", null).now, { spe: 75, sho: 80 });
  assert.deepEqual(statedStats({ gkr: 92, sta: 80 }, "reflexes are 92 now, stam 80", null).now, { gkr: 92, sta: 80 });
  assert.deepEqual(statedStats({ spe: 95 }, "I took speed from 90 to 95", null).now, { spe: 95 });
});

test("targets and a coach path the user never asked for are left out", () => {
  const made = statedGoal({ path: "technical", targets: { spe: 90, sho: 95 }, targetOvr: 90 }, "get me the best poacher", null);
  assert.deepEqual([made.path, made.targets, made.targetOvr], [undefined, {}, undefined]);
  const asked = statedGoal({ path: "physical", targets: { spe: 90, sho: 100 } }, "physical coaches, speed up to 90 and max his shooting", null);
  assert.deepEqual([asked.path, asked.targets], ["physical", { spe: 90, sho: 100 }]);
});

test("stats named without a number are raised, and unnamed ones are not", () => {
  const made = statedGoal({ focus: ["tac", "spe", "str"] }, "I want his tackling and speed up", null);
  assert.deepEqual(made.targets, { tac: 100, spe: 100 });
});

test("plain statements of current stats are read without the model", () => {
  assert.deepEqual(heardStats("make him fast, dribbling is 90 now and speed now 95"), { con: 90, spe: 95 });
  assert.deepEqual(heardStats("I want speed 90 and passing up to 85"), {});
});

test("a single path leaves points unspent rather than use stats the style has no weight for", () => {
  const p = planUpgrade("LW", stats, goal({ role: "speedster", path: "technical" }));
  for (const k of ["pas", "sho", "tac"] as const) assert.equal(p.build[k], p.base[k]);
});

test("Physical and Technical are compared, and the style's own coach is picked", () => {
  const v = comparePaths("LW", stats, goal({ role: "speedster" }))!;
  assert.deepEqual(v.sides.map((s) => [s.path, s.useful]), [["physical", 3], ["technical", 1]]);
  assert.equal(v.pick, "physical");
  assert.ok(v.sides[1].spare > 40 && v.sides[1].full > v.sides[1].plan.ovr);
  assert.ok(v.sides.every((s) => s.plan.ovr <= v.mixOvr + 0.05));
  assert.equal(comparePaths("CM", stats, goal({ role: "playmaker" }))!.pick, "technical");
  assert.equal(comparePaths("CF", stats, goal({ targets: { sho: 85 } }))!.pick, "technical");
  assert.equal(comparePaths("GK", stats, goal()), null);
});

test("a card name typed with extras is searched by name and narrowed by rating", () => {
  assert.deepEqual(parseCardQuery("Messi 83 version"), { name: "Messi", ovr: 83 });
  assert.deepEqual(parseCardQuery("the Rodri card"), { name: "Rodri", ovr: null });
});

test("stats talked about without a number are the ones to ask for", () => {
  const said = "3 technical staffs: a third went to dribbling, a third to passing, the rest to tackling";
  assert.deepEqual(mentionedStats("SS", said), ["con", "pas", "tac"]);
  assert.deepEqual(mentionedStats("SS", "passing is now 80 and tackling went up"), ["tac"]);
});

test("the coach's read comes from the card's own figures", () => {
  assert.equal(suggestRole("LW", { ...stats, spe: 950, acc: 940 }).id, "speedster");
  const a = adviceFor("CF", stats, goal());
  assert.equal(a.strengths[0], "Ball control 72");
  assert.ok(a.gaps.length && a.targets.length && a.plannedOvr > a.ovrNow);
});
