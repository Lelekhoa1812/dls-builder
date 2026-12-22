import "server-only";
import { createOpenAICompatible } from "@ai-sdk/openai-compatible";
import { simulateReadableStream } from "ai";
import type { LanguageModel } from "ai";
import { Cooldowns, failoverModel, withGeminiSignatures, withoutReasoning, type Candidate } from "./failover";

export const FREEROUTER_BASE_URL = process.env.FREEROUTER_BASE_URL?.trim() || "https://free-router-mauve.vercel.app/v1";
export const FREEROUTER_MODEL = process.env.FREEROUTER_MODEL?.trim() || "fr-fast";

type Direct = { name: string; keysVar: string; baseURL: string; models: string[] };

/**
 * Direct providers used only when FreeRouter cannot answer, in the order FreeRouter itself prefers for tool calling.
 * Each needs a comma-separated key list in its variable; a provider with no key is skipped. All model ids were checked
 * with a live tool call on 22 December 2026; FALLBACK_MODELS_<NAME> overrides the list without a code change.
 */
const DIRECT: Direct[] = [
  { name: "nim", keysVar: "NVIDIA_NIM_API_KEYS", baseURL: "https://integrate.api.nvidia.com/v1", models: ["poolside/laguna-xs-2.1", "nvidia/nemotron-3.5-super-vl-120b-a12b"] },
  { name: "gemini", keysVar: "GEMINI_API_KEYS", baseURL: "https://generativelanguage.googleapis.com/v1beta/openai", models: ["gemini-3.1-flash-lite", "gemini-3.5-flash-lite"] },
  { name: "openrouter", keysVar: "OPENROUTER_API_KEYS", baseURL: "https://openrouter.ai/api/v1", models: ["nvidia/nemotron-3.5-super-vl:free"] },
  { name: "mistral", keysVar: "MISTRAL_API_KEYS", baseURL: "https://api.mistral.ai/v1", models: ["ministral-14b-2512"] },
  { name: "groq", keysVar: "GROQ_API_KEYS", baseURL: "https://api.groq.com/openai/v1", models: ["openai/gpt-oss-120b"] },
];

const list = (v: string | undefined) => (v ?? "").split(",").map((x) => x.trim()).filter(Boolean);
export const providerKeys = (name: string) => list(process.env[name]);

export function chatConfigured() {
  return !!process.env.FREEROUTER_API_KEY || DIRECT.some((d) => providerKeys(d.keysVar).length > 0) || mockEnabled();
}
const mockEnabled = () => process.env.CHAT_MOCK === "1" && process.env.NODE_ENV !== "production";

// Shared by every request on this instance, so one user's failed call spares the next user the same wait.
const cooldowns = new Cooldowns();
let candidates: Candidate[] | null = null;

function buildCandidates(): Candidate[] {
  const out: Candidate[] = [];
  if (process.env.FREEROUTER_API_KEY) {
    // includeUsage: ask for usage on streamed responses so token spend can be logged.
    const fr = createOpenAICompatible({ name: "freerouter", baseURL: FREEROUTER_BASE_URL, apiKey: process.env.FREEROUTER_API_KEY, includeUsage: true });
    // FreeRouter walks its own chain of providers, so it gets longer to produce a first token.
    out.push({ id: `freerouter/${FREEROUTER_MODEL}`, model: fr(FREEROUTER_MODEL) as Candidate["model"], firstTokenMs: 45_000 });
  }
  for (const d of DIRECT) {
    const models = list(process.env[`FALLBACK_MODELS_${d.name.toUpperCase()}`]);
    providerKeys(d.keysVar).forEach((apiKey, i) => {
      const p = createOpenAICompatible({ name: d.name, baseURL: d.baseURL, apiKey, includeUsage: true });
      for (const m of models.length ? models : d.models) out.push({ id: `${d.name}#${i + 1}/${m}`, model: p(m) as Candidate["model"], firstTokenMs: 25_000, prepare: d.name === "gemini" ? withGeminiSignatures : withoutReasoning });
    });
  }
  return out;
}

export async function getChatModel(onServed?: (id: string) => void): Promise<LanguageModel> {
  if (mockEnabled()) return scriptedModel();
  candidates ??= buildCandidates();
  return failoverModel(candidates, cooldowns, {
    onServed: (id, tried) => {
      onServed?.(id);
      if (tried > 1) console.warn("chat failover", { served: id, tried });
    },
    onFailed: (id, reason) => console.warn("chat provider failed", { id, reason }),
  });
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
