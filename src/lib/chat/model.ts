import "server-only";
import { createOpenAICompatible } from "@ai-sdk/openai-compatible";
import { simulateReadableStream } from "ai";
import type { LanguageModel } from "ai";

export const FREEROUTER_BASE_URL = process.env.FREEROUTER_BASE_URL?.trim() || "https://free-router-mauve.vercel.app/v1";
export const FREEROUTER_MODEL = process.env.FREEROUTER_MODEL?.trim() || "fr-fast";

export function chatConfigured() {
  return !!process.env.FREEROUTER_API_KEY || mockEnabled();
}
const mockEnabled = () => process.env.CHAT_MOCK === "1" && process.env.NODE_ENV !== "production";

export async function getChatModel(): Promise<LanguageModel> {
  if (mockEnabled()) return scriptedModel();
  const provider = createOpenAICompatible({
    name: "freerouter",
    baseURL: FREEROUTER_BASE_URL,
    apiKey: process.env.FREEROUTER_API_KEY,
    // Ask for usage on streamed responses so token spend can be logged.
    includeUsage: true,
  });
  return provider(FREEROUTER_MODEL);
}

// ---- deterministic stand-in model for local end-to-end tests (never enabled in production) ---------------------------

const usage = {
  inputTokens: { total: 1, noCache: 1, cacheRead: undefined, cacheWrite: undefined },
  outputTokens: { total: 1, text: 1, reasoning: undefined },
};

type Part = { type: string; text?: string; output?: unknown; toolName?: string };
type Msg = { role: string; content: Part[] | string };

async function scriptedModel(): Promise<LanguageModel> {
  const { MockLanguageModelV4 } = await import("ai/test"); // test-only: never loaded in production
  return new MockLanguageModelV4({
    doStream: async (options) => {
      const prompt = options.prompt as unknown as Msg[];
      const last = prompt[prompt.length - 1];
      const lastUser = [...prompt].reverse().find((m) => m.role === "user");
      const userText = (Array.isArray(lastUser?.content) ? lastUser.content[0]?.text ?? "" : String(lastUser?.content ?? "")).toLowerCase();
      const toolResults = last?.role === "tool" ? (last.content as Part[]) : [];
      const chunks: unknown[] = [];
      const text = (t: string) => chunks.push({ type: "text-start", id: "t1" }, { type: "text-delta", id: "t1", delta: t }, { type: "text-end", id: "t1" });
      const call = (name: string, input: unknown) =>
        chunks.push({ type: "tool-call", toolCallId: `call_${Math.random().toString(36).slice(2, 9)}`, toolName: name, input: JSON.stringify(input) });
      const formation = userText.match(/\b[345]-\d(?:-\d)+\b/)?.[0];
      let finish: "stop" | "tool-calls" = "stop";

      if (toolResults.length) {
        const names = toolResults.map((r) => r.toolName).join(", ");
        const asked = toolResults.find((r) => r.toolName === "ask_user");
        if (asked) text(`Thanks. You answered: ${JSON.stringify((asked.output as { value?: unknown })?.value ?? asked.output)}`);
        else text(`Done (${names}). The squad on the pitch is updated.`);
      } else if (/\bask me\b|unclear/.test(userText)) {
        call("update_mission", { goal: "Build a quick side", criteria: ["Avg pace high", "11 filled"], status: "needs_user" });
        call("ask_user", {
          questions: [
            { id: "formation", header: "Formation", question: "Which formation should I use?", options: [{ label: "4-3-3 (Recommended)", description: "Balanced with width" }, { label: "3-5-2", description: "Packed midfield" }] },
            { id: "style", header: "Style", question: "What matters most?", options: [{ label: "Pace" }, { label: "Passing" }, { label: "Height" }] },
          ],
        });
        finish = "tool-calls";
      } else if (/fastest|pace|quick/.test(userText)) {
        call("search_players", { pos: ["LW", "RW"], minStats: { spe: 90 }, sort: "spe", limit: 5 });
        finish = "tool-calls";
      } else if (/(fill|build|best xi|autofill)/.test(userText)) {
        const country = /brazil/.test(userText) ? "Brazil" : undefined;
        call("autofill_squad", { formation: formation ?? "4-3-3", ...(country ? { country } : {}) });
        finish = "tool-calls";
      } else if (/formation|explain/.test(userText)) {
        call("get_formation", { name: formation ?? "4-3-3" });
        finish = "tool-calls";
      } else if (/boom/.test(userText)) {
        throw new Error("scripted failure");
      } else {
        text("I can search players, explain filters and formations, and edit your squad. What do you need?");
      }
      chunks.push({ type: "finish", finishReason: { unified: finish, raw: undefined }, usage });
      return { stream: simulateReadableStream({ chunks: chunks as never[] }) };
    },
  });
}
