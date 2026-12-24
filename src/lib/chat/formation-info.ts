import { FORMATIONS, FORMATION_TABS, positionGroup, type Fit } from "@/lib/dls/formations";
import type { PlayerRow } from "@/lib/dls/types";
import { RATING_FIRST, solveFormation } from "./optimize";

const FAMILY_NOTES: Record<string, { style: string; strengths: string; weaknesses: string; wants: string }> = {
  "4": {
    style: "Flat back four: the default, balanced shape. Full-backs give width, two centre backs give cover.",
    strengths: "Stable defence, easy to find a natural player for every role, plenty of wide options.",
    weaknesses: "Needs two quick full-backs; can be outnumbered in midfield against a back-three side.",
    wants: "Two good CBs, LB/RB with pace and stamina.",
  },
  "3": {
    style: "Back three with wing-backs or wide midfielders. Attacking, narrow at the back and wide in midfield.",
    strengths: "Extra body in midfield or attack, strong at pressing; three CBs cover the width if the wide men track back.",
    weaknesses: "Exposed down the flanks on the counter; wide midfielders (LM/RM) need big stamina.",
    wants: "Three composed CBs and two high-stamina wide players.",
  },
  "5": {
    style: "Back five with wing-backs. Defensive, hard to break down, built for counter-attacks.",
    strengths: "Very compact defence, wing-backs can still attack; good for protecting a lead.",
    weaknesses: "Fewer creative players ahead of the ball, so the front players must be clinical.",
    wants: "Rugged CBs, LWB/RWB with stamina and pace, a strong target forward.",
  },
};

const SHAPE_NOTES: Record<string, string> = {
  "4-4-2": "Two banks of four and a strike pair. Simple, solid, great for crossing and partnerships.",
  "4-3-3": "Three central midfielders feed two wingers and a centre forward. Strong pressing and width.",
  "4-2-3-1": "Two holding midfielders shield the defence while a creator sits behind a lone striker.",
  "4-5-1": "Crowded midfield, one forward. Defensive and good at counter-attacking.",
  "4-1-4-1": "A single anchor man ahead of the defence, four across midfield, lone striker.",
  "4-1-2-1-2": "A diamond: anchor, two shuttlers, a playmaker behind two strikers. Narrow; relies on full-backs for width.",
  "4-3-1-2": "Narrow diamond-style midfield with a number 10 behind two strikers.",
  "4-3-2-1": "Christmas tree: three midfielders, two second strikers tucked in behind a lone forward.",
  "4-4-1-1": "Like 4-4-2 but one striker drops off into the hole.",
  "4-2-2-2": "Two holders, two attacking midfielders, two strikers. Compact and aggressive through the middle.",
  "4-1-3-2": "One anchor, three midfielders in a line, two strikers.",
  "4-2-1-3": "Two holders, a playmaker, and a front three. Attacking with cover.",
  "4-1-2-3": "One anchor, two interior midfielders, front three.",
  "3-5-2": "Wing-backs provide the width in a five-man midfield behind two strikers.",
  "3-4-3": "Wide midfielders and a front three. Very attacking, high risk.",
  "3-4-2-1": "Two creators behind a lone striker with a back three. Fluid and narrow.",
  "3-4-1-2": "Back three, flat four midfield, a number 10 and two strikers.",
  "3-1-4-2": "Anchor man protects a back three; four midfielders and two strikers.",
  "3-5-1-1": "Packed midfield and a second striker behind a lone forward.",
  "3-2-3-2": "Two central midfielders, three attacking players, two strikers. Very attack-minded.",
  "3-3-1-3": "Three CBs, three CMs, a number 10 and a front three. Maximum attacking intent.",
  "3-1-2-1-3": "Back three, anchor, two interiors, creator and front three.",
  "5-3-2": "Wing-backs with three midfielders and two strikers. Balanced, counter-attacking.",
  "5-4-1": "Ultra-defensive: five at the back, four in midfield, one up front.",
  "5-2-1-2": "Back five, two holders, a number 10 and two strikers.",
  "5-2-2-1": "Back five, two midfielders, two attacking midfielders behind a lone striker.",
  "5-1-2-1-1": "Back five with an anchor, two interiors, a creator and a striker.",
  "5-2-3": "Back five with a front three. Defensive base with forward threat.",
};

export function describeFormation(name: string) {
  const slots = FORMATIONS[name];
  if (!slots) return null;
  const counts = { DEF: 0, MID: 0, ATT: 0 } as Record<string, number>;
  for (const s of slots) {
    const g = positionGroup(s.role);
    if (g !== "GK") counts[g]++;
  }
  const family = FAMILY_NOTES[name[0]];
  const wide = slots.filter((s) => s.x <= 18 || s.x >= 82).map((s) => s.role);
  return {
    name,
    shape: `${counts.DEF} defenders, ${counts.MID} midfielders, ${counts.ATT} attackers`,
    counts,
    tab: FORMATION_TABS.find((t) => t.names.includes(name))?.key ?? null,
    summary: SHAPE_NOTES[name] ?? "",
    family: family ?? null,
    wideRoles: wide,
    slots: slots.map((s, i) => ({ slot: i, role: s.role, group: positionGroup(s.role), x: s.x, y: s.y })),
  };
}

export function listFormationsCompact() {
  return FORMATION_TABS.map((t) => ({
    tab: t.key,
    formations: t.names.map((n) => ({ name: n, roles: FORMATIONS[n].map((s) => s.role).join(" "), shape: SHAPE_NOTES[n] ?? "" })),
  }));
}

/**
 * The best a set of players can do in one formation: an exact assignment (not one slot at a time), so nobody is left out
 * because an earlier pick took the only position someone else could play. Highest OVR starts; fit breaks ties.
 */
export function assessFormation(formation: string, players: PlayerRow[]) {
  const solved = solveFormation(formation, players, 0, "adapted", 0, { penalty: RATING_FIRST });
  const counts: Record<Fit, number> = { natural: 0, secondary: 0, adapted: 0, out: 0 };
  const placed: { slot: number; role: string; playerId: number; fit: Fit }[] = [];
  for (const s of solved.slots) {
    if (!s.player || !s.fit) continue;
    counts[s.fit]++;
    placed.push({ slot: s.slot, role: s.role, playerId: s.player.id, fit: s.fit });
  }
  const seated = new Set(placed.map((x) => x.playerId));
  const unplaced = players.filter((p) => !seated.has(p.id)).map((p) => p.id);
  const emptyRoles = solved.slots.filter((s) => !s.player).map((s) => s.role);
  return { formation, counts, placed, unplaced, emptyRoles, avgOvr: solved.avgOvr, score: solved.score };
}

/**
 * Players who fit neither the XI nor the bench go into empty slots, out of position: showing them there beats losing them.
 * Mutates and returns `slots`; `bench` is what is left, at most `benchSize`.
 */
export function keepEveryone<T>(slots: (T | null)[], spare: T[], benchSize: number) {
  let extra = spare.length - benchSize;
  const bench = [...spare];
  for (let i = slots.length - 1; i >= 0 && extra > 0; i--) {
    if (slots[i]) continue;
    slots[i] = bench.pop()!;
    extra--;
  }
  return { slots, bench: bench.slice(0, benchSize) };
}
