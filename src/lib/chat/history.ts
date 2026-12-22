import type { UIMessage } from "ai";
import { estimateTokens } from "./context";

/** Conversation limits. What is sent stays small, so a long chat stays cheap and fast. What the user sees is kept far longer. */
export const SEND_LIMIT = 40; // messages sent to the model per request
export const STORE_LIMIT = 300; // messages kept on this device
export const STORAGE_KEY = "dls:ai-chat:v1";

type AnyPart = UIMessage["parts"][number] & Record<string, unknown>;
const isTool = (p: AnyPart) => typeof p.type === "string" && (p.type.startsWith("tool-") || p.type === "dynamic-tool");

/** Drop the oldest messages but always start on a user message, so tool calls are never cut off from their question. */
export function boundHistory(messages: UIMessage[], limit: number): UIMessage[] {
  if (messages.length <= limit) return messages;
  let i = messages.length - limit;
  while (i < messages.length && messages[i].role !== "user") i++;
  return i < messages.length ? messages.slice(i) : messages.slice(-1);
}

/** Shrink bulky tool results in finished turns (long player lists) so old turns cost few tokens. */
export function slimMessages(messages: UIMessage[], keepFull = 1): UIMessage[] {
  const lastUser = messages.map((m) => m.role).lastIndexOf("user");
  const cutoff = keepFull === 0 ? messages.length : lastUser;
  return messages.map((m, idx) => {
    if (idx >= cutoff || m.role !== "assistant") return m;
    return {
      ...m,
      parts: m.parts.map((part) => {
        const p = part as AnyPart;
        if (!isTool(p) || p.state !== "output-available") return part;
        const out = p.output as Record<string, unknown> | undefined;
        if (!out || typeof out !== "object") return part;
        const next: Record<string, unknown> = { ...out };
        if (Array.isArray(next.players) && next.players.length > 6) next.players = next.players.slice(0, 6);
        if (Array.isArray(next.candidates) && next.candidates.length > 6) next.candidates = next.candidates.slice(0, 6);
        if (Array.isArray(next.slots) && JSON.stringify(next.slots).length > 3000) delete next.slots;
        return { ...p, output: next } as UIMessage["parts"][number];
      }),
    };
  });
}

/** Repair a conversation: nothing may stay "streaming" or waiting on a tool that will never answer. `keepAsk` leaves a question at the very end open. */
export function sanitizeStored(messages: unknown, keepAsk = false): UIMessage[] {
  if (!Array.isArray(messages)) return [];
  const out: UIMessage[] = [];
  for (const raw of messages) {
    if (!raw || typeof raw !== "object") continue;
    const m = raw as UIMessage;
    if (!["user", "assistant"].includes(m.role) || !Array.isArray(m.parts) || typeof m.id !== "string") continue;
    const parts = m.parts
      .map((part) => {
        const p = part as AnyPart;
        if (isTool(p) && (p.state === "input-streaming" || p.state === "input-available") && !(keepAsk && p.type === "tool-ask_user" && p.state === "input-available" && raw === messages[messages.length - 1])) {
          return { ...p, state: "output-error", errorText: "Interrupted before it finished.", input: p.input ?? {} } as UIMessage["parts"][number];
        }
        if ((p.type === "text" || p.type === "reasoning") && p.state === "streaming") return { ...p, state: "done" } as UIMessage["parts"][number];
        return part;
      })
      .filter((part) => !(part.type === "text" && m.role === "assistant" && !(part as { text: string }).text));
    if (parts.length) out.push({ ...m, parts });
  }
  return out;
}

export function loadChat(): UIMessage[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const d = JSON.parse(raw) as { v?: number; messages?: unknown };
    return d.v === 1 ? sanitizeStored(d.messages, true) : [];
  } catch {
    return [];
  }
}

// ---- rewind and edit: each sent message keeps the squad as it was just before it ----------------------------------

export const SQUADS_KEY = "dls:ai-chat-squads:v1";
const SQUADS_LIMIT = 150; // one per sent message, so Rewind works as far back as the saved chat goes

/** The conversation before the message with this id, or null when there is no such message. */
export function truncateBefore(messages: UIMessage[], id: string): UIMessage[] | null {
  const i = messages.findIndex((m) => m.id === id);
  return i >= 0 ? messages.slice(0, i) : null;
}

/** Keeps only the newest snapshots, so storage and memory stay small. */
export function trimSnapshots<T>(snaps: Record<string, T>, limit = SQUADS_LIMIT): Record<string, T> {
  return Object.fromEntries(Object.keys(snaps).slice(-limit).map((k) => [k, snaps[k]]));
}

export function loadSquadSnapshots<T>(): Record<string, T> {
  try {
    const d: unknown = JSON.parse(localStorage.getItem(SQUADS_KEY) || "{}");
    return d && typeof d === "object" && !Array.isArray(d) ? (d as Record<string, T>) : {};
  } catch {
    return {};
  }
}

export function saveSquadSnapshots<T>(snaps: Record<string, T>) {
  try {
    if (!Object.keys(snaps).length) return localStorage.removeItem(SQUADS_KEY);
    localStorage.setItem(SQUADS_KEY, JSON.stringify(trimSnapshots(snaps)));
  } catch {
    // Storage full or blocked: rewind still works for this visit.
  }
}

export function saveChat(messages: UIMessage[]) {
  // When storage is full, keep the newest part that fits instead of leaving an out-of-date copy behind.
  for (let limit = STORE_LIMIT; limit >= 10; limit = Math.floor(limit / 2)) {
    try {
      if (!messages.length) return localStorage.removeItem(STORAGE_KEY);
      const trimmed = slimMessages(boundHistory(messages, limit), 0);
      return localStorage.setItem(STORAGE_KEY, JSON.stringify({ v: 1, savedAt: Date.now(), messages: trimmed }));
    } catch {
      // Full or blocked: try a shorter history. The conversation still works for this visit either way.
    }
  }
}

/**
 * A reply that broke off after doing something, ready to be continued: cut back to its last tool call, so half a sentence is
 * not repeated, with any call that never finished marked as interrupted. Null when nothing was done and it can simply start over.
 */
export function resumePoint(messages: UIMessage[]): UIMessage[] | null {
  const last = messages.at(-1);
  if (last?.role !== "assistant" || !last.parts.some((p) => isTool(p as AnyPart) && (p as AnyPart).state === "output-available")) return null;
  const end = last.parts.findLastIndex((p) => isTool(p as AnyPart));
  return sanitizeStored([...messages.slice(0, -1), { ...last, parts: last.parts.slice(0, end + 1) }]);
}

/** How many tool calls happened since the user's last message. */
export function toolCallsThisTurn(messages: UIMessage[]): number {
  const lastUser = messages.map((m) => m.role).lastIndexOf("user");
  return messages.slice(lastUser + 1).reduce((n, m) => n + m.parts.filter((p) => isTool(p as AnyPart)).length, 0);
}

// ---- conversation compaction ---------------------------------------------------------------------------------------

export const STATE_MARK = "[builder state]";
export const SUMMARY_MARK = "[conversation summary]";
/** Hidden nudge sent when a turn ended with tool-call markup written as plain text (the call never ran). */
export const RETRY_MARK = "[retry]";
/** Hidden nudge sent when a turn stopped with a plan instead of finishing it. */
export const CONTINUE_MARK = "[continue]";
export const CONTINUE_TEXT = `${CONTINUE_MARK} You stopped before finishing. If the request still needs changes, make them now with the tools, then give the final answer. If it is finished, reply with the final answer only and no tool calls.`;
/** Messages the app sends to the model on its own, not typed by the user. */
export const hiddenUserText = (t: string) => [STATE_MARK, SUMMARY_MARK, RETRY_MARK, CONTINUE_MARK, STEER_READONLY_MARK].some((h) => t.startsWith(h));
/** Where the last message the user typed is. Messages the app sent on its own (nudges) do not count. -1 when there is none. */
export const lastTypedIndex = (messages: UIMessage[]) => messages.findLastIndex((m) => m.role === "user" && m.parts.some((p) => p.type === "text" && !hiddenUserText(p.text)));
/** True while the last message is a question the user has not answered. */
export const isAsking = (messages: UIMessage[]) => {
  const last = messages.at(-1);
  return last?.role === "assistant" && last.parts.some((p) => p.type === "tool-ask_user" && (p as { state?: string }).state === "input-available");
};
/** True when a reply ends on a step it announced but did not take ("Let me check the bench.", "Here is the summary:"). */
export function looksUnfinished(text: string): boolean {
  const t = text.replace(/\s+/g, " ").trim().slice(-240);
  if (!t) return false;
  return /:$|(\.\.\.|…)$/.test(t) || /\b(let me|let's|i'll now|i will now|now i'll|next i'll|next, i'll|i need to (check|verify|find|search|look))\b[^.!?:]*[.!?:]?$/i.test(t);
}
/** Hidden part added to a steer that tells the assistant to stop acting: answer in text only this turn. */
export const STEER_READONLY_MARK = "[steer-readonly]";
export const STEER_READONLY_TEXT = `${STEER_READONLY_MARK} The user steered you to stop acting. Answer in text only: make no builder changes this turn.`;
/** True when a steer reads as "stop / only tell me / don't change" rather than a new instruction to act. */
export const isReadonlySteer = (t: string) => {
  const x = t.trim().replace(/[’]/g, "'");
  if (/\b(just|only) (tell|say|answer|explain|show)\b/i.test(x)) return true;
  // "Don't change the keeper, swap the left back" still asks for a change.
  if (/\b(swap|replace|add|remove|use|sign|pick|put|move|make|switch|try|instead|build me|fill|change|get|find|upgrade|improve|bring|go back)\b/i.test(x.replace(/\b(don't|do not|never|without|stop)\s+\w+/gi, ""))) return false;
  return /^\W*(please\s+)?stop(\W+(it|now|there|here|please|that|building|changing|things))*\W*$/i.test(x)
    || /\b((just|only) (tell|say|give|show|answer|explain)|(don't|do not|stop) (change|changing|touch|edit|editing|apply|build|building|do)|no (more )?changes?|without changing|keep (it|the squad|everything|the best))\b/i.test(x);
};
/** True when no tool is mid-flight, so the run can be stopped without leaving a call with no result. */
export function safeToSteer(messages: UIMessage[]): boolean {
  const last = messages.at(-1);
  if (!last || last.role !== "assistant") return true;
  return !last.parts.some((p) => p.type.startsWith("tool-") && ["input-available", "input-streaming"].includes((p as { state?: string }).state ?? ""));
}
/** True when this user turn ended on an unfinished reply, after tools ran, and we have not nudged it yet. */
export function unfinishedTurn(messages: UIMessage[]): boolean {
  const i = lastTypedIndex(messages);
  if (i < 0 || isAsking(messages) || messages.slice(i + 1).some((m) => m.role === "user")) return false;
  const last = messages.at(-1);
  if (!last || last.role !== "assistant" || !toolCallsThisTurn(messages)) return false;
  return looksUnfinished(last.parts.map((p) => (p.type === "text" ? (p as { text: string }).text : "")).join(" "));
}
/** True when the assistant's last text leaked tool-call markup instead of making a real call. */
export const leakedToolCall = (m: UIMessage | undefined) => !!m && m.role === "assistant" && /<tool_call>|<arg_key>/.test(m.parts.filter((p) => p.type === "text").map((p) => (p as { text: string }).text).slice(-1)[0] ?? "");
const COMPACT_ABOVE = 6500; // estimated tokens that trigger compaction
const KEEP_TURNS = 3; // most recent user turns stay verbatim
const SUMMARY_CHARS = 2600;

const clip = (s: string, n: number) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);
const textOf = (m: UIMessage) => m.parts.map((p) => (p.type === "text" && !hiddenUserText(p.text) ? p.text : "")).join(" ").trim();

function factsFromTool(p: AnyPart): string | null {
  const name = String(p.type).replace(/^tool-/, "");
  const input = (p.input ?? {}) as Record<string, unknown>;
  const out = (p.output ?? {}) as Record<string, unknown>;
  if (p.state === "output-error") return `${name} failed`;
  switch (name) {
    case "search_players":
      return `searched (${Array.isArray(out.applied) ? (out.applied as string[]).filter((a) => !a.startsWith("sorted") && !a.startsWith("excluding")).join("; ") : "filters"}) -> ${out.total ?? "?"} matches`;
    case "ask_user": {
      const a = (out.answers ?? {}) as Record<string, unknown>;
      const qs = (input.questions as { id: string; question: string }[] | undefined) ?? [];
      return out.skipped ? "asked the user a question (skipped)" : `asked: ${qs.map((q) => `${clip(q.question, 70)} => ${JSON.stringify(a[q.id] ?? "no answer")}`).join(" | ")}`;
    }
    case "update_mission":
      return `mission set: ${clip(String(input.goal ?? ""), 120)} [${input.status}]`;
    case "apply_lineup": case "set_formation": case "autofill_squad": case "remove_players": case "clear_squad": case "undo_change": case "swap_slot": case "rename_squad": {
      const sq = out.squad as { formation?: string; filled?: number; ratings?: { overall?: number } } | undefined;
      return `${name}${sq ? ` -> ${sq.formation}, ${sq.filled}/11 filled, OVR ${sq.ratings?.overall ?? "?"}` : ""}`;
    }
    case "get_formation": return `read formation ${input.name}`;
    default: return name;
  }
}

/** Is the conversation big enough to compact? */
export const needsCompaction = (messages: UIMessage[]) => messages.filter((m) => m.role === "user").length > KEEP_TURNS + 1 && estimateTokens(messages) > COMPACT_ABOVE;

/**
 * Rolling compaction: everything before the last few user turns becomes one deterministic summary, folded into
 * the first kept user message. The user's goals, tool facts, answers and squad changes survive; verbose results do not.
 */
export function compactConversation(messages: UIMessage[]): UIMessage[] {
  const userIdx = messages.map((m, i) => (m.role === "user" ? i : -1)).filter((i) => i >= 0);
  if (userIdx.length <= KEEP_TURNS) return messages;
  const cut = userIdx[userIdx.length - KEEP_TURNS];
  const old = messages.slice(0, cut);
  const lines: string[] = [];
  for (const m of old) {
    for (const part of m.parts) {
      if (part.type === "text" && part.text.startsWith(SUMMARY_MARK)) lines.push(...part.text.slice(SUMMARY_MARK.length).split("\n").map((l) => l.trim()).filter(Boolean));
    }
    if (m.role === "user") {
      const t = textOf(m);
      if (t) lines.push(`User: ${clip(t, 200)}`);
    } else {
      const facts = m.parts.filter((p) => isTool(p as AnyPart)).map((p) => factsFromTool(p as AnyPart)).filter((f): f is string => !!f);
      if (facts.length) lines.push(`Did: ${clip(facts.join("; "), 360)}`);
      const t = textOf(m);
      if (t) lines.push(`Assistant: ${clip(t, 200)}`);
    }
  }
  // Keep the most recent facts if the summary is too long.
  let body = lines.join("\n");
  while (body.length > SUMMARY_CHARS && lines.length > 6) {
    lines.splice(0, 1);
    body = lines.join("\n");
  }
  const rest = messages.slice(cut);
  const first = rest[0];
  const summaryPart = { type: "text" as const, text: `${SUMMARY_MARK}\nEarlier in this conversation (compacted):\n${body}` };
  return [{ ...first, parts: [summaryPart, ...first.parts.filter((p) => !(p.type === "text" && p.text.startsWith(SUMMARY_MARK)))] }, ...rest.slice(1)];
}

/**
 * What the model is sent. The screen and the device keep the whole conversation; this compacts a copy of it, at the same
 * points every time (before each new user message), so later requests only append and a provider's prompt cache keeps hitting.
 */
export function modelHistory(messages: UIMessage[]): UIMessage[] {
  let out: UIMessage[] = [];
  for (const m of messages) {
    if (m.role === "user" && needsCompaction(out)) out = compactConversation(out);
    out.push(m);
  }
  return out;
}

/** True when a tool call was left without a result, e.g. after a dropped connection. A question counts only once the chat has moved past it. */
export const hasStuckTool = (messages: UIMessage[]) =>
  messages.some((m, i) => m.role === "assistant" && m.parts.some((p) => isTool(p as AnyPart) && ((p as AnyPart).state === "input-available" || (p as AnyPart).state === "input-streaming") && !((p as AnyPart).type === "tool-ask_user" && (p as AnyPart).state === "input-available" && i === messages.length - 1)));
