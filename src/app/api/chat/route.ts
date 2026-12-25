import { recordRun } from "@/lib/server/runs";
import { ToolLoopAgent, type ModelMessage, createAgentUIStreamResponse, isStepCount, validateUIMessages, type UIMessage } from "ai";
import { z } from "zod";
import { FORMATION_NAMES } from "@/lib/dls/formations";
import { INSTRUCTIONS } from "@/lib/chat/prompt";
import { trimToolResults } from "@/lib/chat/context";
import { STEER_READONLY_MARK, hiddenUserText, lastTypedIndex } from "@/lib/chat/history";
import { chatConfigured, getChatModel } from "@/lib/chat/model";
import { squadSnapshotSchema } from "@/lib/chat/schemas";
import { clientToolDefs, createServerTools, hydrateSquad, newToolContext, type ToolContext } from "@/lib/chat/server-tools";
import { isChurning, planProgress, playbookHint, withHint } from "@/lib/chat/playbooks";
import { EDIT_TOOLS, MAX_SOLVES, MAX_WEB_PER_REQUEST, SOLVE_TOOLS, STALL_STOP_AT, isReadOnlyAsk, searchStall, stallHint, webCallsThisTurn, xiPhase } from "@/lib/chat/gates";
import { aboutOwnPlayers, namesSpeedAndOvr, wantsMaxRating } from "@/lib/chat/optimize";
import { clientFingerprint, limit } from "@/lib/server/ratelimit";

export const maxDuration = 300;

/** Hard bounds on one conversation, enforced here so a stuck client or model can never run away. */
const MAX_MESSAGES = 200;
const MAX_TEXT = 2000;
/** The app's own hidden parts (squad state, mission, summary) are longer than anything typed. */
const MAX_HIDDEN_TEXT = 8000;
/** The whole request. A long turn full of player lists stays well under this. */
const MAX_BODY = 800_000;
const MAX_STEPS_PER_REQUEST = 60;
const MAX_TOOL_PARTS_PER_TURN = 200;
/** Stop starting new tool steps this long into a request so the answer still streams before the platform limit. */
const SOFT_DEADLINE_MS = 255_000;

const bodySchema = z.object({
  messages: z.array(z.unknown()).min(1).max(MAX_MESSAGES),
  squad: squadSnapshotSchema.optional(),
});

const json = (error: string, status: number, code: string) => Response.json({ error, code }, { status });

export async function POST(req: Request) {
  if (!chatConfigured()) return json("The assistant isn't configured on this server yet.", 503, "not_configured");
  const fp = await clientFingerprint(req);
  const rl = await limit("chat", fp.ip, 90);
  if (!rl.success) return json("You're sending messages very quickly. Give it a moment and try again.", 429, "rate_limited");
  // One message can take several requests while tools run, so this is far above normal use. It bounds what one visitor can spend.
  if (!(await limit("chat-day", fp.ip, 1500, "1 d")).success) return json("You've reached today's limit for the assistant. It resets within a day.", 429, "daily_limit");

  const raw = await req.text().catch(() => "");
  if (raw.length > MAX_BODY) return json("This chat has grown too long. Start a new chat to continue.", 413, "too_large");
  let body: unknown = null;
  try {
    body = JSON.parse(raw);
  } catch {}
  const parsed = bodySchema.safeParse(body);
  if (!parsed.success) return json("That request wasn't valid.", 400, "bad_request");

  const squadState = await hydrateSquad(parsed.data.squad).catch(() => null);

  const toolCtx: ToolContext = newToolContext(squadState);
  const serverTools = createServerTools(toolCtx);
  const tools = { ...serverTools, ...clientToolDefs };

  let messages: UIMessage[];
  try {
    messages = await validateUIMessages({ messages: parsed.data.messages, tools });
  } catch {
    return json("This conversation could not be read. Start a new chat to continue.", 400, "bad_history");
  }

  // A leaked "<tool_call>" in an earlier reply teaches the model to repeat the mistake: scrub it (and think tags) from history.
  const LEAK = /<think>[\s\S]*?(<\/think>|$)|<\/?think>|<tool_call>[\s\S]*?(<\/tool_call>|$)|<\/?(arg_key|arg_value|tool_call)>/g;
  messages = messages.map((m) =>
    m.role !== "assistant"
      ? m
      : { ...m, parts: m.parts.map((p) => (p.type === "text" && LEAK.test(p.text) ? { ...p, text: p.text.replace(LEAK, "").trim() || "(tool call)" } : p)) },
  );

  const lastUserIdx = messages.map((m) => m.role).lastIndexOf("user");
  const lastUser = messages[lastUserIdx];
  if (!lastUser) return json("No message to answer.", 400, "bad_request");
  // A steer that says stop / just tell me: no builder edits this turn, text only.
  // After an automatic nudge the request is still the one the user typed, with the same limits on what it may change.
  const typedIdx = lastTypedIndex(messages);
  const asked = typedIdx >= 0 ? messages[typedIdx] : lastUser;
  const nudged = asked !== lastUser;
  const steerReadonly = asked.parts.some((p) => p.type === "text" && p.text.startsWith(STEER_READONLY_MARK));
  // The client appends a hidden builder-state block to every user message; what the user actually typed excludes it.
  const typedText = (m: UIMessage) => m.parts.map((p) => (p.type === "text" && !hiddenUserText(p.text) ? p.text : "")).join(" ").trim();
  const typed = typedText(asked);
  const users = messages.filter((m) => m.role === "user");
  if (users.some((m) => m.parts.some((p) => p.type === "text" && hiddenUserText(p.text) && p.text.length > MAX_HIDDEN_TEXT))) return json("That request wasn't valid.", 400, "bad_request");
  if (users.some((m) => typedText(m).length > MAX_TEXT)) return json(`Messages are limited to ${MAX_TEXT} characters.`, 413, "too_long");
  const toolPartsThisTurn = messages.slice((typedIdx >= 0 ? typedIdx : lastUserIdx) + 1).reduce((n, m) => n + m.parts.filter((p) => p.type.startsWith("tool-")).length, 0);
  toolCtx.xiBalanced = namesSpeedAndOvr(typed);
  toolCtx.maxRating = wantsMaxRating(typed);
  // Only with a full team on the pitch: with fewer, "maximise my squad" means fill it from the database.
  toolCtx.ownPlayers = !!squadState && squadState.slots.filter(Boolean).length + squadState.bench.length >= 11 && aboutOwnPlayers(typed);
  toolCtx.namedFormations = FORMATION_NAMES.filter((n) => new RegExp(`(^|[^\\d-])${n.replace(/-/g, "[-\\s]?")}($|[^\\d-])`).test(typed));
  if (toolPartsThisTurn > MAX_TOOL_PARTS_PER_TURN) return json("That took more steps than I allow for one request. Try a narrower ask.", 422, "step_limit");

  const startedAt = Date.now();
  const playbook = steerReadonly ? null : playbookHint(typed);
  // A pure lookup never edits the squad or asks a question: take those tools away rather than hoping the model holds back.
  const readOnly = !steerReadonly && isReadOnlyAsk(typed);
  // Which provider answered: FreeRouter normally, a direct one when it is down.
  let served = "none";
  const agent = new ToolLoopAgent({
    model: await getChatModel((id) => {
      served = id;
    }),
    instructions: INSTRUCTIONS,
    // Context optimisation inside the tool loop: old, bulky tool results shrink; the newest stay whole.
    prepareStep: ({ messages, stepNumber }) => {
      // Steering for this request only: the playbook for the kind of ask, and what is left of the plan the model wrote.
      const stall = searchStall(messages);
      const hint = [playbook, planProgress(messages), stallHint(stall)].filter(Boolean).join("\n") || null;
      const base = trimToolResults(messages);
      const trimmed = hint ? withHint(base ?? messages, hint) : base;
      // Loop guard: after repeated identical calls, a run that only churns, or near the step budget, make the model answer instead of calling more tools.
      const wrapUp = steerReadonly || isRepeating(messages) || isChurning(messages) || stall.lookups >= STALL_STOP_AT || stepNumber >= MAX_STEPS_PER_REQUEST - 2 || Date.now() - startedAt > SOFT_DEADLINE_MS;
      // Once a build landed this turn, searching again only burns steps: leave edit tools, questions and the summary.
      const built = builtThisTurn(messages);
      // ask_user once per request: after the answer, the model acts on it instead of asking again.
      const hasAsked = askedThisTurn(messages);
      // A plain "I'm happy / thanks" should always close the mission: force that one call instead of hoping the model makes it.
      if (stepNumber === 0 && !nudged && lastIsUser(messages) && isSatisfiedMessage(typed)) return { ...(trimmed ? { messages: trimmed } : {}), toolChoice: { type: "tool" as const, toolName: "update_mission" }, activeTools: ["update_mission"] as never };
      // "Remember ..." must be saved before the model can claim it was: force that single call first.
      if (stepNumber === 0 && !nudged && lastIsUser(messages) && isRememberMessage(typed)) return { ...(trimmed ? { messages: trimmed } : {}), toolChoice: { type: "tool" as const, toolName: "update_mission" }, activeTools: ["update_mission"] as never };
      // Arranging the user's own players needs only the optimiser: a far smaller prompt, and no drifting into searches.
      if (stepNumber === 0 && !nudged && lastIsUser(messages) && toolCtx.ownPlayers && !readOnly) return { ...(trimmed ? { messages: trimmed } : {}), activeTools: ["optimize_xi", "what_if", "ask_user"] as never };
      // A whole-XI plan from optimize_xi is final: apply it once, then only report. No second search or build for the same XI.
      const xi = xiPhase(messages);
      // Tools withheld for the whole request: edits on a pure lookup, and the web once its budget is spent.
      const without = new Set<string>([...(readOnly ? EDIT_TOOLS : []), ...(webCallsThisTurn(messages) >= MAX_WEB_PER_REQUEST ? ["web_search", "web_read"] : [])]);
      const pick = (names: string[]) => names.filter((n) => !without.has(n)) as never;
      return {
        ...(trimmed ? { messages: trimmed } : {}),
        ...(wrapUp || xi.phase === "applied"
          ? { toolChoice: "none" as const }
          : xi.phase === "optimized"
            ? { activeTools: pick(xi.solves >= MAX_SOLVES ? ["apply_lineup"] : ["apply_lineup", ...SOLVE_TOOLS]) }
          : built || hasAsked
            ? { activeTools: pick((built ? POST_BUILD_TOOLS : Object.keys(tools)).filter((n) => !(hasAsked && n === "ask_user"))) }
            : without.size
              ? { activeTools: pick(Object.keys(tools)) }
              : {}),
      };
    },
    tools,
    stopWhen: isStepCount(MAX_STEPS_PER_REQUEST),
    onStepFinish: (step) => {
      // Token spend per step, including how much of the prompt the provider served from its cache.
      const u = step.usage as { inputTokens?: number; outputTokens?: number; inputTokenDetails?: { cacheReadTokens?: number } } | undefined;
      console.info("chat step", { model: served, in: u?.inputTokens, out: u?.outputTokens, cached: u?.inputTokenDetails?.cacheReadTokens });
    },
    temperature: 0.3,
    maxOutputTokens: 4000,
  });

  const run = recordRun(req);
  return createAgentUIStreamResponse({
    agent,
    uiMessages: messages,
    abortSignal: run.signal,
    consumeSseStream: run.consumeSseStream,
    timeout: { totalMs: 290_000 },
    // Kept on the message, so the chat can say a reply hit the length limit, even after a reload. Always set on finish:
    // one reply can span several requests, and the last one decides.
    messageMetadata: ({ part }) => (part.type === "finish" ? { cutOff: part.finishReason === "length" } : undefined),
    onError: (e) => {
      console.error("chat error", { model: served, message: e instanceof Error ? e.message : String(e) });
      return friendlyError(e);
    },
  });
}

/** True when the model already asked the user a question during this request. */
function askedThisTurn(messages: ModelMessage[]) {
  const i = messages.map((m) => m.role).lastIndexOf("user");
  return messages.slice(i + 1).some((m) => m.role === "tool" && Array.isArray(m.content) && m.content.some((p) => p.type === "tool-result" && p.toolName === "ask_user"));
}

/** True only on the first request of a user turn: after the model's own tool calls the last message is no longer the user's. */
const lastIsUser = (messages: ModelMessage[]) => messages.at(-1)?.role === "user";

/** A standing preference the user wants kept ("remember...", "from now on...", "I never want..."). */
function isRememberMessage(t: string) {
  const x = t.trim();
  // Only a pure statement: a mixed ask ("remember X, then show me Y") needs other tools, so leave that to the model.
  if (x.length > 160 || /[?]|\b(then|and (tell|show|check|find|list|build|make)|also|please (find|show|build))\b/i.test(x)) return false;
  return /\b(remember (that|i|to|my|this)?|from now on|going forward|keep in mind|i never want|i always want|never use|always use)\b/i.test(x);
}

/** Short, positive sign-offs with no new request in them. */
function isSatisfiedMessage(t: string) {
  const x = t.trim();
  if (x.length > 70 || /[?]|\b(but|however|change|more|also|instead|swap|add|remove|fix|check|tell|show|verify|list|find|build|make|now|then|again|please|can you|what|how|why|do it)\b/i.test(x)) return false;
  return /^\W*(perfect|great|awesome|excellent|brilliant|thanks|thank you|cheers|looks good|all good|that'?s (all|great|perfect)|i'?m (happy|satisfied|done)|i am (happy|satisfied|done)|happy with|done)\b/i.test(x);
}

const POST_BUILD_TOOLS = ["build_squad", "rank_formations", "get_squad", "get_formation", "web_search", "web_read", "position_coverage", "optimize_xi", "search_players", "find_players", "get_players", "similar_players", "analyze_players", "player_history", "apply_lineup", "set_formation", "remove_players", "rename_squad", "show_in_picker", "ask_user", "update_mission", "suggest_for_slot", "swap_slot", "undo_change"];

/** True when build_squad or autofill_squad succeeded since the user's last message. */
function builtThisTurn(messages: ModelMessage[]) {
  const lastUser = messages.map((m) => m.role).lastIndexOf("user");
  return messages.slice(lastUser + 1).some(
    (m) =>
      m.role === "tool" &&
      Array.isArray(m.content) &&
      m.content.some((p) => p.type === "tool-result" && ["build_squad", "autofill_squad"].includes(p.toolName) && JSON.stringify(p.output).includes('"ok":true')),
  );
}

/** True when the last three tool calls since the user's message were the same tool with the same input. */
function isRepeating(messages: ModelMessage[]) {
  const calls = messages.slice(messages.findLastIndex((m) => m.role === "user") + 1).flatMap((m) => (m.role === "assistant" && Array.isArray(m.content) ? m.content.filter((p) => p.type === "tool-call") : []));
  if (calls.length < 3) return false;
  const key = (c: unknown) => JSON.stringify([(c as { toolName: string }).toolName, (c as { input: unknown }).input]);
  const last = calls.slice(-3).map(key);
  return last[0] === last[1] && last[1] === last[2];
}

function friendlyError(e: unknown): string {
  const m = (e instanceof Error ? e.message : String(e)).toLowerCase();
  if (m.includes("invalid api key") || m.includes("401") || m.includes("unauthorized")) return "The assistant's API key was rejected. The site owner needs to update it.";
  if (m.includes("429") || m.includes("rate")) return "The model provider is busy. Try again in a moment.";
  if (m.includes("abort") || m.includes("timeout")) return "That took too long and was stopped. Try a simpler request.";
  // Tool-flow mistakes mention "model" and "tool" too: they are retry-able glitches, not an outage.
  if (m.includes("unavailable tool") || m.includes("toolchoice") || m.includes("did not contain a call") || m.includes("tool result is missing")) return "Something went wrong while thinking. Please try again.";
  if (m.includes("503") || m.includes("overloaded") || m.includes("unavailable right now")) return "The model is busy right now. Try again in a moment.";
  if (m.includes("404") || m.includes("model not found") || m.includes("does not exist")) return "The configured model isn't available right now.";
  return "Something went wrong while thinking. Please try again.";
}
