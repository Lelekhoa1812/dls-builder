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
        const res = await fetch(url, init);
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
      return counted(res, p);
    }) as typeof fetch,
  };
}
