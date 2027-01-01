import { test } from "node:test";
import assert from "node:assert/strict";
import { polled } from "../src/lib/chat/resumable";

const event = (n: number) => `data: {"n":${n}}\n\n`;
const answer = (body: string, done = false) => new Response(body, { headers: { "x-run-done": done ? "1" : "0" } });

function script(answers: (() => Response)[]) {
  const asked: string[] = [];
  globalThis.fetch = (async (url: string) => {
    asked.push(url);
    return answers.shift()!();
  }) as typeof fetch;
  return asked;
}

test("a reply is put together from short requests, each from where the last one ended", async () => {
  const real = globalThis.fetch;
  const asked = script([() => answer(event(1) + event(2)), () => answer(""), () => new Response("busy", { status: 503 }), () => answer(event(3), true)]);
  const res = await polled("abc", 0, undefined, 1);
  assert.equal(await res.text(), event(1) + event(2) + event(3));
  assert.deepEqual(asked.map((u) => u.split("from=")[1]), ["0", "2", "2", "2"]);
  globalThis.fetch = real;
});

test("no recording is a 204, and Stop ends the following", async () => {
  const real = globalThis.fetch;
  script([() => new Response(null, { status: 204 })]);
  assert.equal((await polled("abc", 0, undefined, 1)).status, 204);
  const stop = new AbortController();
  script([() => answer(event(1)), () => answer("")]);
  const res = await polled("abc", 0, stop.signal, 1);
  stop.abort();
  await assert.rejects(res.text(), { name: "AbortError" });
  globalThis.fetch = real;
});
