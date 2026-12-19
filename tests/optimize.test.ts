import assert from "node:assert/strict";
import { test } from "node:test";
import { FORMATIONS } from "../src/lib/dls/formations";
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

// ---- v2: caps, emphasis, locks, decimal OVR ---------------------------------------------------------------------

import { assignCapped, ovrOf } from "../src/lib/chat/optimize";
const T = (name: string, pos: string, ovr: number, team: string | null, country = "X", extra: Partial<PlayerRow> = {}): PlayerRow =>
  ({ ...P(name, pos, ovr, 60), team_name: team, country, ovr_exact: ovr, height: 180, ...extra } as PlayerRow);

test("assignCapped matches brute force when a group may take at most one row", () => {
  let seed = 11;
  const rnd = () => ((seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff);
  for (let trial = 0; trial < 60; trial++) {
    const n = 2 + Math.floor(rnd() * 3);
    const m = n + 1 + Math.floor(rnd() * 3);
    const cost = Array.from({ length: n }, () => Array.from({ length: m }, () => -Math.round(rnd() * 100)));
    const group = Array.from({ length: m }, () => (rnd() < 0.25 ? null : `g${Math.floor(rnd() * 3)}`));
    const ans = assignCapped(cost, group, 1);
    const total = ans.reduce((s, j, i) => s + (j >= 0 ? cost[i][j] : 200), 0);
    // brute force over injective assignments that respect the cap, leaving a row empty costs 200 (the solver's price)
    let best = Infinity;
    const used = new Array(m).fill(false);
    const go = (i: number, acc: number, seen: Set<string>) => {
      if (i === n) return void (best = Math.min(best, acc));
      go(i + 1, acc + 200, seen);
      for (let j = 0; j < m; j++) {
        if (used[j]) continue;
        const g = group[j];
        if (g != null && seen.has(g)) continue;
        used[j] = true;
        go(i + 1, acc + cost[i][j], g == null ? seen : new Set([...seen, g]));
        used[j] = false;
      }
    };
    go(0, 0, new Set());
    assert.equal(Math.round(total), Math.round(best), `trial ${trial}`);
    const clubs = ans.filter((j) => j >= 0 && group[j] != null).map((j) => group[j]);
    assert.equal(new Set(clubs).size, clubs.length, "no club twice");
  }
});

test("maxPerTeam keeps every club to the cap, and cards with no club are not capped together", () => {
  const pool = [
    T("GK", "GK", 80, "A"), T("LB", "LB", 79, "A"), T("CB1", "CB", 90, "A"), T("CB2", "CB", 89, "A"), T("RB", "RB", 78, "B"),
    T("CM1", "CM", 85, "A"), T("CM2", "CM", 84, "B"), T("CM3", "CM", 83, "Free Agent"), T("LW", "LW", 88, "Free Agent"), T("CF", "CF", 88, "A"), T("RW", "RW", 80, "C"),
    T("CB3", "CB", 70, "D"), T("LB2", "LB", 60, "E"),
  ];
  const free = solveFormation("4-3-3", pool, 0, "natural", 0);
  const capped = solveFormation("4-3-3", pool, 0, "natural", 0, { maxPerTeam: 1 });
  const clubs = capped.slots.filter((s) => s.player && s.player.team_name !== "Free Agent").map((s) => s.player!.team_name);
  assert.equal(new Set(clubs).size, clubs.length, "one per club");
  assert.ok(capped.score <= free.score, "a limit never raises the score");
  assert.ok(free.slots.filter((s) => s.player?.team_name === "A").length > 1, "unconstrained uses club A repeatedly");
});

test("maxPerCountry keeps every nationality to the cap", () => {
  const pool = ["GK", "CB", "CB", "LB", "RB", "CM", "CM", "CM", "LW", "RW", "CF", "CF", "CB", "CM"].map((pos, i) => T(`${pos}${i}`, pos, 90 - i, "T" + i, i % 3 === 0 ? "Brazil" : `C${i}`));
  const s = solveFormation("4-3-3", pool, 0, "natural", 0, { maxPerCountry: 2 });
  const counts = new Map<string, number>();
  for (const x of s.slots) if (x.player) counts.set(x.player.country!, (counts.get(x.player.country!) ?? 0) + 1);
  assert.ok([...counts.values()].every((c) => c <= 2), JSON.stringify([...counts]));
});

test("emphasis on height for defenders picks the taller defender without touching the attack", () => {
  const pool = [
    T("Short CB", "CB", 85, "A", "X", { height: 172 }), T("Tall CB", "CB", 80, "B", "X", { height: 196 }),
    T("Short CB2", "CB", 84, "C", "X", { height: 171 }), T("Tall CB2", "CB", 79, "D", "X", { height: 195 }),
    T("GK", "GK", 80, "E"), T("LB", "LB", 80, "F"), T("RB", "RB", 80, "G"), T("CM", "CM", 80, "H"), T("CM2", "CM", 80, "I"), T("CM3", "CM", 80, "J"),
    T("Short CF", "CF", 88, "K", "X", { height: 168 }), T("Tall CF", "CF", 80, "L", "X", { height: 198 }), T("LW", "LW", 80, "M"), T("RW", "RW", 80, "N"),
  ];
  const s = solveFormation("4-3-3", pool, { emphasis: [{ stat: "height", weight: 0.6, groups: ["DEF"] }] }, "natural", 0);
  const names = s.slots.filter((x) => x.player).map((x) => x.player!.display_name);
  assert.ok(names.includes("Tall CB") && names.includes("Tall CB2"), "tall defenders chosen");
  assert.ok(names.includes("Short CF") && !names.includes("Tall CF"), "attack still by OVR");
});

test("a locked player is seated when a legal slot exists, and a formation that cannot seat him ranks lower", () => {
  const pool = [T("Star CF", "CF", 60, "A"), ...["GK", "CB", "CB", "LB", "RB", "CM", "CM", "CM", "LW", "RW", "CF", "CF"].map((pos, i) => T(`${pos}${i}`, pos, 85, `T${i}`))];
  const star = pool[0];
  const s = solveFormation("4-3-3", pool, 0, "natural", 0, { lock: new Set([star.id]) });
  assert.ok(s.slots.some((x) => x.player?.id === star.id), "star starts although weaker");
  const { ranking } = optimizeXi(pool, ["4-3-3", "4-1-4-1"], 0, "adapted", 0, { lock: new Set([star.id]) });
  assert.ok(ranking.every((r) => r.lockedUnplaced.length === 0));
  const gone = solveFormation("4-3-3", pool, 0, "natural", 0, { exclude: new Set([pool[1].id]) });
  assert.ok(gone.slots.every((x) => x.player?.id !== pool[1].id), "excluded player never used");
});

test("average OVR uses the decimal OVR the builder shows, not the rounded card OVR", () => {
  const p = T("Decimal", "CF", 88, "A", "X", { ovr_exact: 88.9 });
  assert.equal(ovrOf(p), 88.9);
  const pool = [p];
  const s = solveFormation("4-4-2", pool, 0, "natural", 0);
  assert.equal(s.avgOvr, 88.9);
});

test("pins seat a card in an exact slot at any fit and nobody else takes it", () => {
  const pool = [P("GK One", "GK", 80, 60), P("Star Mid", "AM", 90, 70), P("CB A", "CB", 80, 60), P("CB B", "CB", 79, 60), P("CB C", "CB", 78, 60), P("CB D", "CB", 70, 60)];
  const cb = FORMATIONS["4-3-3"].findIndex((r) => r.role === "CB");
  const star = pool[1];
  const out = solveFormation("4-3-3", pool, 0, "natural", 0, { pins: new Map([[cb, star.id]]) });
  assert.equal(out.slots[cb].player?.id, star.id, "pinned card takes the slot");
  assert.equal(out.slots[cb].fit, "out", "and is reported out of position");
  assert.equal(out.slots.filter((s) => s.player?.id === star.id).length, 1, "only once");
});

test("eligible forbids a card in a slot, and a slot objective changes who wins there", () => {
  const pool = [P("GK One", "GK", 80, 60), P("Tall Slow", "CB", 80, 60), P("Fast Low", "CB", 70, 95), P("Fast Two", "CB", 69, 94)];
  const noTall = solveFormation("4-3-3", pool, 0, "natural", 0, { eligible: (_s, _r, p) => p.display_name !== "Tall Slow" });
  assert.ok(noTall.slots.every((s) => s.player?.display_name !== "Tall Slow"));
  const cbSlots = FORMATIONS["4-3-3"].map((r, i) => (r.role === "CB" ? i : -1)).filter((i) => i >= 0);
  const fastCb = solveFormation("4-3-3", pool, 0, "natural", 0, { slotObjective: (slot) => (cbSlots.includes(slot) ? { emphasis: [{ stat: "spe", weight: 1 }] } : undefined) });
  const names = cbSlots.map((i) => fastCb.slots[i].player?.display_name);
  assert.ok(names.includes("Fast Low") && names.includes("Fast Two"), names.join());
});
