// Multi-turn chat harness: drives the real /api/chat loop and runs the builder (client) tools locally against the real API, like useChat does.
// Usage (dev server on :3100, or BASE=https://...):  TSX_TSCONFIG_PATH=tsconfig.json node --require ./tests/setup.cjs --import tsx scripts/chat-multiturn.mts s1..s8
import { runClientTool, snapshotSquad, isClientTool } from "../src/lib/chat/client-tools";
import { summarise } from "../src/lib/chat/client-tools";
import { loadMission, missionLine } from "../src/lib/chat/mission";
import { CONTINUE_TEXT, STATE_MARK, unfinishedTurn } from "../src/lib/chat/history";
import { emptySquad, squadRatings } from "../src/lib/dls/squad";
const BASE = process.env.BASE || "http://localhost:3100";
const realFetch = globalThis.fetch;
globalThis.fetch = ((u: any, i?: any) => realFetch(typeof u === "string" && u.startsWith("/") ? BASE + u : u, i)) as any;
const store = new Map<string, string>();
(globalThis as any).localStorage = { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v), removeItem: (k: string) => void store.delete(k) };
(globalThis as any).window = { dispatchEvent() {} };

type Part = any;
let squad = emptySquad("4-3-3");
const undoStack: { s: typeof squad; label: string }[] = [];
const ctl: any = {
  getSquad: () => squad,
  setSquad: (n: any, label: string) => { undoStack.push({ s: squad, label }); squad = n; },
  showInPicker: () => {},
  undo: () => { const u = undoStack.pop(); if (!u) return null; squad = u.s; return u.label; },
  undoLabel: () => undoStack.at(-1)?.label ?? null,
  undoDepth: () => undoStack.length,
};
const msgs: any[] = [];
let id = 0;
const ovr = () => { const r = squadRatings(squad); return `${squad.formation} filled ${r.filled}/11 OVR ${r.overall?.toFixed(1)}`; };

async function turn(user: string, answerAsk: (qs: any[]) => Record<string, string> = (qs) => Object.fromEntries(qs.map((q) => [q.id, q.options[0].label]))) {
  const sm = summarise(squad);
  const state = `${STATE_MARK}\nname: ${sm.name} | formation: ${sm.formation} | filled ${sm.filled}/11 | OVR ${sm.ratings.overall ?? "-"} | out of position ${sm.outOfPosition}\n${sm.slots.join("\n")}\nbench: ${sm.bench.join("; ") || "empty"}\n${missionLine(loadMission())}`;
  msgs.push({ id: `u${id++}`, role: "user", parts: [{ type: "text", text: user }, { type: "text", text: state }] });
  console.log(`\n>>> USER: ${user}`);
  const toolLog: string[] = [];
  let retries = 0;
  for (let round = 0; round < 14; round++) {
    const res = await realFetch(BASE + "/api/chat", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ messages: msgs, squad: snapshotSquad(squad) }), signal: AbortSignal.timeout(280000) });
    const raw = await res.text();
    if (!res.ok) { console.log("HTTP", res.status, raw.slice(0, 200)); return; }
    const parts: Part[] = [];
    const calls = new Map<string, Part>();
    let text = "";
    const flush = () => { if (text) { parts.push({ type: "text", text }); text = ""; } };
    for (const line of raw.split("\n")) {
      if (!line.startsWith("data: ") || line.includes("[DONE]")) continue;
      const e = JSON.parse(line.slice(6));
      if (e.type === "start-step") { flush(); parts.push({ type: "step-start" }); }
      else if (e.type === "text-delta") text += e.delta;
      else if (e.type === "tool-input-available") { flush(); const p = { type: `tool-${e.toolName}`, toolCallId: e.toolCallId, state: "input-available", input: e.input }; parts.push(p); calls.set(e.toolCallId, p); }
      else if (e.type === "tool-output-available") { const p = calls.get(e.toolCallId); if (p) { p.state = "output-available"; p.output = e.output; } }
      else if (e.type === "tool-input-error" || e.type === "error") toolLog.push(`ERR ${(e.errorText ?? "").slice(0, 90)}`);
    }
    flush();
    let pending = 0;
    for (const p of parts) {
      if (!p.type.startsWith("tool-") || p.state === "output-available") continue;
      const name = p.type.slice(5);
      if (!isClientTool(name) && name !== "ask_user") continue;
      pending++;
      let out: any;
      if (name === "ask_user") out = { answers: answerAsk(p.input.questions ?? []) };
      else { try { out = await runClientTool(name as any, p.input, ctl); } catch (er: any) { out = { ok: false, error: String(er.message).slice(0, 200) }; } }
      p.state = "output-available"; p.output = out;
    }
    for (const p of parts) if (p.type.startsWith("tool-")) { const n = p.type.slice(5); const o = p.output; toolLog.push(`${n}${o?.ok === false ? "✗" : ""}${o?.error ? "(" + String(o.error).slice(0, 50) + ")" : ""}`); }
    msgs.push({ id: `a${id++}`, role: "assistant", parts });
    const calledAsk = parts.some((p) => p.type === "tool-ask_user");
    const hadTools = parts.some((p) => p.type.startsWith("tool-"));
    const lastText = parts.filter((p) => p.type === "text").map((p) => p.text).join(" ");
    if (!hadTools && /<tool_call>|<arg_key>/.test(lastText) && retries < 2) { retries++; toolLog.push("(retry nudge)"); msgs.push({ id: `r${id++}`, role: "user", parts: [{ type: "text", text: "[retry] Your last tool call was written as plain text and did not run. Make it again through the tool interface, using only real ids from earlier tool results (never invent ids)." }] }); continue; }
    // The reply announced a next step and stopped: nudge once (unfinishedTurn stops repeats) like the app does.
    if (hadTools && !pending && unfinishedTurn(msgs)) { toolLog.push("(continue nudge)"); msgs.push({ id: `c${id++}`, role: "user", parts: [{ type: "text", text: CONTINUE_TEXT }, { type: "text", text: "" }] }); continue; }
    if (!hadTools || (!pending && !parts.some((p) => p.type.startsWith("tool-") && isClientTool(p.type.slice(5))))) { console.log(`ASSISTANT: ${lastText.replace(/\s+/g, " ").slice(0, 900)}\n  tools: ${toolLog.join(" > ")}\n  squad: ${ovr()}`); return; }
    if (round === 13) console.log("  (round cap)");
    void calledAsk;
  }
  console.log(`  tools: ${toolLog.join(" > ")}\n  squad: ${ovr()}`);
}

const scenarios: Record<string, () => Promise<void>> = {
  async s1() {
    await turn("Build the best XI from Spanish players only, 4-3-3, on the transfer market.");
    await turn("Make the attack faster, keep everything else.");
    await turn("Replace my weakest player with the best Brazilian instead (I know that breaks the Spanish rule, do it just for that slot).");
    await turn("What formation would suit these players best? Switch to it if it raises the OVR.");
    await turn("Hmm, undo the last change.");
    await turn("Remember I never want players over 33, then tell me which of my players are over 33.");
  },
  async s2() {
    await turn("Build me a team.");
    await turn("Actually make it all Premier League players, any formation you like, then explain your choice.");
    await turn("Who is my weakest link and what are my 3 best realistic upgrades? Apply the best one.");
    await turn("Perfect, I'm happy with it. Thanks!");
  },
  async s3() {
    await turn("Build a squad of players born in 1995 or later, on the market, best formation for them.");
    await turn("Now only players under 6 feet tall in midfield, rest unchanged.");
    await turn("Compare my squad's average height before and after if I swap CF for the tallest striker born 1995 or later on the market.");
    await turn("Do it.");
    await turn("Great. Check everything again against my original requirements and tell me if anything violates them.");
  },
  // s5: conflicting and shifting constraints, then a multi-step undo.
  async s5() {
    await turn("Build a 4-4-2 squad of players born in 1992 only, all on the market.");
    await turn("Actually make the two strikers born in the 1990s too, and no Premier League players at all.");
    await turn("Swap my left back for the highest-OVR left back under 25 from any club.");
    await turn("Undo everything since the first build.");
    await turn("What is the squad's overall now compared with before the swap?");
  },
  // s6: ambiguity, an uncommon formation, and a names-only request.
  async s6() {
    await turn("Make me a squad that beats my rival.");
    await turn("Build a 3-5-2 with every player 185cm or taller, on the market, and nobody whose second position is a striker.");
    await turn("Make the goalkeeper the tallest keeper on the market and rename the squad 'Tall Wall'.");
    await turn("Show me only the bench.");
    await turn("Remove the three oldest players and fill those slots with the best under-23s.");
  },
  // s7: external research feeding a constraint, then a follow-up that depends on it.
  async s7() {
    await turn("What big transfers has Real Madrid made recently? Search the web.");
    await turn("Build an XI that only uses players from clubs that signed a new striker in the last year.");
    await turn("Now drop anyone from a club you could not verify from the search results.");
  },
  // s8: remember / forget / contradiction handling.
  async s8() {
    await turn("Remember I only want a 4-2-3-1.");
    await turn("Build the best squad from Brazilian players only.");
    await turn("Forget the formation rule, go 3-4-3 instead.");
    await turn("Also the goalkeeper must be Brazilian but I want no Brazilian players at all.");
    await turn("What rules are active right now?");
  },
};
scenarios.s4 = async () => {
  await turn("From now on I never want players over 30.");
  await turn("Build me the best attacking trio for a 4-3-3 (LW, CF, RW) from Premier League clubs only, rest of the XI can stay empty.");
  await turn("Which of those three is the oldest, and how old?");
  await turn("Now redo the trio from La Liga clubs instead, keeping my earlier rule.");
  await turn("What standing rules have I given you so far?");
};
const which = process.argv[2] ?? "s1";
// `say "prompt" "prompt"...` runs free-form turns in one conversation (pressure-testing arbitrary requests).
if (which === "say") for (const t of process.argv.slice(3)) await turn(t);
else await scenarios[which]();
