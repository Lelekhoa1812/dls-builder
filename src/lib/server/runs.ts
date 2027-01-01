import "server-only";
import { after } from "next/server";
import { getRedis } from "./cache";

/**
 * A recording of each assistant reply in Redis, so the work carries on when the browser goes away (another page, a locked
 * phone, a dropped connection) and the client can pick the rest up later. The id is made by the client, is unguessable and
 * is the only way back to the recording. Recordings last half an hour.
 */
const TTL = 1800;
const END = "::end";
const MAX_CHARS = 3_000_000;
const key = (id: string) => `dls:run:${id}`;
const stopKey = (id: string) => `dls:run:${id}:stop`;
export const isRunId = (v: unknown): v is string => typeof v === "string" && /^[0-9a-f-]{36}$/.test(v);
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/**
 * For a chat route: `signal` goes to the model and `consumeSseStream` to the response. When the reply can be recorded, a
 * client that leaves no longer ends the run; only an explicit stop does.
 */
export function recordRun(req: Request): { signal: AbortSignal; consumeSseStream?: (o: { stream: ReadableStream<string> }) => void } {
  const id = req.headers.get("x-run-id");
  const redis = getRedis();
  if (!redis || !isRunId(id)) return { signal: req.signal };
  const stop = new AbortController();
  return {
    signal: stop.signal,
    consumeSseStream: ({ stream }) => after(record(id, stream, stop)),
  };
}

async function record(id: string, stream: ReadableStream<string>, stop: AbortController) {
  const redis = getRedis()!;
  let batch: string[] = [];
  let size = 0;
  let finished = false;
  let failed = false;
  // Writes go out on a timer, not per token, to keep the number of store calls small.
  const flush = async () => {
    const out = batch;
    batch = [];
    if (failed || !out.length) return;
    try {
      await redis.pipeline().rpush(key(id), ...out).expire(key(id), TTL).exec();
    } catch (e) {
      // Without a recording a run nobody is reading could not be stopped or seen: end it.
      failed = true;
      console.warn("[runs] recording failed", (e as Error).message);
      stop.abort();
    }
  };
  const writer = (async () => {
    for (let tick = 0; !finished; tick++) {
      await sleep(500);
      await flush();
      if (tick % 3 === 2 && !finished && (await redis.get(stopKey(id)).catch(() => null))) stop.abort();
    }
  })();
  try {
    const reader = stream.getReader();
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      // Only events are kept, so the client's count of events is a position in this list.
      if (!value.startsWith("data:")) continue;
      size += value.length;
      if (size <= MAX_CHARS) batch.push(value);
    }
  } catch (e) {
    console.warn("[runs] stream ended early", (e as Error).message);
  }
  finished = true;
  await writer;
  batch.push(END);
  await flush();
}

export async function stopRun(id: string) {
  await getRedis()?.set(stopKey(id), 1, { ex: TTL });
}

/** What has been recorded from event number `from`, returned at once. Null when there is no such recording (yet). */
export async function readRun(id: string, from: number): Promise<{ body: string; done: boolean } | null> {
  const redis = getRedis();
  if (!redis) return null;
  const [exists, events] = await redis.pipeline().exists(key(id)).lrange<string>(key(id), from, -1).exec<[number, string[]]>();
  if (!exists) return null;
  const end = events.indexOf(END);
  return { body: (end >= 0 ? events.slice(0, end) : events).join(""), done: end >= 0 };
}

/** The recorded reply from event number `from`, following it live until it ends. Null when there is no such recording. */
export async function replayRun(id: string, from: number, signal: AbortSignal): Promise<ReadableStream<Uint8Array> | null> {
  const redis = getRedis();
  if (!redis) return null;
  // A run that has only just started may not have written yet.
  let known = false;
  for (let i = 0; i < 16 && !known; i++) {
    if (i) await sleep(500);
    known = (await redis.exists(key(id))) > 0;
  }
  if (!known) return null;
  const text = new TextEncoder();
  let at = from;
  let lastNews = Date.now();
  const until = Date.now() + 280_000;
  return new ReadableStream({
    async pull(out) {
      for (;;) {
        if (signal.aborted) return out.close();
        // Giving up without the end marker must look like a broken connection, not a finished reply.
        if (Date.now() > until || Date.now() - lastNews > 100_000) return out.error(new Error("network error: the reply stopped arriving"));
        const events = await redis.lrange<string>(key(id), at, -1);
        if (events.length) {
          at += events.length;
          lastNews = Date.now();
          const end = events.indexOf(END);
          const body = (end >= 0 ? events.slice(0, end) : events).join("");
          if (body) out.enqueue(text.encode(body));
          if (end >= 0) out.close();
          return;
        }
        // Past the end marker already: nothing more is coming.
        if ((await redis.lindex(key(id), -1)) === END) return out.close();
        await sleep(700);
      }
    },
  });
}
