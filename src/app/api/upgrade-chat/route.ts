import { recordRun } from "@/lib/server/runs";
import { ToolLoopAgent, createAgentUIStreamResponse, isStepCount, validateUIMessages, type UIMessage } from "ai";
import { z } from "zod";
import { COACH_INSTRUCTIONS, coachLimits, coachStateSchema, createCoachTools, pageContext } from "@/lib/chat/coach-tools";
import { chatConfigured, getChatModel } from "@/lib/chat/model";
import { problem, route } from "@/lib/server/http";

export const maxDuration = 120;

const MAX_BODY = 200_000;
const MAX_MESSAGES = 40;
const MAX_TEXT = 1000;
const MAX_STEPS = 8;

const bodySchema = z.object({ messages: z.array(z.unknown()).min(1).max(MAX_MESSAGES), state: coachStateSchema });

export const POST = route(async (req: Request) => {
  if (!chatConfigured()) return problem(503, "The coach chat isn't configured on this server. The planner still works.");
  const slow = await coachLimits(req);
  if (slow) return problem(429, slow, {}, { "Retry-After": "60" });
  const raw = await req.text();
  if (raw.length > MAX_BODY) return problem(413, "This chat has grown too long. Start a new chat to continue.");
  let json: unknown = null;
  try {
    json = JSON.parse(raw);
  } catch {}
  const parsed = bodySchema.safeParse(json);
  if (!parsed.success) return problem(400, "That request wasn't valid.");

  const state = parsed.data.state;
  // What the user typed or picked, read before validation: the tools check the model's numbers against it.
  // Joined with spaces, not serialised whole: an escaped line break would glue itself to the next word.
  const typed = (parsed.data.messages as UIMessage[])
    .flatMap((m) =>
      (Array.isArray(m?.parts) ? m.parts : []).map((p) =>
        m.role === "user" && p.type === "text" ? p.text : p.type === "tool-ask_user" && "output" in p ? JSON.stringify(p.output).replace(/\\[nrt]/g, " ") : "",
      ),
    )
    .join(" ");
  const tools = createCoachTools(state, typed);
  let messages: UIMessage[];
  try {
    messages = await validateUIMessages({ messages: parsed.data.messages, tools });
  } catch {
    return problem(400, "This conversation could not be read. Start a new chat to continue.");
  }
  const tooLong = messages.some((m) => m.role === "user" && m.parts.reduce((n, p) => n + (p.type === "text" ? p.text.length : 0), 0) > MAX_TEXT);
  if (tooLong) return problem(413, `Messages are limited to ${MAX_TEXT} characters.`);

  const latest = messages.findLast((m) => m.role === "user")?.parts.map((p) => (p.type === "text" ? p.text : "")).join(" ") ?? "";
  const page = await pageContext(state, latest);

  const agent = new ToolLoopAgent({
    model: await getChatModel((id) => console.info("coach model", { served: id })),
    instructions: `${COACH_INSTRUCTIONS}\n\n${page}`,
    tools,
    stopWhen: isStepCount(MAX_STEPS),
    // The last step has to answer: no more tool calls. Nor after two plans, which stops a model re-planning the same wish.
    prepareStep: ({ stepNumber, steps }) => {
      const plans = steps.flatMap((s) => s.toolCalls).filter((c) => c.toolName === "plan_upgrade").length;
      return stepNumber >= MAX_STEPS - 1 || plans >= 2 ? { toolChoice: "none" as const } : {};
    },
    temperature: 0.3,
    maxOutputTokens: 1500,
  });

  const run = recordRun(req);
  return createAgentUIStreamResponse({
    agent,
    uiMessages: messages,
    abortSignal: run.signal,
    consumeSseStream: run.consumeSseStream,
    timeout: { totalMs: 110_000 },
    onError: (e) => {
      console.error("coach error", { message: e instanceof Error ? e.message : String(e) });
      return "The coach couldn't answer just then. Try again; the planner still works.";
    },
  });
});
