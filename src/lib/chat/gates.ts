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


/** Reads that look things up without changing anything or solving anything. */
const LOOKUPS = new Set(["search_players", "suggest_for_slot", "find_players", "get_players", "analyze_players", "lookup_names", "list_teams", "similar_players", "plan_lineup", "rank_formations", "get_squad", "web_search", "web_read"]);
/** Calls that move the work forward: they solve, edit the squad, or ask the user. */
const PROGRESS = new Set(["optimize_xi", "what_if", "build_squad", "apply_lineup", "swap_slot", "set_formation", "remove_players", "autofill_squad", "clear_squad", "undo_change", "ask_user", "update_mission", "position_coverage"]);
export const STALL_HINT_AT = 5;
export const STALL_STOP_AT = 9;

/**
 * How long the run has only been looking things up. Counts lookups since the last call that moved the work on (a solve,
 * an edit, a question, the coverage view) and whether the last few searches kept returning the very same total, which is
 * the signature of a model hunting for a candidate its filters can never produce.
 */
export function searchStall(messages: ModelMessage[]): { lookups: number; sameTotal: boolean } {
  const i = messages.map((m) => m.role).lastIndexOf("user");
  const parts = messages.slice(i + 1).flatMap((m) => (m.role === "tool" && Array.isArray(m.content) ? m.content.filter((p) => p.type === "tool-result") : []));
  let lookups = 0;
  const totals: number[] = [];
  for (const p of parts) {
    if (PROGRESS.has(p.toolName)) {
      lookups = 0;
      totals.length = 0;
    } else if (LOOKUPS.has(p.toolName)) {
      lookups++;
      const t = /"total":(\d+)/.exec(JSON.stringify(p.output))?.[1];
      if (p.toolName === "search_players" && t) totals.push(Number(t));
    }
  }
  const last = totals.slice(-3);
  return { lookups, sameTotal: last.length === 3 && last.every((t) => t === last[0]) };
}

/** The steering line for a stalled run, or null while it is still making progress. */
export function stallHint(st: { lookups: number; sameTotal: boolean }): string | null {
  if (st.lookups < STALL_HINT_AT && !(st.sameTotal && st.lookups >= 3)) return null;
  return `[stall guard, from the server] ${st.lookups} lookups in a row with nothing solved or changed${st.sameTotal ? ", and the last searches all returned the same total (your filters are not narrowing what you think)" : ""}. STOP searching position by position. Call position_coverage ONCE with the user's filters to see which positions have players, then optimize_xi with slotRules (per-slot filters, maxFit, pin) or onlySlots/keepSlots, or tell the user plainly which role cannot be filled and why. Do not repeat a search you have already run.`;
}
