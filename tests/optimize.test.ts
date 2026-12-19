import assert from "node:assert/strict";
import { test } from "node:test";
import { assign, namesSpeedAndOvr, optimizeXi, solveFormation, speOf, type MaxFit } from "../src/lib/chat/optimize";
import type { PlayerRow } from "../src/lib/dls/types";

let nextId = 1;
const P = (name: string, pos: string, ovr: number, spe: number, sec: string | null = null): PlayerRow =>
  ({ id: nextId++, display_name: name, name, pos, sec_pos: sec, final_ovr: ovr, stats: { spe: spe * 10 }, on_market: true } as unknown as PlayerRow);

/** Brute force minimum-cost assignment for small matrices, to check the solver. */
function brute(cost: number[][]): number {
  const n = cost.length;
  const m = cost[0].length;
  let best = Infinity;
  const used = new Array(m).fill(false);
  const go = (i: number, acc: number) => {
    if (acc >= best) return;
    if (i === n) {
      best = acc;
      return;
    }
    for (let j = 0; j < m; j++) {
      if (used[j]) continue;
      used[j] = true;
      go(i + 1, acc + cost[i][j]);
      used[j] = false;
    }
  };
  go(0, 0);
  return best;
}

test("assign finds the minimum-cost assignment (matches brute force)", () => {
  let seed = 7;
  const rnd = () => ((seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff);
  for (let trial = 0; trial < 40; trial++) {
    const n = 2 + Math.floor(rnd() * 4);
    const m = n + Math.floor(rnd() * 3);
    const cost = Array.from({ length: n }, () => Array.from({ length: m }, () => Math.round(rnd() * 100)));
    const ans = assign(cost);
    const total = ans.reduce((s, j, i) => s + cost[i][j], 0);
    assert.equal(new Set(ans).size, n, "each row gets its own column");
    assert.equal(total, brute(cost), `trial ${trial}`);
  }
});

test("speedOf reads the stored SPE on the same scale as OVR", () => {
  assert.equal(speOf(P("Fast", "CF", 70, 95)), 95);
});

test("speed weight 1 picks the fastest players, weight 0 picks the highest OVR", () => {
  const pool = [
    P("Quick Winger", "LW", 78, 95),
    P("Good Winger", "LW", 88, 70),
    P("Quick Two", "RW", 76, 93),
    P("Good Two", "RW", 86, 72),
    P("Keeper", "GK", 80, 60),
  ];
  const fast = solveFormation("4-3-3", pool, 1, "natural", 0);
  const good = solveFormation("4-3-3", pool, 0, "natural", 0);
  const at = (s: ReturnType<typeof solveFormation>, role: string) => s.slots.filter((x) => x.role === role && x.player).map((x) => x.player!.display_name);
  assert.ok(at(fast, "LW").includes("Quick Winger"), "fast LW chosen when speed matters");
  assert.ok(at(good, "LW").includes("Good Winger"), "higher OVR LW chosen when OVR matters");
});

test("maxFit natural never seats a player out of their listed positions", () => {
  const pool = [P("Right Back Sec", "CB", 80, 90, "RB"), P("Real Right Back", "RB", 70, 60)];
  const strict = solveFormation("4-3-3", pool, 0.5, "natural", 0);
  const rb = strict.slots.find((s) => s.role === "RB");
  assert.equal(rb?.player?.display_name, "Real Right Back");
  assert.equal(rb?.fit, "natural");
});

test("secondary position fills a slot that has no natural player when maxFit allows it", () => {
  // A full XI for 4-3-3 except right-back: the only right-back is a centre-back with RB as his second position.
  const pool = [
    P("GK", "GK", 80, 60), P("LB", "LB", 78, 80), P("CB1", "CB", 80, 70), P("CB2", "CB", 79, 70),
    P("Sec RB", "CB", 85, 90, "RB"), P("CM1", "CM", 78, 70), P("CM2", "CM", 78, 70), P("CM3", "CM", 78, 70),
    P("LW", "LW", 80, 85), P("CF", "CF", 82, 85), P("RW", "RW", 80, 85),
  ];
  const natural = solveFormation("4-3-3", pool, 0.5, "natural", 0);
  assert.equal(natural.slots.find((s) => s.role === "RB")?.player, null, "natural mode leaves right-back empty");
  const secondary = solveFormation("4-3-3", pool, 0.5, "secondary", 0);
  const rb = secondary.slots.find((s) => s.role === "RB");
  assert.equal(rb?.player?.display_name, "Sec RB");
  assert.equal(rb?.fit, "secondary");
  assert.equal(secondary.unfilled, 0);
});

test("a person is never used twice across cards", () => {
  const pool = [P("Same Name", "CM", 90, 80), P("Same Name", "CM", 88, 85), P("Other CM", "CM", 70, 60)];
  const s = solveFormation("4-3-3", pool, 0.5, "adapted", 0);
  const names = s.slots.filter((x) => x.player).map((x) => x.player!.display_name.toLowerCase());
  assert.equal(new Set(names).size, names.length);
});

test("an unfillable slot is reported as unfilled, not given a player who does not fit", () => {
  const pool = [P("Striker", "CF", 85, 85)];
  const s = solveFormation("4-3-3", pool, 0.5, "adapted", 0);
  assert.equal(s.unfilled, 10);
  assert.equal(s.slots.find((x) => x.role === "GK")?.player, null);
});

test("optimizeXi ranks formations by the same objective, best first, and the bench excludes the XI", () => {
  const pool: PlayerRow[] = [];
  for (const pos of ["GK", "CB", "CB", "LB", "RB", "CM", "CM", "CM", "LW", "RW", "CF", "AM", "DM", "LM", "RM", "SS"]) pool.push(P(`${pos} ${pool.length}`, pos, 70 + (pool.length % 10), 60 + (pool.length % 7)));
  const formations: string[] = ["4-3-3", "4-2-3-1", "3-4-3"];
  const { best, ranking } = optimizeXi(pool, formations, 0.5, "adapted", 3);
  assert.equal(ranking.length, 3);
  assert.ok(ranking[0].score >= ranking[1].score && ranking[1].score >= ranking[2].score);
  assert.equal(best.formation, ranking[0].formation);
  const xi = new Set(best.slots.filter((s) => s.player).map((s) => s.player!.id));
  assert.ok(best.bench.every((p) => !xi.has(p.id)), "bench is not in the XI");
});

test("the fit limit is respected for every formation the optimiser tries", () => {
  const pool = [P("A", "CB", 80, 80), P("B", "LB", 79, 79), P("C", "RB", 78, 78), P("D", "CM", 77, 77), P("E", "CM", 76, 76)];
  for (const maxFit of ["natural", "secondary", "adapted"] as MaxFit[]) {
    const { ranking } = optimizeXi(pool, ["4-3-3", "3-4-3"], 0.5, maxFit, 0);
    for (const r of ranking) for (const s of r.slots) if (s.fit) assert.ok(maxFit === "adapted" || s.fit === "natural" || (maxFit === "secondary" && s.fit === "secondary"), `${maxFit} ${r.formation} ${s.role} ${s.fit}`);
  }
});

test("serialQueue runs picker updates in the order they were queued, even when lookups finish out of order", async () => {
  const { serialQueue } = await import("../src/lib/chat/client-tools");
  const q = serialQueue();
  const order: string[] = [];
  const slow = q(async () => { await new Promise((r) => setTimeout(r, 40)); order.push("first"); });
  const fast = q(async () => { await new Promise((r) => setTimeout(r, 5)); order.push("second"); });
  await Promise.all([slow, fast]);
  assert.deepEqual(order, ["first", "second"]);
  const failing = q(async () => { throw new Error("boom"); });
  await assert.rejects(failing);
  assert.equal(await q(async () => "after"), "after", "a failed task does not block the queue");
});

test("namesSpeedAndOvr is true only when a request asks for both speed and OVR", () => {
  assert.equal(namesSpeedAndOvr("Build the fastest XI... Try to max out the OVR"), true);
  assert.equal(namesSpeedAndOvr("Build the fastest XI"), false);
  assert.equal(namesSpeedAndOvr("Build the highest OVR XI"), false);
  assert.equal(namesSpeedAndOvr("quick wingers with good overall rating"), true);
});
