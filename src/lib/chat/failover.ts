import type { LanguageModel } from "ai";

/** The model object interface (not the string shorthand) in the version this SDK implements. */
type Model = Extract<LanguageModel, { specificationVersion: "v4" }>;
type CallOptions = Parameters<Model["doStream"]>[0];
type Prompt = CallOptions["prompt"];
type StreamResult = Awaited<ReturnType<Model["doStream"]>>;
type Part = StreamResult["stream"] extends ReadableStream<infer P> ? P : never;

export type Candidate = {
  /** Stable label for logs and cooldowns, e.g. "freerouter/fr-fast". Never contains a key. */
  id: string;
  model: Model;
  /** Longest wait for the first useful token before the next candidate is tried. */
  firstTokenMs: number;
  /** Rewrites the conversation for a provider that rejects parts another model left in it. */
  prepare?: (prompt: Prompt) => Prompt;
};

/** Drops earlier thinking. Groq refuses a request that contains it, and it is of no use to a different model. */
export const withoutReasoning = (prompt: Prompt): Prompt =>
  prompt.map((m) => (m.role === "assistant" ? { ...m, content: m.content.filter((p) => p.type !== "reasoning") } : m)).filter((m) => m.role !== "assistant" || m.content.length > 0);

/**
 * Gemini refuses earlier tool calls that lack its own signature. For calls made by another model Google documents this
 * placeholder, which skips the check: https://ai.google.dev/gemini-api/docs/thought-signatures
 */
export const withGeminiSignatures = (prompt: Prompt): Prompt =>
  withoutReasoning(prompt).map((m) =>
    m.role === "assistant"
      ? { ...m, content: m.content.map((p) => (p.type === "tool-call" ? { ...p, providerOptions: { google: { thoughtSignature: "skip_thought_signature_validator" }, ...p.providerOptions } } : p)) }
      : m,
  );

const BASE_MS = 30_000;
const MAX_MS = 5 * 60_000;
const AUTH_MS = 10 * 60_000;
const WINDOW_MS = 10 * 60_000;

/** Per-instance circuit breaker: a failing candidate rests 30 s, doubling to 5 min; a rejected key rests 10 min. */
export class Cooldowns {
  private state = new Map<string, { failures: number; at: number; until: number }>();
  constructor(private now: () => number = Date.now) {}
  resting(id: string) {
    return (this.state.get(id)?.until ?? 0) > this.now();
  }
  fail(id: string, status?: number) {
    const prev = this.state.get(id);
    const at = this.now();
    const failures = prev && at - prev.at <= WINDOW_MS ? Math.min(5, prev.failures + 1) : 1;
    const wait = status === 401 || status === 403 ? AUTH_MS : Math.min(MAX_MS, BASE_MS * 2 ** (failures - 1));
    this.state.set(id, { failures, at, until: at + wait });
  }
  ok(id: string) {
    this.state.delete(id);
  }
}

/** Healthy candidates in their configured order, then resting ones: nothing is ever dropped, so a call always has something to try. */
export const order = (cs: Candidate[], cd: Cooldowns) => [...cs.filter((c) => !cd.resting(c.id)), ...cs.filter((c) => cd.resting(c.id))];

const statusOf = (e: unknown) => {
  const s = (e as { statusCode?: unknown } | null)?.statusCode;
  return typeof s === "number" ? s : undefined;
};
/** Parts that carry no answer yet: seeing one does not commit us to a candidate. */
const PREAMBLE = new Set(["stream-start", "response-metadata", "raw"]);

export type FailoverHooks = { onServed?: (id: string, tried: number) => void; onFailed?: (id: string, reason: string) => void };

/**
 * One model made of several. Candidates are tried in order and the first to produce a token wins. Switching only ever
 * happens before that first token: once the user has seen output, a failure is reported rather than silently restarted.
 */
export function failoverModel(candidates: Candidate[], cooldowns: Cooldowns, hooks: FailoverHooks = {}): Model {
  if (!candidates.length) throw new Error("No chat model is configured");
  const first = candidates[0].model;

  async function attempt<T>(options: CallOptions, run: (c: Candidate, signal: AbortSignal, started: () => void) => Promise<T>): Promise<T> {
    let last: unknown = new Error("No model answered");
    let tried = 0;
    for (const c of order(candidates, cooldowns)) {
      options.abortSignal?.throwIfAborted();
      tried++;
      const slow = new AbortController();
      const timer = setTimeout(() => slow.abort(new Error("no first token in time")), c.firstTokenMs);
      const signal = options.abortSignal ? AbortSignal.any([options.abortSignal, slow.signal]) : slow.signal;
      try {
        const out = await run(c, signal, () => clearTimeout(timer));
        cooldowns.ok(c.id);
        hooks.onServed?.(c.id, tried);
        return out;
      } catch (e) {
        // The user pressed stop or left: that is not the provider's fault, and nothing else should be tried.
        if (options.abortSignal?.aborted) throw e;
        last = e;
        cooldowns.fail(c.id, statusOf(e));
        hooks.onFailed?.(c.id, `${statusOf(e) ?? ""} ${e instanceof Error ? e.message : String(e)}`.trim().slice(0, 160));
      } finally {
        clearTimeout(timer);
      }
    }
    throw last;
  }

  return {
    specificationVersion: "v4",
    provider: "failover",
    modelId: candidates.map((c) => c.id).join(","),
    supportedUrls: first.supportedUrls,
    doGenerate: (options) => attempt(options, (c, abortSignal) => Promise.resolve(c.model.doGenerate({ ...options, prompt: c.prepare?.(options.prompt) ?? options.prompt, abortSignal }))),
    doStream: (options) =>
      attempt(options, async (c, abortSignal, started) => {
        const res = await c.model.doStream({ ...options, prompt: c.prepare?.(options.prompt) ?? options.prompt, abortSignal });
        const reader = res.stream.getReader();
        const held: Part[] = [];
        for (;;) {
          const { done, value } = await raced(reader.read(), abortSignal);
          if (done) throw new Error("empty answer");
          if (value.type === "error") throw value.error;
          held.push(value);
          if (value.type === "finish") {
            if (!held.some((p) => !PREAMBLE.has(p.type) && p.type !== "finish")) throw new Error("empty answer");
            break;
          }
          if (!PREAMBLE.has(value.type)) break;
        }
        started();
        const stream = new ReadableStream<Part>({
          start: (ctl) => held.forEach((p) => ctl.enqueue(p)),
          async pull(ctl) {
            try {
              const { done, value } = await reader.read();
              if (done) ctl.close();
              else ctl.enqueue(value);
            } catch (e) {
              ctl.error(e);
            }
          },
          cancel: (reason) => reader.cancel(reason),
        });
        return { ...res, stream };
      }),
  };
}

/** A read that also gives up when the signal fires, for streams that ignore their own abort signal. */
function raced<T>(p: Promise<T>, signal: AbortSignal): Promise<T> {
  if (signal.aborted) return Promise.reject(signal.reason);
  return new Promise<T>((resolve, reject) => {
    const onAbort = () => reject(signal.reason);
    signal.addEventListener("abort", onAbort, { once: true });
    p.then(resolve, reject).finally(() => signal.removeEventListener("abort", onAbort));
  });
}
