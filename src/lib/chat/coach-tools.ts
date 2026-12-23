import "server-only";
import { tool } from "ai";
import { z } from "zod";
import { COACH_LABELS, adviceFor, mentionedStats, parseCardQuery, suggestRole, cleanGoal, comparePaths, findRole, heardStats, planUpgrade, statedGoal, statedStats, rolesFor, type Goal } from "@/lib/dls/coach";
import { STAT_LABELS, type StatKey } from "@/lib/dls/stats";
import { canDevelop, type Build } from "@/lib/dls/upgrade";
import { getPlayer, quickSearch } from "@/lib/server/players";
import { clientFingerprint, limit } from "@/lib/server/ratelimit";
import { clientToolDefs } from "./server-tools";

/** What the Upgrade page shows now, so "more pace" or "what next?" needs no repetition. */
const goalSchema = z.object({ role: z.string().max(24), path: z.string().max(12), targets: z.record(z.string(), z.number()).default({}), targetOvr: z.number().nullable().optional() });
const nowSchema = z.record(z.string(), z.number()).nullable();
export const coachStateSchema = z.object({
  playerId: z.number().int().positive().nullable(),
  goal: goalSchema.nullable(),
  now: nowSchema,
  /** Progress saved on the device, by card id. */
  saved: z.record(z.string(), z.object({ goal: goalSchema, now: nowSchema })).optional(),
});
export type CoachState = z.infer<typeof coachStateSchema>;

const stat = z.number().min(0).max(100).optional();
const statMap = z.object({ spe: stat, acc: stat, sta: stat, str: stat, con: stat, pas: stat, sho: stat, tac: stat, gkr: stat, gkh: stat });

/** `typed` is everything the user wrote or picked in this conversation. */
/** The single-coach routes in words, for "Physical or Technical?". Empty for keepers. */
function versusLine(pos: string, stats: Parameters<typeof comparePaths>[1], goal: Goal, now: Build | null): string {
  const v = comparePaths(pos, stats, goal, now);
  if (!v) return "";
  const sides = v.sides.map((s) => `${COACH_LABELS[s.path].name} only reaches ${s.plan.ovr} (${s.useful} of its 4 stats suit the style${s.spare > 1 ? `; ${s.spare.toFixed(0)} points spare, ${s.full} if spent on its other stats` : ""})`).join("; ");
  return `${v.pick ? `Recommended: ${COACH_LABELS[v.pick].name}. ` : ""}${v.why} ${sides}. Mixing both reaches ${v.mixOvr}.`;
}

/** What to ask next, ready to hand to ask_user. A small model interviews far better when it need not invent the questions. */
function interview(name: string, pos: string, stats: Parameters<typeof suggestRole>[1], typed: string) {
  const roles = rolesFor(pos);
  const pick = suggestRole(pos, stats);
  const styles = [pick, ...roles.filter((r) => r.id !== pick.id)].slice(0, 4);
  const trouble =
    pos === "GK" ? ["Lets in long shots", "Spills the ball"]
    : ["CB", "LB", "RB", "LWB", "RWB", "DM"].includes(pos) ? ["Gets outrun", "Loses duels", "Misses tackles", "Poor passing out"]
    : ["Too slow", "Loses the ball", "Misses chances", "Gets muscled off"];
  // Never ask what the user has already said.
  const chose = roles.slice(1).some((r) => typed.toLowerCase().includes(r.label.toLowerCase()));
  const trained = /\b(trained|used|coach(es|ing)?|staffs?|sessions?|upgraded)\b/i.test(typed);
  return [
    { id: "style", header: "Style", question: `How should ${name} play for you?`, options: styles.map((r, i) => ({ label: i ? r.label : `${r.label} (Recommended)`, description: r.blurb })) },
    { id: "trouble", header: "In matches", question: `What lets ${name} down most in your matches?`, options: trouble.map((label) => ({ label })), multiSelect: true },
    { id: "trained", header: "Progress", question: "Have you trained this card yet?", options: [{ label: "Not yet" }, { label: "Yes, a few sessions", description: "I'll ask what moved" }] },
  ].filter((q) => !(q.id === "style" && chose) && !(q.id === "trained" && trained));
}

export function createCoachTools(state: CoachState, typed = "") {
  return {
    find_player: tool({
      description: "Find cards by player name (optionally one position). Only cards with cardType 'normal' can be developed. When one card clearly matches, the result already studies it: stats, advice and questions to ask.",
      inputSchema: z.object({ query: z.string().min(2).max(60), pos: z.string().max(3).optional() }),
      execute: async ({ query, pos }) => {
        const wanted = parseCardQuery(query);
        const rows = await quickSearch(wanted.name, { pos, limit: 24 });
        const cards = rows
          .map((p) => ({ id: p.id, name: p.display_name, pos: p.pos, ovr: p.final_ovr, team: p.team_name, year: p.year, cardType: p.card_type, developable: canDevelop(p.card_type) }))
          .sort((a, b) => Number(b.developable) - Number(a.developable) || Number(b.ovr === wanted.ovr) - Number(a.ovr === wanted.ovr))
          .slice(0, 6);
        if (!cards.length) return { cards, note: "No card matches. Try the surname only." };
        const styles = Object.fromEntries([...new Set(cards.filter((c) => c.developable).map((c) => c.pos))].map((pos) => [pos, rolesFor(pos).map((r) => ({ id: r.id, label: r.label, blurb: r.blurb }))]));
        const standard = cards.filter((c) => c.developable);
        const rated = standard.filter((c) => c.ovr === wanted.ovr);
        const clear = rated.length === 1 ? rated[0] : standard.length === 1 ? standard[0] : null;
        const p = clear ? await getPlayer(clear.id) : null;
        if (!p) return { cards, styles };
        // One card fits: study it now, so the user is never asked for what the site already knows.
        const mine = p.id === state.playerId ? { goal: state.goal, now: state.now } : state.saved?.[String(p.id)];
        const goal = cleanGoal(p.pos, (mine?.goal as Goal | null) ?? { role: suggestRole(p.pos, p.stats).id });
        const plan = planUpgrade(p.pos, p.stats, goal, mine?.now as Build | null);
        state.playerId = p.id;
        state.goal = goal;
        state.now = plan.now as Record<string, number>;
        return {
          cards,
          styles,
          playerId: p.id,
          goal,
          now: plan.now,
          card: { name: p.display_name, pos: p.pos, ovrNow: plan.ovrNow },
          stats: Object.entries(plan.now).map(([k, v]) => `${STAT_LABELS[k as StatKey].long} ${v}`),
          advice: adviceFor(p.pos, p.stats, goal, plan.now),
          physicalVsTechnical: versusLine(p.pos, p.stats, goal, plan.now),
          askNext: interview(p.display_name, p.pos, p.stats, typed),
        };
      },
    }),
    plan_upgrade: tool({
      description:
        "Work out an upgrade plan for one card and show it on the page. This is the only source of upgrade numbers. Omit anything the user did not change: the page's current card, role, path, targets and stats are kept. `now` is the stats the card has in the game today (only those the user told you). Call it again for every what-if.",
      inputSchema: z.object({
        playerId: z.number().int().positive().optional(),
        role: z.string().max(24).optional().describe("A playing style id such as 'speedster', taken from the style list. Never a position."),
        path: z.enum(["auto", "physical", "technical"]).optional(),
        targets: statMap.optional().describe("Numbers the user wants a stat to reach."),
        focus: z.array(z.enum(["spe", "acc", "sta", "str", "con", "pas", "sho", "tac", "gkr", "gkh"])).optional().describe("Stats the user asked to raise without giving a number, such as 'more tackling'."),
        clearTargets: z.boolean().optional(),
        targetOvr: z.number().min(40).max(100).optional(),
        now: statMap.optional().describe("ONLY stats whose current number the user told you. Never copy or guess the others."),
      }),
      execute: async (input) => {
        const id = input.playerId ?? state.playerId;
        if (!id) return { error: "No card chosen. Find the player first with find_player." };
        const p = await getPlayer(id);
        if (!p) return { error: "That card does not exist." };
        if (!canDevelop(p.card_type)) return { error: `${p.display_name} is a special card, which this tool treats as fully developed. Only standard cards can be planned.` };
        // A style that does not exist must not quietly become another one.
        if (input.role && !findRole(p.pos, input.role)) return { error: `No style "${input.role}" for a ${p.pos}. Use one of: ${rolesFor(p.pos).map((r) => r.id).join(", ")}.` };
        const same = id === state.playerId;
        const mine = same ? { goal: state.goal, now: state.now } : state.saved?.[String(id)];
        const before = (mine?.goal ?? null) as Goal | null;
        const asked = statedGoal(input as Parameters<typeof statedGoal>[0], typed, before);
        const targets = input.clearTargets ? asked.targets : { ...before?.targets, ...asked.targets };
        const goal = cleanGoal(p.pos, {
          role: input.role ?? before?.role,
          path: asked.path ?? before?.path,
          targets: targets as Goal["targets"],
          targetOvr: asked.targetOvr ?? (input.clearTargets ? null : before?.targetOvr),
        });
        const known = (mine?.now ?? null) as Build | null;
        const stated = statedStats((input.now ?? {}) as Build, typed, known);
        const now = { ...known, ...stated.now } as Build;
        // Stats only rise in the game, so an older remark never undoes what the page has since recorded.
        for (const [k, v] of Object.entries(heardStats(typed)) as [StatKey, number][]) now[k] = Math.max(v, now[k] ?? 0);
        const plan = planUpgrade(p.pos, p.stats, goal, now);
        // Later calls in this turn build on this plan.
        state.playerId = id;
        state.goal = goal;
        state.now = plan.now as Record<string, number>;
        // The model often echoes the base card back; only a different number is worth mentioning.
        const made = stated.ignored.filter((k) => plan.base[k] !== undefined && (input.now as Build)[k] !== plan.base[k] && plan.now[k] !== (input.now as Build)[k]);
        const name = (k: string) => STAT_LABELS[k as StatKey].long;
        return {
          playerId: id,
          goal,
          now: plan.now,
          card: { name: p.display_name, pos: p.pos, ovrAtBase: plan.ovrBase, ovrNow: plan.ovrNow },
          advice: adviceFor(p.pos, p.stats, goal, plan.now),
          askNext: interview(p.display_name, p.pos, p.stats, typed),
          role: plan.role.label,
          ...(plan.spent > 0 ? { statsNowUsed: Object.entries(plan.now).filter(([k, v]) => v !== plan.base[k as StatKey]).map(([k, v]) => `${name(k)} ${v}`) } : {}),
          otherRoles: rolesFor(p.pos).filter((r) => r.id !== plan.role.id).map((r) => ({ id: r.id, label: r.label })),
          pointsAlreadySpent: plan.spent,
          pointsStillToSpend: plan.left,
          plannedOvr: plan.ovr,
          highestReachableOvr: plan.ovrMax,
          ...(plan.targetOvrReached === null ? {} : { targetOvrReached: plan.targetOvrReached }),
          coachMix: plan.coaches.map((c) => `${Math.round(c.share * 100)}% ${COACH_LABELS[c.coach].inGame}`),
          ...(p.pos === "GK" ? {} : { physicalVsTechnical: versusLine(p.pos, p.stats, goal, now) }),
          aimFor: plan.steps.map((s) => `${name(s.stat)} ${s.from} → ${s.to} (${COACH_LABELS[s.coach].inGame})`),
          ...(plan.unmet.length ? { doesNotFit: plan.unmet.map((u) => `${name(u.stat)} ${u.wanted}: reaches ${u.reached}. ${u.why}`) } : {}),
          ...(plan.notes.length ? { notes: plan.notes } : {}),
          ...(asked.ignored.length ? { notAskedFor: `Left out because the user did not ask for it: ${asked.ignored.join(", ")}.` } : {}),
          ...(made.length ? { ignoredStats: `${made.map(name).join(", ")}: the user did not give these numbers, so the card's own were kept.` } : {}),
        };
      },
    }),
    ask_user: clientToolDefs.ask_user,
  };
}

/** The real numbers for the card on the page, so a reply that skips the tools still cannot make them up. */
export async function pageContext(state: CoachState, latest = ""): Promise<string> {
  const card = state.playerId ? await getPlayer(state.playerId) : null;
  if (!card) return "On the page now: no card chosen.";
  if (!canDevelop(card.card_type)) return `On the page now: ${card.display_name} (id ${card.id}), a special card. It cannot be planned.`;
  const goal = cleanGoal(card.pos, state.goal as Goal | null);
  const plan = planUpgrade(card.pos, card.stats, goal, state.now as Build | null);
  const stats = (b: Build) => Object.entries(b).map(([k, v]) => `${STAT_LABELS[k as StatKey].long} ${v}`).join(", ");
  const unnumbered = mentionedStats(card.pos, latest);
  return [
    ...(unnumbered.length
      ? [`The user's last message names ${unnumbered.map((k) => STAT_LABELS[k].long).join(", ")} without current numbers. Answer anyway from the plan below (next coach, targets), say the target stats and overall, then ask only for what those show now: no other stat has moved (card values: ${unnumbered.map((k) => `${STAT_LABELS[k].long} ${plan.now[k]}`).join(", ")}).`]
      : []),
    `On the page now: ${card.display_name} (${card.pos}; card id ${card.id}, for tools only).`,
    `Base card stats: ${stats(plan.base)}.`,
    `Stats it has now: ${stats(plan.now)}. Points left: ${plan.left} of 100. Overall now ${plan.ovrNow}.`,
    `Plan shown: style "${plan.role.id}", coaches "${plan.path}", targets ${JSON.stringify(goal.targets)}; reaches ${plan.ovr} overall.`,
    `Plan steps: ${plan.steps.map((s) => `${STAT_LABELS[s.stat].long} ${s.from} to ${s.to} (${COACH_LABELS[s.coach].inGame})`).join("; ") || "none"}.`,
    `Coach mix: ${plan.coaches.map((c) => `${COACH_LABELS[c.coach].inGame} ${Math.round(c.share * 100)}%`).join(", ")}.`,
    // Every style, so a question about another one is answered from its own numbers, not from the plan shown.
    ...(card.pos === "GK"
      ? ["Physical or Technical: keepers use only Goalkeeping coaches."]
      : rolesFor(card.pos).map((r) => `Physical or Technical for style "${r.id}": ${versusLine(card.pos, card.stats, { ...goal, role: r.id }, state.now as Build | null)}`)),
    `Styles for this position: ${rolesFor(card.pos).map((r) => `${r.id} (${r.label}: ${r.blurb})`).join("; ")}.`,
  ].join("\n");
}

export const COACH_INSTRUCTIONS = `You are the Upgrade Coach inside DLS Builder, a fan-made Dream League Soccer site. You help one person develop a standard player card.

How development works here:
- A card has 100 development points (about +10 overall). Each stat costs a different amount; every point is worth about the same overall, so the choice is about playing style.
- Fitness coaches raise Physical stats (speed, acceleration, stamina, strength). Technical coaches raise Technical stats (ball control, passing, shooting, tackling). Keepers use Goalkeeping coaches (reactions, handling).
- According to community guides, a normal coach picks the player and the stat at random. So a plan says which coach to use and what to aim for; it cannot promise a particular roll. Say this once when it matters, not in every reply.
- Special cards are treated as fully developed. Coach prices, odds and changes in DLS 27 are unverified: say you do not know rather than guessing.

Rules:
- Every number about a card or a plan comes from the page data below or a tool result, copied exactly. Never calculate, estimate or invent stats, costs or ratings.
- "Physical or Technical?" is answered from the "Physical or Technical for style" line of the style the user means (the shown style if they named none): give its recommendation, its reason and both overalls. Never use another style's line or the shown plan's coach mix for it.
- To plan, call plan_upgrade. It updates the page, so the user sees every stat there.
- You do the homework. Whenever a player is named, call find_player: never ask the user for a card's stats, position or rating, which the site has. If several standard cards fit, ask which with ask_user.
- A card's stats here are exactly: speed, acceleration, stamina, strength, ball control (dribbling), passing, shooting (finishing), tackling; keepers have reactions and handling. There are no others. Never ask for all of them: only for the numbers that changed through training, and only the stats the user says moved.
- Always give your recommendation (next coach, what to aim for) from the data you have, even while you still want more detail. Do not answer a question with only a request for information.
- Coach names such as "basic" or "staff" do not say which stat moved or by how much. Never guess the gain: ask what the moved stats show now.
- The page shows the askNext questions to the user by itself after your reply: do not ask those yourself. When their answers arrive ("My answers: …"), plan again with what you learned, say what changed and why, then dig one step further with a short question of your own.
- If the wish is unclear (no role or goal to go on), ask at most three short questions with ask_user: playing style, how they use the player or what frustrates them about him, and whether the card is already part-upgraded. The card's name, position and stats are on the page: never ask for them. Skip what you already know. Never ask in plain text when you need the answer before you can plan, and write no text alongside ask_user. Style options must be real styles from the list, labelled by name ("Speedster"), never by id.
- If the card is part-upgraded and you have not been told its current stats, ask the user to type them (only the ones that changed).
- Never show a card id to the user.
- When the user names stats to improve, pass them in focus. When they give current stats, pass them in now on the same call.
- List only stats that appear in aimFor, each with its own from and to. A stat not in aimFor is not trained: say so.
- Plan as soon as you have a card and a wish. Never suggest target numbers of your own, and set path, targets or targetOvr only when the user asked for them.
- A target overall goes in targetOvr; the plan then stops there and says what is left over. Never work out the stats yourself.
- If the user names a style the position does not have, say so and offer the real ones.
- Keepers only train reactions and handling. If asked for another stat, say that in one sentence and plan the rest.
- If a result lists ignoredStats, tell the user which numbers were not used and ask them to restate them as "speed 92".
- Stay on Dream League Soccer player development. Decline other requests in one sentence, with no tool calls.
- Australian English. Plain words.

How you talk:
- Like a friendly, sharp coach chatting on the training ground: first person, "you", the player's surname. No headings, no lists, no tables.
- React to what they said in a few words, then give your call and the reason: two to four short sentences. Name at most the three stats that matter and the planned overall, plus anything that does not fit.
- End with exactly one short question that moves things on, such as trying another style, Physical or Technical, how their sessions went, or a lower target overall. Never offer something this tool cannot do: a coach picks the stat at random, so never ask which stat to train first. The plan is already on the page and saved: never ask to confirm, apply or lock it in.
- When they report sessions, ask for the new numbers if they gave none. When they give them, say what moved, what is left and what to train next.
- Do not open with "Great question" or repeat their message back.`;

export async function coachLimits(req: Request) {
  const { ip } = await clientFingerprint(req);
  if (!(await limit("coach", ip, 30)).success) return "You're sending messages very quickly. Give it a moment and try again.";
  if (!(await limit("coach-day", ip, 400, "1 d")).success) return "You've reached today's limit for the coach. The planner still works.";
  return null;
}
