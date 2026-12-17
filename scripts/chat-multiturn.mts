// Multi-turn chat harness: drives the real /api/chat loop and runs the builder (client) tools locally against the real API, like useChat does.
// Usage (dev server on :3100, or BASE=https://...):  TSX_TSCONFIG_PATH=tsconfig.json node --require ./tests/setup.cjs --import tsx scripts/chat-multiturn.mts s1|s2|s3
import { runClientTool, snapshotSquad, isClientTool } from "../src/lib/chat/client-tools";
import { summarise } from "../src/lib/chat/client-tools";
import { loadMission, missionLine } from "../src/lib/chat/mission";
import { STATE_MARK } from "../src/lib/chat/history";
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
};
scenarios.s4 = async () => {
  await turn("From now on I never want players over 30.");
  await turn("Build me the best attacking trio for a 4-3-3 (LW, CF, RW) from Premier League clubs only, rest of the XI can stay empty.");
  await turn("Which of those three is the oldest, and how old?");
  await turn("Now redo the trio from La Liga clubs instead, keeping my earlier rule.");
  await turn("What standing rules have I given you so far?");
};
const which = process.argv[2] ?? "s1";
await scenarios[which]();
