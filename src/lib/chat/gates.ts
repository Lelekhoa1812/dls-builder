import type { ModelMessage } from "ai";

/** Per-request tool gates: which tools the model may call this step, decided from what already happened in the request. */

/** Where the whole-XI plan stands this turn: a solve (optimize_xi or what_if) landed, then apply_lineup applied it. A new solve after an apply starts over. */
export function xiPhase(messages: ModelMessage[]): { phase: "optimized" | "applied" | null; solves: number } {
  const lastUser = messages.map((m) => m.role).lastIndexOf("user");
  const results = messages.slice(lastUser + 1).flatMap((m) => (m.role === "tool" && Array.isArray(m.content) ? m.content.filter((p) => p.type === "tool-result") : []));
  let phase: "optimized" | "applied" | null = null;
  let solves = 0;
  for (const p of results) {
    if ((p.toolName === "optimize_xi" || p.toolName === "what_if") && JSON.stringify(p.output).includes('"apply":{')) {
      phase = "optimized";
      solves++;
    } else if (p.toolName === "apply_lineup" && phase === "optimized" && JSON.stringify(p.output).includes('"ok":true')) phase = "applied";
  }
  return { phase, solves };
}

export const SOLVE_TOOLS = ["optimize_xi", "what_if"];
/** At most this many solves per request; after that the model may only apply what it has. */
export const MAX_SOLVES = 4;
/** Builder edits and questions: withheld when the user only asked to see or find something. */
export const EDIT_TOOLS = ["apply_lineup", "set_formation", "remove_players", "clear_squad", "autofill_squad", "rename_squad", "undo_change", "swap_slot", "build_squad", "ask_user"];
export const MAX_WEB_PER_REQUEST = 4;

/** A question or lookup ("show me", "who is", "find", "how many") with nothing in it that asks for a change to the squad. */
export function isReadOnlyAsk(t: string) {
  const x = t.trim();
  if (!x || x.length > 400) return false;
  if (/\b(build|make|fill|add|put|place|swap|switch|replace|apply|set|create|pick|choose|change|remove|clear|undo|revert|rename|upgrade|improve|fix|use|autofill|optimi[sz]e|rebuild|drop|bench|start|play)\b|\b(xi|squad|team|line-?up|formation)\b/i.test(x)) return false;
  return /^\W*(show|find|list|who|whos|who's|which|what|what's|how many|how much|how old|how tall|name|give me (a )?(list|the)|tell me|is |are |does |do |compare|search|look up|any |(the )?(top|best|fastest|slowest|tallest|shortest|youngest|oldest|highest|lowest|strongest) |(\\d+ )?(players?|cards?|forwards?|strikers?|wingers?|defenders?|midfielders?|keepers?|goalkeepers?|cbs?|lbs?|rbs?|cms?|dms?|ams?|lws?|rws?|cfs?) )/i.test(x);
}

export function webCallsThisTurn(messages: ModelMessage[]) {
  const i = messages.map((m) => m.role).lastIndexOf("user");
  return messages.slice(i + 1).flatMap((m) => (m.role === "assistant" && Array.isArray(m.content) ? m.content.filter((p) => p.type === "tool-call" && (p.toolName === "web_search" || p.toolName === "web_read")) : [])).length;
}

