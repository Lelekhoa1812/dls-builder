import assert from "node:assert/strict";
import { test } from "node:test";
import { Cooldowns, failoverModel, withGeminiSignatures, withoutReasoning, type Candidate } from "../src/lib/chat/failover";

type Model = Candidate["model"];
type Opts = Parameters<Model["doStream"]>[0];
const text = [{ type: "stream-start", warnings: [] }, { type: "text-start", id: "1" }, { type: "text-delta", id: "1", delta: "hi" }, { type: "text-end", id: "1" }, { type: "finish" }];

function fake(id: string, run: (o: Opts) => ReadableStream<unknown> | Promise<ReadableStream<unknown>>, firstTokenMs = 1000) {
  const calls = { n: 0 };
  const model = { specificationVersion: "v4", provider: "t", modelId: id, supportedUrls: {}, doGenerate: async () => ({}), doStream: async (o: Opts) => { calls.n++; return { stream: await run(o) }; } } as unknown as Model;
  return { c: { id, model, firstTokenMs } satisfies Candidate, calls };
}
const parts = (xs: unknown[]) => new ReadableStream({ start(c) { xs.forEach((x) => c.enqueue(x)); c.close(); } });
const boom = (statusCode: number) => () => { throw Object.assign(new Error(`HTTP ${statusCode}`), { statusCode }); };
async function read(m: Model, abortSignal?: AbortSignal) {
  const out: string[] = [];
  const { stream } = await m.doStream({ prompt: [], abortSignal } as unknown as Opts);
  const r = stream.getReader();
  for (;;) { const { done, value } = await r.read(); if (done) return out; out.push(value.type); }
}

test("the first provider answers and the others are never called", async () => {
  const [a, b] = [fake("a", () => parts(text)), fake("b", () => parts(text))];
  const served: string[] = [];
  assert.deepEqual(await read(failoverModel([a.c, b.c], new Cooldowns(), { onServed: (id) => served.push(id) })), text.map((p) => p.type));
  assert.deepEqual([a.calls.n, b.calls.n, served], [1, 0, ["a"]]);
});

test("an HTTP error, an error part, an empty answer and silence all move on to the next provider", async () => {
  const bad = [
    fake("http", boom(503)),
    fake("part", () => parts([{ type: "stream-start", warnings: [] }, { type: "error", error: new Error("overloaded") }])),
    fake("empty", () => parts([{ type: "stream-start", warnings: [] }, { type: "finish" }])),
    fake("silent", () => new ReadableStream({}), 30),
  ];
  const good = fake("good", () => parts(text));
  const failed: string[] = [];
  const out = await read(failoverModel([...bad.map((b) => b.c), good.c], new Cooldowns(), { onFailed: (id) => failed.push(id) }));
  assert.deepEqual(out, text.map((p) => p.type));
  assert.deepEqual(failed, ["http", "part", "empty", "silent"]);
});

test("a failure after output has started is reported, not silently restarted", async () => {
  let n = 0;
  const a = fake("a", () => new ReadableStream({ pull(c) { if (n < 3) c.enqueue(text[n++]); else c.error(new Error("cut off")); } }));
  const b = fake("b", () => parts(text));
  await assert.rejects(read(failoverModel([a.c, b.c], new Cooldowns())), /cut off/);
  assert.equal(b.calls.n, 0);
});

test("pressing stop tries nothing else and does not count against the provider", async () => {
  const stop = new AbortController();
  const a = fake("a", () => new ReadableStream({}));
  const b = fake("b", () => parts(text));
  const cd = new Cooldowns();
  const run = read(failoverModel([a.c, b.c], cd), stop.signal);
  setTimeout(() => stop.abort(new Error("stopped")), 10);
  await assert.rejects(run, /stopped/);
  assert.deepEqual([b.calls.n, cd.resting("a")], [0, false]);
});

test("when every provider fails, the last error comes through", async () => {
  await assert.rejects(read(failoverModel([fake("a", boom(500)).c, fake("b", boom(429)).c], new Cooldowns())), /HTTP 429/);
});

test("a failing provider rests longer each time, a rejected key rests ten minutes, and resting ones are still a last resort", async () => {
  let now = 0;
  const cd = new Cooldowns(() => now);
  cd.fail("a");
  assert.ok(cd.resting("a"));
  now = 30_001;
  assert.ok(!cd.resting("a"));
  cd.fail("a");
  now += 59_000;
  assert.ok(cd.resting("a"));
  cd.ok("a");
  assert.ok(!cd.resting("a"));
  cd.fail("key", 401);
  now += 9 * 60_000;
  assert.ok(cd.resting("key"));
  const only = fake("key", () => parts(text));
  await read(failoverModel([only.c], cd));
  assert.equal(only.calls.n, 1);
});

test("a conversation started by another model is rewritten for providers that would refuse it", () => {
  const own = { google: { thoughtSignature: "real" } };
  const call = (id: string, providerOptions?: object) => ({ type: "tool-call", toolCallId: id, toolName: "t", input: {}, ...(providerOptions ? { providerOptions } : {}) });
  const prompt = [
    { role: "user", content: [{ type: "text", text: "q" }] },
    { role: "assistant", content: [{ type: "reasoning", text: "hm" }] },
    { role: "assistant", content: [{ type: "reasoning", text: "hm" }, call("foreign"), call("own", own)] },
  ] as unknown as Parameters<typeof withoutReasoning>[0];
  const plain = withoutReasoning(prompt);
  assert.deepEqual(plain.map((m) => (m.content as { type: string }[]).map((p) => p.type)), [["text"], ["tool-call", "tool-call"]]);
  const gemini = withGeminiSignatures(prompt)[1].content as unknown as { providerOptions: typeof own }[];
  assert.deepEqual(gemini.map((p) => p.providerOptions.google.thoughtSignature), ["skip_thought_signature_validator", "real"]);
  assert.equal(prompt[1].content.length, 1); // the original is left alone
});
