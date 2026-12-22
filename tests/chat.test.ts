import assert from "node:assert/strict";
import { test } from "node:test";
import type { UIMessage } from "ai";
import { rankCandidates, resolveOne, type Candidate } from "../src/lib/chat/match";
import { modelHistory, saveChat, loadChat, truncateBefore, trimSnapshots, isReadonlySteer, safeToSteer, boundHistory, compactConversation, CONTINUE_TEXT, hasStuckTool, isAsking, lastTypedIndex, looksUnfinished, needsCompaction, resumePoint, sanitizeStored, slimMessages, SUMMARY_MARK, STATE_MARK, unfinishedTurn } from "../src/lib/chat/history";
import { trimToolResults } from "../src/lib/chat/context";
import { assessFormation, describeFormation } from "../src/lib/chat/formation-info";
import { INSTRUCTIONS } from "../src/lib/chat/prompt";
import { searchPlayersInput, clientToolInputs } from "../src/lib/chat/schemas";
import { FORMATION_NAMES } from "../src/lib/dls/formations";

const teams: Candidate[] = [
  ["R Madrid", "Real Madrid"], ["Manchester C", "Manchester City"], ["Manchester U", "Manchester United"], ["J Turin", "Juventus"], ["Paris", "Paris Saint-Germain"],
  ["Paris FC", "Paris"], ["Tottenham", "Tottenham Hotspur"], ["A Madrid", "Atlético Madrid"], ["I Milan", "Inter Milan"], ["A Milan", "AC Milan"], ["Barcelona", "Barcelona"],
  ["Sheffield U", "Sheffield United"], ["Sheffield W", "Sheffield Wednesday"], ["Wolves", "Wolverhampton Wanderers"], ["Free Agent", "Free Agent"],
].map(([value, full]) => ({ value, labels: [full] }));

test("team names resolve to stored abbreviations", () => {
  const cases: Record<string, string> = {
    "Real Madrid": "R Madrid", "real madrid": "R Madrid", "man city": "Manchester C", "Man City": "Manchester C", "manchester city": "Manchester C",
    "man utd": "Manchester U", "psg": "Paris", "Paris Saint-Germain": "Paris", juve: "J Turin", Juventus: "J Turin", spurs: "Tottenham", atletico: "A Madrid",
    "Atlético Madrid": "A Madrid", "inter": "I Milan", "ac milan": "A Milan", barca: "Barcelona", wolves: "Wolves", "sheffield wednesday": "Sheffield W",
  };
  for (const [input, want] of Object.entries(cases)) {
    const r = resolveOne(input, teams);
    assert.equal(r.value, want, `${input} -> ${r.value} (${r.confidence})`);
  }
});

test("ambiguous and unknown names are flagged, not guessed", () => {
  assert.equal(resolveOne("sheffield", teams).confidence, "ambiguous");
  assert.equal(resolveOne("xyzzy fc", teams).value, null);
  assert.equal(resolveOne("", teams).value, null);
  assert.ok(rankCandidates("madrid", teams).length >= 2);
});

test("exact stored names pass through unchanged", () => {
  const r = resolveOne("Free Agent", teams);
  assert.deepEqual([r.value, r.confidence], ["Free Agent", "exact"]);
});

const user = (id: string, text: string, extra: UIMessage["parts"] = []): UIMessage => ({ id, role: "user", parts: [{ type: "text", text }, ...extra] });
const asst = (id: string, parts: UIMessage["parts"]): UIMessage => ({ id, role: "assistant", parts });
const searchPart = (n = 20): UIMessage["parts"][number] =>
  ({ type: "tool-search_players", toolCallId: `c${n}`, state: "output-available", input: {}, output: { total: 99, applied: ["position CB"], players: Array.from({ length: n }, (_, i) => ({ id: i, name: "P" + i + "x".repeat(60), team: "Some Club Name", country: "Brazil", card: "normal" })) } }) as never;

test("boundHistory never starts on an assistant/tool message", () => {
  const msgs = [user("u1", "a"), asst("a1", [searchPart()]), user("u2", "b"), asst("a2", [{ type: "text", text: "x" }]), user("u3", "c")];
  for (let limit = 1; limit <= 5; limit++) assert.equal(boundHistory(msgs, limit)[0].role, "user");
  assert.equal(boundHistory(msgs, 10).length, 5);
});

test("slimMessages shrinks old tool lists but keeps the latest turn whole", () => {
  const msgs = [user("u1", "a"), asst("a1", [searchPart(20)]), user("u2", "b"), asst("a2", [searchPart(20)])];
  const out = slimMessages(msgs);
  const len = (m: UIMessage) => ((m.parts[0] as unknown as { output: { players: unknown[] } }).output.players.length);
  assert.equal(len(out[1]), 6);
  assert.equal(len(out[3]), 20);
  assert.equal(len(msgs[1]), 20, "input not mutated");
});

test("sanitizeStored repairs interrupted tool calls and streaming text", () => {
  const broken = [
    user("u1", "hi"),
    asst("a1", [{ type: "tool-ask_user", toolCallId: "x", state: "input-available", input: { questions: [] } } as never, { type: "text", text: "partial", state: "streaming" } as never]),
    { id: "bad", role: "system", parts: [] },
    null,
  ];
  const out = sanitizeStored(broken);
  assert.equal(out.length, 2);
  const tool = out[1].parts[0] as unknown as { state: string };
  assert.equal(tool.state, "output-error");
  assert.equal((out[1].parts[1] as unknown as { state: string }).state, "done");
  assert.deepEqual(sanitizeStored("nope"), []);
});

test("compaction keeps the recent turns verbatim and remembers goals, answers and squad changes", () => {
  const msgs: UIMessage[] = [];
  for (let i = 0; i < 8; i++) {
    msgs.push(user(`u${i}`, `Request number ${i}: ${"build a fast side ".repeat(40)}`, [{ type: "text", text: `${STATE_MARK}\n${"slot ".repeat(200)}` }]));
    msgs.push(asst(`a${i}`, [
      searchPart(25),
      { type: "tool-ask_user", toolCallId: `q${i}`, state: "output-available", input: { questions: [{ id: "f", question: "Which formation?" }] }, output: { answers: { f: "4-3-3" } } } as never,
      { type: "tool-apply_lineup", toolCallId: `l${i}`, state: "output-available", input: {}, output: { ok: true, squad: { formation: "4-3-3", filled: 11, ratings: { overall: 84.2 } } } } as never,
      { type: "text", text: `Done round ${i}` },
    ]));
  }
  assert.ok(needsCompaction(msgs));
  const out = compactConversation(msgs);
  assert.ok(out.length < msgs.length);
  assert.equal(out[0].role, "user");
  const summary = (out[0].parts[0] as { text: string }).text;
  assert.ok(summary.startsWith(SUMMARY_MARK));
  assert.match(summary, /Which formation\? => "4-3-3"/);
  assert.match(summary, /apply_lineup -> 4-3-3, 11\/11 filled, OVR 84.2/);
  assert.match(summary, /Request number 0/);
  assert.ok(summary.length < 3200);
  // Recent turns are untouched.
  assert.equal(out[out.length - 1].id, "a7");
  assert.equal(out.filter((m) => m.role === "user").length, 3);
  // Compacting again folds the old summary in and stays bounded and idempotent in shape.
  const again = compactConversation([...out, user("u9", "more"), asst("a9", [{ type: "text", text: "ok" }]), user("u10", "even more"), asst("a10", [{ type: "text", text: "ok" }])]);
  assert.ok((again[0].parts[0] as { text: string }).text.length < 3200);
  assert.match((again[0].parts[0] as { text: string }).text, /Request number/);
});

test("trimToolResults shrinks only old tool results and only when large", () => {
  const big = { type: "json" as const, value: { players: Array.from({ length: 25 }, (_, i) => ({ id: i, name: "x".repeat(120) })) } };
  const tool = (id: string) => ({ role: "tool" as const, content: [{ type: "tool-result" as const, toolCallId: id, toolName: "search_players", output: big }] });
  const small = [{ role: "user" as const, content: "hi" }, tool("a")];
  assert.equal(trimToolResults(small as never), null);
  const msgs = [{ role: "user" as const, content: "hi".repeat(2000) }, tool("a"), tool("b"), tool("c"), tool("d"), tool("e"), tool("f"), tool("g"), tool("h"), tool("i"), tool("j")];
  const out = trimToolResults(msgs as never)!;
  const rows = (m: unknown) => ((m as { content: { output: { value: { players: unknown[] } } }[] }).content[0].output.value.players.length);
  assert.equal(rows(out[1]), 6, "oldest shrunk (5 rows + marker)");
  assert.equal(rows(out[10]), 25, "newest intact");
  assert.equal(rows(out[9]), 25, "second newest intact");
  assert.equal(JSON.stringify(trimToolResults(out as never) ?? out), JSON.stringify(out), "idempotent");
});

test("static system prompt has nothing per-request and documents the loop, questions and filters", () => {
  assert.ok(!/\d{4}-\d{2}-\d{2}/.test(INSTRUCTIONS), "no dates");
  for (const k of ["ask_user", "update_mission", "get_squad", "explain_filters", "AND", "OR", "Free Agent"]) assert.ok(INSTRUCTIONS.includes(k), k);
  assert.ok(INSTRUCTIONS.length < 21500, `prompt is ${INSTRUCTIONS.length} chars`);
});

test("formation descriptions cover all formations", () => {
  assert.equal(FORMATION_NAMES.length, 28);
  for (const n of FORMATION_NAMES) {
    const d = describeFormation(n)!;
    assert.equal(d.slots.length, 11, n);
    assert.ok(d.summary, `${n} summary`);
    assert.ok(d.tab, `${n} tab`);
    assert.equal(d.counts.DEF + d.counts.MID + d.counts.ATT, 10, n);
  }
  assert.equal(describeFormation("9-9-9"), null);
});

test("assessFormation prefers natural fits", () => {
  const p = (id: number, pos: string, ovr = 80) => ({ id, pos, sec_pos: null, final_ovr: ovr, ovr_exact: ovr, display_name: "p" + id }) as never;
  const squad = [p(1, "GK"), p(2, "CB"), p(3, "CB"), p(4, "LB"), p(5, "RB"), p(6, "CM"), p(7, "CM"), p(8, "CM"), p(9, "LW"), p(10, "CF"), p(11, "RW")];
  const a = assessFormation("4-3-3", squad);
  assert.equal(a.counts.natural, 11);
  const b = assessFormation("3-5-2", squad);
  assert.ok(a.score > b.score);
});

test("tool input schemas accept loose model output", () => {
  const ok = searchPlayersInput.parse({ pos: ["CF"], minStats: { spe: "85" }, ovrMin: "80", limit: "5", market: true });
  assert.equal(ok.minStats?.spe, 85);
  assert.equal(ok.ovrMin, 80);
  assert.throws(() => searchPlayersInput.parse({ pos: ["XX"] }));
  assert.equal(searchPlayersInput.parse({ limit: 500 }).limit, 50);
  clientToolInputs.askUser.parse({ questions: [{ id: "a", question: "Q?", options: [{ label: "A (Recommended)" }, { label: "B", description: "x" }] }] });
  assert.throws(() => clientToolInputs.askUser.parse({ questions: [{ id: "a", question: "Q?", options: [{ label: "only one" }] }] }));
  assert.throws(() => clientToolInputs.askUser.parse({ questions: [] }));
});

test("position aliases and group words are normalised", () => {
  const r = searchPlayersInput.parse({ pos: ["ST", "MID"] });
  assert.deepEqual(r.pos, ["CF", "DM", "CM", "AM", "LM", "RM"]);
  assert.deepEqual(searchPlayersInput.parse({ pos: "cam" }).pos, ["AM"]);
});

test("comma-joined and repeated club names are split and de-duplicated", () => {
  const r = searchPlayersInput.parse({ team: "Real Madrid, Barcelona, Real Madrid" });
  assert.deepEqual(r.team, ["Real Madrid", "Barcelona"]);
  assert.deepEqual(searchPlayersInput.parse({ country: ["Brazil"] }).country, ["Brazil"]);
});

test("array fields sent as JSON text are accepted", () => {
  const q = clientToolInputs.askUser.parse({ questions: JSON.stringify([{ id: "a", question: "Q?", options: [{ label: "x" }, { label: "y" }] }]) });
  assert.equal(q.questions.length, 1);
  const a = clientToolInputs.applyLineup.parse({ slots: "[{\"slot\":0,\"playerId\":5}]", bench: "[1,2]" });
  assert.deepEqual(a.bench, [1, 2]);
  assert.equal(a.slots?.[0].playerId, 5);
});

test("an oversized or repeated bench list is trimmed instead of rejected", () => {
  const a = clientToolInputs.applyLineup.parse({ bench: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 2, 3] });
  assert.deepEqual(a.bench, [1, 2, 3, 4, 5, 6, 7, 8]);
});

test("set_formation re-seats players, and auto picks a formation that fits them", async () => {
  const { runClientTool } = await import("../src/lib/chat/client-tools");
  const { emptySquad } = await import("../src/lib/dls/squad");
  const mk = (id: number, pos: string, ovr = 80) => ({ id, display_name: `P${id}`, pos, sec_pos: null, final_ovr: ovr, ovr_exact: ovr, stats: {}, birth_year: 2000, height: 180 }) as never;
  // a 4-4-2 shaped XI: GK, LB, CB, CB, RB, LM, CM, CM, RM, CF, CF
  const poss = ["GK", "LB", "CB", "CB", "RB", "LM", "CM", "CM", "RM", "CF", "CF"];
  let squad = { ...emptySquad("4-4-2"), slots: poss.map((p, i) => mk(i + 1, p)) } as never as ReturnType<typeof emptySquad>;
  const c = { getSquad: () => squad, setSquad: (s: typeof squad) => { squad = s; }, showInPicker() {}, undo: () => null, undoLabel: () => null };
  const r = (await runClientTool("set_formation", { formation: "auto" }, c as never)) as { ok: boolean; formation: string };
  assert.ok(r.ok);
  assert.equal(r.formation, "4-4-2", "keeps the shape that already fits best");
  const keep = (await runClientTool("set_formation", { formation: "4-3-3" }, c as never)) as { ok: boolean };
  assert.ok(keep.ok);
  assert.equal(squad.formation, "4-3-3");
  assert.equal(new Set(squad.slots.filter(Boolean).map((p) => p!.id)).size + squad.bench.length, 11, "nobody lost or duplicated");
  assert.equal(squad.slots[0]!.pos, "GK");
  const bad = (await runClientTool("set_formation", { formation: "9-0-1" }, c as never)) as { ok: boolean };
  assert.equal(bad.ok, false);
});

test("model slips are repaired instead of failing the call", () => {
  assert.equal(searchPlayersInput.parse({ limit: 500 }).limit, 50, "oversized limit is clamped");
  assert.equal(searchPlayersInput.parse({ birthYearMin: 1990, birthYearMax: 1990 }).birthYearMin, 1990);
  const five = Array.from({ length: 5 }, (_, i) => ({ label: `o${i}` }));
  assert.equal(clientToolInputs.askUser.parse({ questions: [{ id: "f", question: "?", options: five }] }).questions[0].options.length, 4);
  const cut = '[{"id":"a","question":"Which?","options":[{"label":"x"},{"label":"y"}]}';
  assert.equal(clientToolInputs.askUser.parse({ questions: cut }).questions.length, 1, "missing final bracket is closed");
});

test("looksUnfinished catches announced-but-not-taken steps only", () => {
  assert.equal(looksUnfinished("Let me verify the final squad:"), true);
  assert.equal(looksUnfinished("Now I have the data. Let me check the bench."), true);
  assert.equal(looksUnfinished("Here is the summary:"), true);
  assert.equal(looksUnfinished("Done. Swapped Kostić for Nuno Mendes, OVR 76.5 -> 77.5."), false);
  assert.equal(looksUnfinished(""), false);
});

test("unfinishedTurn nudges once after tools ran and the reply stopped on a plan", () => {
  const user = (text: string) => ({ id: "u", role: "user", parts: [{ type: "text", text }] }) as unknown as UIMessage;
  const tool = { type: "tool-swap_slot", toolCallId: "t", state: "output-available", input: {}, output: { ok: true } };
  const planned = [user("Make the attack faster."), { id: "a", role: "assistant", parts: [tool, { type: "text", text: "Let me check the bench:" }] } as unknown as UIMessage];
  assert.equal(unfinishedTurn(planned), true);
  const nudged = [...planned, user(CONTINUE_TEXT), { id: "a2", role: "assistant", parts: [{ type: "text", text: "Let me check again:" }] } as unknown as UIMessage];
  assert.equal(unfinishedTurn(nudged), false);
  assert.equal(unfinishedTurn([user("Who is oldest?"), { id: "b", role: "assistant", parts: [{ type: "text", text: "Let me look:" }] } as unknown as UIMessage]), false);
});

test("safeToSteer waits while a tool call is in flight", () => {
  const asst = (parts: unknown[]) => ({ id: "a", role: "assistant", parts }) as unknown as UIMessage;
  assert.equal(safeToSteer([asst([{ type: "text", text: "Working" }])]), true);
  assert.equal(safeToSteer([asst([{ type: "tool-build_squad", toolCallId: "t", state: "input-available", input: {} }])]), false);
  assert.equal(safeToSteer([asst([{ type: "tool-build_squad", toolCallId: "t", state: "output-available", input: {}, output: {} }, { type: "text", text: "Done" }])]), true);
  assert.equal(safeToSteer([]), true);
});

test("a steer that says stop or just tell me is read-only; a new instruction is not", () => {
  assert.equal(isReadonlySteer("Steer: stop testing formations. Keep the best one and tell me the weakest link."), true);
  assert.equal(isReadonlySteer("just tell me the weakest link in one line"), true);
  assert.equal(isReadonlySteer("Also swap the left back for a younger one"), false);
  assert.equal(isReadonlySteer("Make the RW faster"), false);
  for (const x of ["only use fast wingers", "Don't use Messi, swap in someone faster", "stop, make it 3-5-2 instead", "don’t change the keeper, replace the left back", "only players under 25", "don't change the keeper, change the left back", "Keep the squad but get me a faster striker", "don't change the formation, just upgrade the defence"]) assert.equal(isReadonlySteer(x), false, x);
  for (const x of ["stop", "Stop it please", "don't change anything", "only tell me the average", "no more changes", "just tell me who to swap", "keep the squad"]) assert.equal(isReadonlySteer(x), true, x);
});

test("rewind keeps only the messages before the chosen one", () => {
  const msgs = [
    { id: "a", role: "user", parts: [{ type: "text", text: "build" }] },
    { id: "b", role: "assistant", parts: [{ type: "text", text: "done" }] },
    { id: "c", role: "user", parts: [{ type: "text", text: "swap" }] },
  ] as unknown as UIMessage[];
  assert.deepEqual(truncateBefore(msgs, "c")?.map((m) => m.id), ["a", "b"]);
  assert.deepEqual(truncateBefore(msgs, "a"), []);
  assert.equal(truncateBefore(msgs, "missing"), null);
});

test("squad snapshots keep only the newest entries", () => {
  const snaps: Record<string, number> = {};
  for (let i = 0; i < 155; i++) snaps[`m${i}`] = i;
  const kept = trimSnapshots(snaps);
  assert.equal(Object.keys(kept).length, 150);
  assert.equal(kept.m154, 154);
  assert.equal(kept.m4, undefined);
});

test("pickerParams maps a plan_lineup filter set to the picker with no position", async () => {
  const { pickerParams } = await import("../src/lib/chat/client-tools");
  const p = await pickerParams({ ageMax: 21, ovrMin: 75, sort: "ovr", dir: "desc" } as Parameters<typeof pickerParams>[0]);
  assert.equal(p.fp.ageMax, "21");
  assert.equal(p.fp.ovrMin, "75");
  assert.equal(p.pos, undefined);
});

import { isChurning, planProgress, playbookHint, withHint } from "../src/lib/chat/playbooks";

const toolCall = (toolName: string, input: unknown = {}) => ({ role: "assistant" as const, content: [{ type: "tool-call" as const, toolCallId: Math.random().toString(36), toolName, input }] });
const userMsg = (text: string) => ({ role: "user" as const, content: text });

test("playbooks steer name-shape, outside-database, whole-XI, cap, compare and analytics asks", () => {
  assert.match(playbookHint("players whose name starts with A")!, /nameStarts/);
  assert.match(playbookHint("show me bald players")!, /web_search/);
  assert.match(playbookHint("who is the best team I can build in any formation")!, /optimize_xi/);
  assert.match(playbookHint("best XI with one player per club")!, /maxPerTeam/);
  assert.match(playbookHint("compare an XI with and without Brazilians")!, /what_if/);
  assert.match(playbookHint("how many players over 90 per country")!, /analyze_players/);
  assert.match(playbookHint("who got buffed in the last update")!, /version_movers/);
  assert.match(playbookHint("find me dribblers under 23")!, /mix/);
  assert.equal(playbookHint("hello there"), null);
  assert.equal(playbookHint(""), null);
});

test("a message with many limits is told to plan first, a simple one is not", () => {
  const long = "Build only Spanish players born after 1995, no Premier League clubs, on the market, a fast 3-5-2, then compare with a 4-3-3 and tell me the cost of each rule";
  assert.match(playbookHint(long)!, /plan_task/);
  assert.ok(!(playbookHint("find fast wingers") ?? "").includes("plan_task"));
});

test("withHint adds the steering text to the newest user message only", () => {
  const msgs = [userMsg("first"), toolCall("search_players"), userMsg("second")] as never;
  const out = withHint(msgs, "HINT") as { role: string; content: unknown }[];
  assert.equal(JSON.stringify(out[0]), JSON.stringify((msgs as never[])[0]));
  assert.ok(JSON.stringify(out[2]).includes("HINT") && JSON.stringify(out[2]).includes("second"));
  assert.equal(withHint(msgs, null), msgs);
});

test("planProgress ticks steps off in order and lists what is left", () => {
  const plan = toolCall("plan_task", { goal: "g", intent: "build_xi", steps: [{ do: "solve", tool: "optimize_xi" }, { do: "apply", tool: "apply_lineup" }, { do: "check", tool: "get_squad" }] });
  assert.match(planProgress([userMsg("x"), plan] as never)!, /Still to do[^]*1\. solve/);
  const mid = planProgress([userMsg("x"), plan, toolCall("optimize_xi")] as never)!;
  assert.match(mid, /done: 1/);
  assert.ok(!/1\. solve/.test(mid) && /2\. apply/.test(mid));
  assert.match(planProgress([userMsg("x"), plan, toolCall("optimize_xi"), toolCall("apply_lineup"), toolCall("get_squad")] as never)!, /every planned step/);
  assert.equal(planProgress([userMsg("x"), toolCall("search_players")] as never), null);
});

test("isChurning catches a run that spins on one tool or two, and ignores legitimate repeated edits", () => {
  const many = (names: string[]) => [userMsg("x"), ...names.map((n) => toolCall(n, { n: Math.random() }))] as never;
  assert.equal(isChurning(many(Array(10).fill("find_players"))), true);
  assert.equal(isChurning(many([...Array(8)].flatMap(() => ["web_search", "find_players"]))), true);
  assert.equal(isChurning(many(Array(12).fill("swap_slot"))), false, "one swap per slot is normal");
  assert.equal(isChurning(many(["search_players", "get_players", "find_players", "analyze_players", "optimize_xi"])), false);
});

test("apply_lineup repairs slots that arrive with the bench and replace flag glued on", () => {
  const glued = { formation: "4-3-3", slots: '[{"slot":0,"playerId":5},{"slot":1,"playerId":6}],{"bench": [7,8], "replace": true}' };
  const r = clientToolInputs.applyLineup.parse(glued);
  assert.deepEqual(r.slots, [{ slot: 0, playerId: 5 }, { slot: 1, playerId: 6 }]);
  assert.deepEqual(r.bench, [7, 8]);
  assert.equal(r.replace, true);
  // a clean call is untouched
  const clean = clientToolInputs.applyLineup.parse({ slots: [{ slot: 0, playerId: 5 }], bench: [7] });
  assert.equal(clean.slots?.length, 1);
});

test("bracketed list text from a model is read as a list", () => {
  const r = searchPlayersInput.parse({ pos: "[LW, RW, CF, SS]", team: '["Real Madrid", "Barcelona"]', notCountry: "[Brazil]" });
  assert.deepEqual(r.pos, ["LW", "RW", "CF", "SS"]);
  assert.deepEqual(r.team, ["Real Madrid", "Barcelona"]);
  assert.deepEqual(r.notCountry, ["Brazil"]);
});

import { isReadOnlyAsk, webCallsThisTurn, xiPhase } from "../src/lib/chat/gates";

test("lookups are read-only, anything that changes the squad is not", () => {
  for (const t of ["Show me bald players", "Players like Rodri but younger than 25", "Who are the 5 fastest forwards?", "Which country has the most 85+ players?", "How many CBs are over 90?", "Find me players whose name starts with A"]) assert.equal(isReadOnlyAsk(t), true, t);
  for (const t of ["Build me a team", "Find the fastest winger and put him on the left", "Show me the best XI", "Swap my weakest player", "What formation should I use for my squad?", "make it faster", "Find me a striker and add him"]) assert.equal(isReadOnlyAsk(t), false, t);
});

test("xiPhase follows solve, apply and a fresh solve; web calls are counted per request", () => {
  const res = (toolName: string, output: unknown) => ({ role: "tool" as const, content: [{ type: "tool-result" as const, toolCallId: "x", toolName, output: { type: "json" as const, value: output } }] });
  const base = [userMsg("go")];
  assert.deepEqual(xiPhase(base as never), { phase: null, solves: 0 });
  const solved = [...base, res("optimize_xi", { apply: { slots: [] } })];
  assert.deepEqual(xiPhase(solved as never), { phase: "optimized", solves: 1 });
  const applied = [...solved, res("apply_lineup", { ok: true })];
  assert.equal(xiPhase(applied as never).phase, "applied");
  const again = [...applied, res("what_if", { apply: {} })];
  assert.deepEqual(xiPhase(again as never), { phase: "optimized", solves: 2 });
  assert.equal(xiPhase([...solved, res("apply_lineup", { ok: false })] as never).phase, "optimized", "a failed apply leaves the plan open");
  assert.equal(webCallsThisTurn([userMsg("x"), toolCall("web_search"), toolCall("web_read"), toolCall("find_players")] as never), 2);
});

test("searchStall counts look-ups since the last solve or edit and flags identical totals; the hint escalates", async () => {
  const { searchStall, stallHint } = await import("../src/lib/chat/gates");
  const res = (toolName: string, total?: number) => ({ role: "tool", content: [{ type: "tool-result", toolCallId: "x", toolName, output: { total } }] }) as never;
  const user = { role: "user", content: "x" } as never;
  const idle = searchStall([user, res("search_players", 90), res("search_players", 90), res("search_players", 90)]);
  assert.equal(idle.lookups, 3);
  assert.ok(idle.sameTotal);
  assert.ok(stallHint(idle), "same total three times already steers");
  const moving = searchStall([user, res("search_players", 5), res("search_players", 9), res("optimize_xi"), res("search_players", 3)]);
  assert.equal(moving.lookups, 1, "a solve resets the count");
  assert.equal(stallHint(moving), null);
  assert.ok(stallHint({ lookups: 5, sameTotal: false })?.includes("position_coverage"));
});

test("swap_slot takes one change or a batch, and refuses an empty call", async () => {
  const { clientToolInputs } = await import("../src/lib/chat/schemas");
  assert.ok(clientToolInputs.swapSlot.safeParse({ slot: 3, playerId: 5 }).success);
  assert.ok(clientToolInputs.swapSlot.safeParse({ swaps: [{ slot: 1, playerId: 2 }, { slot: 2, playerId: 3 }] }).success);
  assert.ok(clientToolInputs.swapSlot.safeParse({ swaps: '[{"slot":1,"playerId":2}]' }).success, "JSON text is read");
  assert.ok(!clientToolInputs.swapSlot.safeParse({}).success);
});

test("a waiting question is not nudged, and one the chat has moved past is closed", () => {
  const user = (id: string, text: string) => ({ id, role: "user", parts: [{ type: "text", text }] });
  const search = { type: "tool-search_players", toolCallId: "s", state: "output-available", input: {}, output: {} };
  const ask = { id: "a", role: "assistant", parts: [search, { type: "text", text: "Quick question before I build:" }, { type: "tool-ask_user", toolCallId: "q", state: "input-available", input: { questions: [] } }] };
  const waiting = [user("u", "Build me a team"), ask] as unknown as UIMessage[];
  assert.equal(isAsking(waiting), true);
  assert.equal(unfinishedTurn(waiting), false);
  assert.equal(hasStuckTool(waiting), false);
  const passed = [...waiting, user("v", "never mind")] as unknown as UIMessage[];
  assert.equal(hasStuckTool(passed), true);
  assert.equal(hasStuckTool(sanitizeStored(passed, true)), false);
  assert.equal(isAsking(sanitizeStored(waiting, true)), true);
});

test("the last typed message ignores the app's own nudges but not a compacted first message", () => {
  const user = (id: string, ...texts: string[]) => ({ id, role: "user", parts: texts.map((text) => ({ type: "text", text })) });
  const chat = [user("a", `${SUMMARY_MARK}\nold`, "Show me wingers", `${STATE_MARK}\nx`), user("b", CONTINUE_TEXT)] as unknown as UIMessage[];
  assert.equal(lastTypedIndex(chat), 0);
  assert.equal(lastTypedIndex([]), -1);
});

test("a reply that broke off resumes from its last tool call without repeating half a sentence", () => {
  const done = { type: "tool-undo_change", toolCallId: "a", state: "output-available", input: {}, output: { ok: true } };
  const loading = { type: "tool-build_squad", toolCallId: "b", state: "input-available", input: {} };
  const chat = (...parts: object[]) => [{ id: "u", role: "user", parts: [{ type: "text", text: "go" }] }, { id: "r", role: "assistant", parts }] as unknown as UIMessage[];
  const states = (m: UIMessage[] | null) => m?.at(-1)?.parts.map((p) => (p as { state?: string }).state ?? p.type);
  assert.deepEqual(states(resumePoint(chat(done, loading, { type: "text", text: "Your squad has a weak" }))), ["output-available", "output-error"]);
  assert.equal(resumePoint(chat(loading)), null);
  assert.equal(resumePoint(chat({ type: "text", text: "Your" })), null);
});

test("a long chat stays whole; only the copy sent to the model is compacted, at stable points", () => {
  const msgs: UIMessage[] = [];
  const sent: string[] = [];
  for (let i = 0; i < 60; i++) {
    msgs.push(user(`u${i}`, `Request number ${i}: ${"build a fast side ".repeat(40)}`));
    const view = modelHistory(msgs);
    assert.equal(view.at(-1)!.id, `u${i}`);
    assert.ok(view.length <= 13, `bounded, got ${view.length}`);
    // Within a turn the view only grows, so the provider's prompt cache keeps hitting.
    const withReply = [...msgs, asst(`a${i}`, [searchPart(25), { type: "text", text: `Done ${i}` }])];
    assert.deepEqual(modelHistory(withReply).slice(0, view.length), view);
    msgs.push(withReply.at(-1)!);
    sent.push(JSON.stringify(view));
  }
  assert.equal(msgs.length, 120, "nothing was removed from the conversation");
  assert.ok(!JSON.stringify(msgs).includes(SUMMARY_MARK), "the originals are not rewritten");
  assert.ok(sent.at(-1)!.includes(SUMMARY_MARK) && sent.at(-1)!.includes("Request number 5"));
});

test("the saved chat keeps every message, and keeps the newest when storage is full", () => {
  const store = new Map<string, string>();
  let quota = Infinity;
  const g = globalThis as { localStorage?: unknown };
  const before = g.localStorage;
  g.localStorage = { getItem: (k: string) => store.get(k) ?? null, removeItem: (k: string) => store.delete(k), setItem: (k: string, v: string) => { if (v.length > quota) throw new Error("QuotaExceededError"); store.set(k, v); } };
  try {
    const msgs = Array.from({ length: 100 }, (_, i) => [user(`u${i}`, `ask ${i}`), asst(`a${i}`, [{ type: "text", text: "x".repeat(200) }])]).flat();
    saveChat(msgs);
    assert.equal(loadChat().length, 200);
    quota = 20_000;
    saveChat(msgs);
    const kept = loadChat();
    assert.ok(kept.length > 0 && kept.length < 200);
    assert.equal(kept.at(-1)!.id, "a99");
    assert.equal(kept[0].role, "user");
  } finally {
    g.localStorage = before;
  }
});
