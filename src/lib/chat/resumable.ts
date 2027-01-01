/**
 * Browser side of recorded replies (see lib/server/runs). Each request gets an id; while its reply is unfinished the id is
 * kept, so the chat can ask for the rest after the phone slept, the connection dropped or the page was reloaded.
 */
type Pending = { id: string; seen: number; answered?: boolean };
// `seen` counts the events this page has already received, so a reconnect continues from there. After a reload the page
// has none of them, so it starts from zero.
const live = new Map<string, Pending>();
const store = (chat: string) => `dls:run:${chat}`;

export function pendingRun(chat: string): Pending | null {
  const p = live.get(chat);
  if (p) return p;
  try {
    const [id, answered] = (localStorage.getItem(store(chat)) ?? "").split(" ");
    return id ? { id, seen: 0, answered: answered === "1" } : null;
  } catch {
    return null;
  }
}

function keep(chat: string, p: Pending) {
  live.set(chat, p);
  try {
    localStorage.setItem(store(chat), `${p.id} ${p.answered ? 1 : 0}`);
  } catch {}
}

export function settleRun(chat: string) {
  live.delete(chat);
  try {
    localStorage.removeItem(store(chat));
  } catch {}
}

function counted(res: Response, p: Pending): Response {
  if (!res.ok || !res.body) return res;
  let last = "";
  const text = new TextDecoder();
  const body = res.body.pipeThrough(
    new TransformStream<Uint8Array, Uint8Array>({
      transform(chunk, out) {
        out.enqueue(chunk);
        const s = last + text.decode(chunk, { stream: true });
        // Events are separated by a blank line, and JSON never contains a raw one.
        p.seen += s.split("\n\n").length - 1;
        last = s.endsWith("\n") && !s.endsWith("\n\n") ? "\n" : "";
      },
    }),
  );
  return new Response(body, { status: res.status, statusText: res.statusText, headers: res.headers });
}

const cancel = (id: string) => void fetch(`/api/runs/${id}`, { method: "DELETE", keepalive: true }).catch(() => {});

/** Ends the unfinished reply on the server too, then forgets it: for New chat, Rewind and anything else that discards it. */
export function cancelRun(chat: string) {
  const p = pendingRun(chat);
  if (p) cancel(p.id);
  settleRun(chat);
}

/**
 * A page that lost its state replays a reply from the start. A follow-up round's reply names the message it continues, and
 * would replace that whole message with only the new part: without the name it is added after it instead.
 */
function asNewMessage(res: Response): Response {
  if (!res.ok || !res.body) return res;
  let first = true;
  const text = new TextDecoder();
  const encode = new TextEncoder();
  const body = res.body.pipeThrough(
    new TransformStream<Uint8Array, Uint8Array>({
      transform(chunk, out) {
        if (!first) return out.enqueue(chunk);
        first = false;
        out.enqueue(encode.encode(text.decode(chunk).replace(/("type":"start"),"messageId":"[^"]*"/, "$1")));
      },
    }),
  );
  return new Response(body, { status: res.status, statusText: res.statusText, headers: res.headers });
}

/**
 * Cloudflare's free tunnel hands a response over only when it has ended, so there a reply is followed by asking for the
 * recording again and again instead of streaming it. `dls:poll` forces the same for testing.
 */
function buffered() {
  try {
    return location.hostname.endsWith(".trycloudflare.com") || localStorage.getItem("dls:poll") === "1";
  } catch {
    return false;
  }
}

const POLL_MS = 700;
const pause = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** The recorded reply as a stream built from short requests. A 204 answer means there is no recording. */
export async function polled(id: string, from: number, signal: AbortSignal | null | undefined, wait = POLL_MS): Promise<Response> {
  let at = from;
  let failures = 0;
  const ask = () => fetch(`/api/runs/${id}?poll=1&from=${at}`, { signal: signal ?? undefined, cache: "no-store" });
  let next: Response | null = await ask();
  if (next.status === 204 || !next.ok) return next;
  const encode = new TextEncoder();
  const body = new ReadableStream<Uint8Array>({
    async pull(out) {
      for (;;) {
        signal?.throwIfAborted();
        try {
          const res: Response = next ?? (await ask());
          next = null;
          if (res.status !== 200) throw new Error(`poll answered ${res.status}`);
          const text = await res.text();
          const done = res.headers.get("x-run-done") === "1";
          failures = 0;
          at += text.split("\n\n").length - 1;
          if (text) out.enqueue(encode.encode(text));
          if (done) return out.close();
          await pause(wait);
          if (text) return;
        } catch (e) {
          signal?.throwIfAborted();
          // Reads as a dropped connection, which is picked up again later.
          if (++failures > 8) throw new Error(`network error: ${(e as Error).message}`);
          await pause(wait * failures);
        }
      }
    },
  });
  return new Response(body, { headers: { "content-type": "text/event-stream" } });
}

/** Stop, New chat and steering abort this signal, and only those end the run on the server. A lost connection does not. */
function stopOnAbort(signal: AbortSignal | null | undefined, chat: string, p: Pending) {
  signal?.addEventListener("abort", () => {
    if (live.get(chat)?.id === p.id) settleRun(chat);
    cancel(p.id);
  });
}

/** Options for a DefaultChatTransport whose replies outlive the connection. `chat` names the conversation. */
export function resumable(chat: string) {
  return {
    resumeStreamIsReplay: false,
    prepareReconnectToStreamRequest: () => {
      const p = pendingRun(chat);
      return { api: p ? `/api/runs/${p.id}?from=${p.seen}` : "/api/runs/none" };
    },
    fetch: (async (url, init) => {
      if ((init?.method ?? "GET") === "GET") {
        const p = pendingRun(chat);
        if (!p) return new Response(null, { status: 204 });
        live.set(chat, p);
        stopOnAbort(init?.signal, chat, p);
        const fresh = p.seen === 0;
        const res = buffered() ? await polled(p.id, p.seen, init?.signal) : await fetch(url, init);
        if (res.status === 204) {
          settleRun(chat);
          // Say so rather than leave a question unanswered or half a reply looking finished.
          return Response.json({ error: p.answered ? "The rest of that reply is no longer available. Try again." : "The connection dropped before your message got through. Try again." }, { status: 503 });
        }
        return counted(fresh ? asNewMessage(res) : res, p);
      }
      // A new request replaces whatever was still unfinished, so that one stops.
      const old = pendingRun(chat);
      if (old) cancel(old.id);
      const p: Pending = { id: crypto.randomUUID(), seen: 0 };
      const headers = new Headers(init?.headers);
      headers.set("x-run-id", p.id);
      stopOnAbort(init?.signal, chat, p);
      // Kept before sending: a phone can sleep before the first byte of the answer arrives.
      keep(chat, p);
      const res = await fetch(url, { ...init, headers });
      if (res.ok) {
        p.answered = true;
        keep(chat, p);
      } else settleRun(chat);
      if (res.ok && buffered()) {
        const follow = await polled(p.id, 0, init?.signal);
        if (follow.status === 200) {
          // The server records the reply whether or not this response is read to its end.
          void res.body?.cancel().catch(() => {});
          return counted(follow, p);
        }
      }
      return counted(res, p);
    }) as typeof fetch,
  };
}
