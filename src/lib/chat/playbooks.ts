import type { ModelMessage } from "ai";

/**
 * Per-request steering for the tool loop. The system prompt stays a fixed constant (so provider caches hit); what
 * changes with the request goes here, attached to the newest user message: a short playbook for the kind of ask,
 * the progress of any plan the model wrote, and the loop guards that keep a stuck run from burning its step budget.
 */

type Playbook = { id: string; test: RegExp; hint: string };

const PLAYBOOKS: Playbook[] = [
  {
    id: "name-shape",
    test: /\b(starts?|starting|begins?|beginning)\s+with\b|\bfirst letter\b|\binitials?\b|\b(ends?|ending)\s+(in|with)\b|\bnames?\s+(that\s+)?(start|begin|end)|\bshort(est)?\s+names?\b|\blong(est)?\s+names?\b|\bnot named\b/i,
    hint: "NAME SHAPE: q is a CONTAINS search, never use it for 'starts with'. Use nameStarts (display name), firstStarts, lastStarts, nameEnds, nameNot, nameLenMin/Max, and say which name part you matched. For a whole XI: position_coverage once, then optimize_xi with the name filter (a role with no match is reported in diagnosis: loosen that slot with slotRules or pin a player, never loop on searches). To list players, page with page/pageInfo or use facet 'pos'.",
  },
  {
    id: "outside-database",
    test: /\b(bald|beard(ed)?|tattoo(ed|s)?|dreadlocks?|afro|ginger|red[- ]?head|hairstyle|haircut|ponytail|glasses|wears? (a )?(mask|headband)|famous for|nicknamed?|nickname|wife|girlfriend|married|religion|muslim|christian|vegan|real[- ]life (club|team)|plays? for .* (now|today|in real life)|transfer(red)?|signed for|on loan|world cup (winner|winning)|ballon d.?or|captain(s|ed)?|manager|coach|injur(ed|y)|retired in|born in the city|hometown)\b/i,
    hint: "NOT IN THE DATABASE: cards hold no appearance, family, honours, real transfers or biography. Do NOT filter by guesswork. Plan: web_search once or twice (it returns playersInDatabase, names already linked to cards), web_read one good page with focus words if the excerpts are thin, then verify the shortlist with find_players or get_players and answer with only players the sources actually support. Say plainly which part is web-sourced and cite URLs. Search the real world, not the game ('famous bald footballers list', not 'bald DLS players'): DLS cards are real players. Stop after at most 3 web calls; if the sources do not settle it, say so.",
  },
  {
    id: "own-players",
    test: /\b(my|these|current|listed|existing)\s+(\w+\s+)?(players|squad|team|xi|line-?up)\b[^]*\b(formations?|ratt?ing|ovr|arrange|optimi[sz]e)\b|\b(formations?|max(imi[sz]e)?)\b[^]*\b(my|these|current|listed|existing)\s+(\w+\s+)?(players|squad|team|xi)\b/i,
    hint: "OWN PLAYERS: unless they ask for new signings, call optimize_xi ONCE with fromSquad:true (priority 'rating' for a rating goal) and every formation, then apply_lineup. It overrides any hint to search the database.",
  },
  {
    id: "best-xi",
    test: /\b(xi|team|squad|line-?up|eleven)\b(?=[^]*\b(best|strong(est)?|highest|top|max(imum|imi[sz]e)?|optimal|optimi[sz]e[ds]?|dream|ultimate|perfect|fastest|quickest|tallest|as (good|strong|fast) as possible|clinical|tall|fast)\b)|\b(best|strongest|highest|max|optimal|dream|ultimate|perfect)\b[^.?!]{0,50}\b(xi|team|squad|line-?up|eleven)\b|\b(any|every|all|which|best) formations?\b/i,
    hint: "WHOLE XI: call optimize_xi ONCE with every formation (omit formations unless they named some), then apply_lineup with its apply object. Express their limits as parameters: country/team/age/market filters, maxFit (natural/secondary/adapted), maxPerTeam or maxPerCountry for 'one per club/country', mustInclude / exclude for named players, emphasis for 'tall defenders', 'strong attack', 'creative midfield', speedWeight for pace. Per-position needs go in slotRules (e.g. CBs over 188 cm, one pinned star, a looser fit for one role); to change only some slots use onlySlots. Report avgOvr, the formation ranking (allFormations), fit mix and what any rule cost.",
  },
  {
    id: "caps",
    test: /\b(one|1|two|2|three|3|max(imum)?\s+\d)\s+(players?\s+)?(per|from\s+each|from\s+(a\s+)?different|from\s+the\s+same)\s+(club|team|country|nation)|\b(different|unique|distinct|separate)\s+(club|team|countr(y|ies)|nation)s?\b/i,
    hint: "CAPS: optimize_xi enforces 'one per club / per country' exactly with maxPerTeam / maxPerCountry. Cards with no club ('Free Agent') are not counted as one club: tell the user how many of the XI have no club.",
  },
  {
    id: "compare-options",
    test: /\b(compare|versus|vs\.?|which (is|would be) better|alternatives?|what\b[^.?!]{0,30}\bcosts?|trade-?offs?|with and without|pros and cons|unrestricted|without (the|that|this) rule)\b/i,
    hint: "COMPARE: for 'which option is better' or 'what does the rule cost' on XIs call what_if ONCE (never optimize_xi twice) with 2-5 labelled strategies (each takes optimize_xi inputs) instead of several optimize_xi calls; report each option's avgOvr and what each rule costs against the best, then apply only the chosen one.",
  },
  {
    id: "analytics",
    test: /\bhow many\b|\bcount (of )?(the )?players\b|\baverage (ovr|age|height|pace|speed|rating)\b|\bwhich (country|nation|club|team|position|card)\b[^.?!]{0,40}\b(most|best|fastest|oldest|youngest|tallest|deepest)\b|\b(breakdown|distribution|per position|by (club|country|position))\b/i,
    hint: "ANALYTICS: use analyze_players (groupBy pos, team, country, card, foot, birthYear or ovr, optional stat average) with the user's filters instead of paging through search_players. Give counts and the best card per group.",
  },
  {
    id: "history",
    test: /\b(last (year|version|update)|previous version|upgraded|downgraded|buffed|nerfed|got better|got worse|progress(ed|ion)?|declin(e|ed)|improv(ed|ement) since|new cards?|latest (version|update|cards?)|what'?s new)\b/i,
    hint: "HISTORY: player_history (one card across versions) and version_movers (biggest upgrades, downgrades or new cards in a version) read the real version data. Do not use web_search for this.",
  },
  {
    id: "similar",
    test: /\b(similar to|players? like|alternatives? (to|for)|replacement for|replace\b[^.?!]{0,30}\bwith someone|cheaper (version|option)|same (style|profile) as)\b/i,
    hint: "SIMILAR: similar_players finds cards with the same position, OVR and stat shape; narrow them with search_players filters (age, club, market) or compare with get_players. Answer with the list; this is a lookup, so do not build a squad or ask a question.",
  },
  {
    id: "stat-style",
    test: /\b(dribbl(er|ers|ing)|playmaker|creative|engine|workhorse|target man|poacher|sweeper|ball[- ]playing|stopper|anchor|wall|powerful|athletic|technical)\b/i,
    hint: "PLAYSTYLE: translate the style into stats and say so: use mix (weighted stat sort, e.g. 'con:1,acc:1,spe:0.5' for dribblers, 'pas:1,con:1' for playmakers, 'sta:1,tac:1' for engines, 'str:1,tac:1' for stoppers) and minStats / maxStats. For a whole XI pass emphasis to optimize_xi instead.",
  },
];

/** Requests with many moving parts get a plan first: several limits, or a long message. */
function wantsPlan(text: string) {
  const limits = [/\bonly\b/i, /\bno\b|\bnever\b|\bwithout\b/i, /\bunder\b|\bover\b|\bat least\b|\bat most\b/i, /\bborn\b|\bage[ds]?\b/i, /\b(club|team|country|nation)s?\b/i, /\bmarket\b/i, /\bformation\b|\d-\d-\d/i, /\b(fast|speed|pace|ovr|tall|height)\b/i, /\bthen\b|\band then\b|\bafter that\b/i, /\bcompare\b|\bversus\b/i].filter((r) => r.test(text)).length;
  return text.length > 240 || limits >= 4;
}

export function playbookHint(typed: string): string | null {
  const t = typed.trim();
  if (!t) return null;
  const hits = PLAYBOOKS.filter((p) => p.test.test(t)).slice(0, 3);
  const lines = hits.map((p) => p.hint);
  if (wantsPlan(t) && !hits.some((p) => p.id === "outside-database")) lines.push("PLAN FIRST: this ask has several moving parts. Call plan_task once (goal, intent, ordered steps with tools, every constraint, the risks), fix any warning it raises, then execute the steps in order keeping every constraint.");
  return lines.length ? `[request playbook, from the server. Not written by the user]\n${lines.join("\n")}` : null;
}

type CallPart = { type: "tool-call"; toolName: string; input: unknown };
const callsSinceUser = (messages: ModelMessage[]): CallPart[] => {
  const i = messages.map((m) => m.role).lastIndexOf("user");
  return messages.slice(i + 1).flatMap((m) => (m.role === "assistant" && Array.isArray(m.content) ? (m.content.filter((p) => p.type === "tool-call") as unknown as CallPart[]) : []));
};

/** What is left of the plan the model wrote this turn: steps that name a tool are ticked off as that tool is called, in order. */
export function planProgress(messages: ModelMessage[]): string | null {
  const calls = callsSinceUser(messages);
  const planCall = [...calls].reverse().find((c) => c.toolName === "plan_task");
  if (!planCall) return null;
  const steps = ((planCall.input as { steps?: { do: string; tool?: string }[] } | undefined)?.steps ?? []).map((s, i) => ({ ...s, n: i + 1 }));
  if (!steps.length) return null;
  const after = calls.slice(calls.indexOf(planCall) + 1).map((c) => c.toolName);
  let cursor = 0;
  const done = new Set<number>();
  for (const name of after) {
    const k = steps.findIndex((s, i) => i >= cursor && s.tool === name);
    if (k >= 0) {
      done.add(steps[k].n);
      cursor = k + 1;
    }
  }
  const left = steps.filter((s) => !done.has(s.n));
  if (!left.length) return "[plan progress] every planned step has been called. Check the result against the constraints, then answer.";
  return `[plan progress] done: ${done.size ? [...done].join(", ") : "none"}. Still to do, in order: ${left.map((s) => `${s.n}. ${s.do}${s.tool ? ` (${s.tool})` : ""}`).join("; ")}. Do the next one now; do not stop at a plan.`;
}

/** True when the run is spinning: one tool called over and over, or two tools alternating without progress. */
export function isChurning(messages: ModelMessage[]): boolean {
  const names = callsSinceUser(messages).map((c) => c.toolName);
  if (names.length < 8) return false;
  // Edits that legitimately repeat (one call per slot) and the user-facing questions do not count.
  const real = names.filter((n) => !["swap_slot", "update_mission", "ask_user", "apply_lineup"].includes(n));
  const counts = new Map<string, number>();
  for (const n of real) counts.set(n, (counts.get(n) ?? 0) + 1);
  if ([...counts.values()].some((c) => c >= 10)) return true;
  const last = real.slice(-8);
  return last.length === 8 && new Set(last).size <= 2 && real.length >= 12;
}

/** Appends hidden steering text to the newest user message for this request only (not stored in the conversation). */
export function withHint(messages: ModelMessage[], hint: string | null): ModelMessage[] {
  if (!hint) return messages;
  const i = messages.map((m) => m.role).lastIndexOf("user");
  if (i < 0) return messages;
  const m = messages[i];
  const content = typeof m.content === "string" ? [{ type: "text" as const, text: m.content }] : [...(m.content as { type: "text"; text: string }[])];
  return messages.map((x, k) => (k === i ? ({ ...m, content: [...content, { type: "text" as const, text: hint }] } as ModelMessage) : x));
}
