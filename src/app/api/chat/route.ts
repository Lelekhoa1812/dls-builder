import { ToolLoopAgent, type ModelMessage, createAgentUIStreamResponse, isStepCount, validateUIMessages, type UIMessage } from "ai";
import { z } from "zod";
import { INSTRUCTIONS } from "@/lib/chat/prompt";
import { trimToolResults } from "@/lib/chat/context";
import { FREEROUTER_MODEL, chatConfigured, getChatModel } from "@/lib/chat/model";
import { squadSnapshotSchema } from "@/lib/chat/schemas";
import { clientToolDefs, createServerTools, hydrateSquad } from "@/lib/chat/server-tools";
import { clientFingerprint, limit } from "@/lib/server/ratelimit";

export const maxDuration = 300;

/** Hard bounds on one conversation, enforced here so a stuck client or model can never run away. */
const MAX_MESSAGES = 200;
const MAX_TEXT = 2000;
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

  const parsed = bodySchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return json("That request wasn't valid.", 400, "bad_request");

  const squadState = await hydrateSquad(parsed.data.squad).catch(() => null);

  const serverTools = createServerTools({ squad: squadState });
  const tools = { ...serverTools, ...clientToolDefs };

  let messages: UIMessage[];
  try {
    messages = await validateUIMessages({ messages: parsed.data.messages, tools });
  } catch {
    return json("This conversation could not be read. Start a new chat to continue.", 400, "bad_history");
  }

  const lastUserIdx = messages.map((m) => m.role).lastIndexOf("user");
  const lastUser = messages[lastUserIdx];
  if (!lastUser) return json("No message to answer.", 400, "bad_request");
  const userText = lastUser.parts.map((p) => (p.type === "text" ? p.text : "")).join("");
  if (userText.length > MAX_TEXT) return json(`Messages are limited to ${MAX_TEXT} characters.`, 413, "too_long");
  const toolPartsThisTurn = messages.slice(lastUserIdx + 1).reduce((n, m) => n + m.parts.filter((p) => p.type.startsWith("tool-")).length, 0);
  if (toolPartsThisTurn > MAX_TOOL_PARTS_PER_TURN) return json("That took more steps than I allow for one request. Try a narrower ask.", 422, "step_limit");

  const startedAt = Date.now();
  const agent = new ToolLoopAgent({
    model: await getChatModel(),
    instructions: INSTRUCTIONS,
    // Context optimisation inside the tool loop: old, bulky tool results shrink; the newest stay whole.
    prepareStep: ({ messages, stepNumber }) => {
      const trimmed = trimToolResults(messages);
      // Loop guard: after repeated identical calls, or near the step budget, make the model answer instead of calling more tools.
      const wrapUp = isRepeating(messages) || stepNumber >= MAX_STEPS_PER_REQUEST - 2 || Date.now() - startedAt > SOFT_DEADLINE_MS;
      // Once a build landed this turn, searching again only burns steps: leave edit tools, questions and the summary.
      const built = builtThisTurn(messages);
      // A plain "I'm happy / thanks" should always close the mission: force that one call instead of hoping the model makes it.
      if (stepNumber === 0 && isSatisfiedMessage(userText)) return { ...(trimmed ? { messages: trimmed } : {}), toolChoice: { type: "tool" as const, toolName: "update_mission" }, activeTools: ["update_mission"] as never };
      return {
        ...(trimmed ? { messages: trimmed } : {}),
        ...(wrapUp ? { toolChoice: "none" as const } : built ? { activeTools: POST_BUILD_TOOLS as never } : {}),
      };
    },
    tools,
    stopWhen: isStepCount(MAX_STEPS_PER_REQUEST),
    onStepFinish: (step) => {
      // Token spend per step, including how much of the prompt the provider served from its cache.
      const u = step.usage as { inputTokens?: number; outputTokens?: number; inputTokenDetails?: { cacheReadTokens?: number } } | undefined;
      console.info("chat step", { model: FREEROUTER_MODEL, in: u?.inputTokens, out: u?.outputTokens, cached: u?.inputTokenDetails?.cacheReadTokens });
    },
    temperature: 0.3,
    maxOutputTokens: 4000,
  });

  return createAgentUIStreamResponse({
    agent,
    uiMessages: messages,
    abortSignal: req.signal,
    timeout: { totalMs: 290_000 },
    onError: (e) => {
      console.error("chat error", { model: FREEROUTER_MODEL, message: e instanceof Error ? e.message : String(e) });
      return friendlyError(e);
    },
  });
}

/** Short, positive sign-offs with no new request in them. */
function isSatisfiedMessage(t: string) {
  const x = t.trim();
  if (x.length > 120 || /[?]|\b(but|however|change|more|also|instead|swap|add|remove|fix)\b/i.test(x)) return false;
  return /^\W*(perfect|great|awesome|excellent|brilliant|thanks|thank you|cheers|looks good|all good|that'?s (all|great|perfect)|i'?m (happy|satisfied|done)|i am (happy|satisfied|done)|happy with|done)\b/i.test(x);
}

const POST_BUILD_TOOLS = ["build_squad", "rank_formations", "get_squad", "get_formation", "web_search", "search_players", "find_players", "get_players", "apply_lineup", "set_formation", "remove_players", "rename_squad", "show_in_picker", "ask_user", "update_mission", "suggest_for_slot"];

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

/** True when the last three tool calls were the same tool with the same input. */
function isRepeating(messages: ModelMessage[]) {
  const calls = messages.flatMap((m) => (m.role === "assistant" && Array.isArray(m.content) ? m.content.filter((p) => p.type === "tool-call") : []));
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
  if (m.includes("404") || m.includes("model")) return "The configured model isn't available right now.";
  return "Something went wrong while thinking. Please try again.";
}
