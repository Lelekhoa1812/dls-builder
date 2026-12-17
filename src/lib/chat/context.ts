import type { ModelMessage } from "ai";

/** Rough token estimate (about 4 characters per token); good enough to decide when to compact. */
export const estimateTokens = (x: unknown) => Math.ceil((typeof x === "string" ? x : JSON.stringify(x) ?? "").length / 4);

const STEP_BUDGET = 9000; // tokens of conversation before tool results start shrinking within one request
const KEEP_RECENT_TOOL_MESSAGES = 2;
const MAX_ROWS = 5;

function shrink(output: unknown): unknown {
  const walk = (v: unknown, depth: number): unknown => {
    if (Array.isArray(v)) return v.length > MAX_ROWS ? [...v.slice(0, MAX_ROWS).map((x) => walk(x, depth + 1)), `…${v.length - MAX_ROWS} more omitted`] : v.map((x) => walk(x, depth + 1));
    if (v && typeof v === "object") return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, k === "slots" && depth === 0 ? "(omitted)" : walk(x, depth + 1)]));
    if (typeof v === "string" && v.length > 600) return `${v.slice(0, 600)}…`;
    return v;
  };
  return walk(output, 0);
}

/**
 * When a tool loop has grown past the budget, shrink the results of all but the newest tool messages (long player
 * lists keep their first rows, big text is clipped). Deterministic, so the already-sent prefix is not rewritten
 * again on later steps and provider prompt caches keep hitting. Returns null when nothing needs doing.
 */
export function trimToolResults(messages: ModelMessage[]): ModelMessage[] | null {
  if (estimateTokens(messages) < STEP_BUDGET) return null;
  const toolIdx = messages.map((m, i) => (m.role === "tool" ? i : -1)).filter((i) => i >= 0);
  const old = new Set(toolIdx.slice(0, Math.max(0, toolIdx.length - KEEP_RECENT_TOOL_MESSAGES)));
  if (!old.size) return null;
  return messages.map((m, i) => {
    if (!old.has(i) || m.role !== "tool") return m;
    return {
      ...m,
      content: m.content.map((part) => {
        if (part.type !== "tool-result") return part;
        const out = part.output as { type: string; value: unknown };
        return out && out.type === "json" ? { ...part, output: { type: "json" as const, value: shrink(out.value) as never } } : part;
      }),
    } as ModelMessage;
  });
}
