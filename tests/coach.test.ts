import { test } from "node:test";
import assert from "node:assert/strict";
import { cleanGoal, coachFor, currentBuild, decodeTargets, encodeTargets, findRole, planUpgrade, rolesFor, statedStats, type Goal } from "@/lib/dls/coach";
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

test("the plan spends the budget, and a single path only touches that coach's stats", () => {
  const p = planUpgrade("CF", stats, goal({ role: "pace", path: "physical" }));
  assert.ok(p.steps.length && p.steps.every((s) => s.coach === "physical"));
  assert.ok(pointsSpent(p.base, p.build) > DEV_POINTS_TOTAL - 1);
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
