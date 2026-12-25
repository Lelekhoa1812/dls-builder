"use client";
import { useChat } from "@ai-sdk/react";
import { DefaultChatTransport, isToolUIPart, type UIMessage } from "ai";
import { ArrowUp, Sparkles, Square, SquarePen, X } from "lucide-react";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Markdown } from "@/components/squad/ai/message-view";
import { agentFor, type AgentMeta } from "@/lib/agents/meta";
import type { AgentView } from "@/lib/agents/types";
import { hasStuckTool, sanitizeStored } from "@/lib/chat/history";
import { cancelRun, pendingRun, resumable, settleRun } from "@/lib/chat/resumable";
import { useResume } from "@/lib/chat/use-resume";
import { cn } from "@/lib/utils";

const chip = "min-h-10 rounded-full border border-line bg-raised px-3.5 text-left text-sm font-semibold text-ink-2 hover:border-accent hover:text-ink";
/** Only paths on this site are ever followed. */
const internal = (href?: string) => (href && /^\/(?![/\\])[^\\\s]*$/.test(href) ? href : null);
/** Model prose carries no links of its own: the cards under it have the real ones. */
const unlinked = (text: string) => text.replace(/\[([^\]]*)\]\([^)]*\)/g, "$1").replace(/https?:\/\/\S+/g, "");

// Read at send time, so a message always carries the page the user is looking at.
const bridge = { path: "/", search: "" };
const transports = new Map<string, DefaultChatTransport<UIMessage>>();
const transportFor = (id: string) => {
  let t = transports.get(id);
  if (!t) {
    t = new DefaultChatTransport({
      api: `/api/agents/${id}`,
      ...resumable(`agent-${id}`),
      prepareSendMessagesRequest: ({ messages }) => {
        const recent = messages.slice(-16);
        return { body: { messages: recent.slice(Math.max(0, recent.findIndex((m) => m.role === "user"))), page: { ...bridge } } };
      },
    });
    transports.set(id, t);
  }
  return t;
};

function errorText(e: Error) {
  try {
    const j = JSON.parse(e.message) as { error?: string };
    if (j.error) return j.error;
  } catch {}
  return /failed to fetch|load failed|network/i.test(e.message) ? "The connection dropped. Check you're online, then try again." : "Something went wrong. Please try again.";
}

function View({ v, onFollow }: { v: AgentView; onFollow: () => void }) {
  const href = internal(v.href);
  if (v.error) return <p className="text-xs text-fair">{v.error}</p>;
  if (!v.players?.length && !v.facts?.length && !href) return null;
  return (
    <div className="rounded-lg border border-line bg-raised p-2.5 text-sm">
      {!!v.facts?.length && (
        <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-0.5 text-xs">
          {v.facts.map(([k, x], i) => (
            <div key={i} className="contents">
              <dt className="text-ink-3">{k}</dt>
              <dd className="tabular">{x}</dd>
            </div>
          ))}
        </dl>
      )}
      {!!v.players?.length && (
        <ul className={cn("divide-y divide-line", v.facts?.length && "mt-2 border-t border-line")}>
          {v.players.map((p) => (
            <li key={p.id}>
              <Link href={`/players/${p.id}`} onClick={onFollow} className="flex min-h-11 items-center gap-2 py-1 hover:text-accent">
                <span className="w-9 shrink-0 text-xs font-semibold text-ink-3">{p.pos}</span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-semibold">{p.name}</span>
                  {p.note && <span className="block truncate text-xs text-ink-3">{p.note}</span>}
                </span>
                <span className="font-display text-lg font-bold tabular">{p.ovr}</span>
              </Link>
            </li>
          ))}
        </ul>
      )}
      {href && <Link href={href} onClick={onFollow} className="mt-1 inline-flex min-h-10 items-center font-semibold text-accent underline">{v.hrefLabel ?? "Show on the page"}</Link>}
    </div>
  );
}

function Chat({ meta, active, open, onClose, onBusy }: { meta: AgentMeta; active: boolean; open: boolean; onClose: () => void; onBusy: (id: string, busy: boolean) => void }) {
  const pathname = usePathname();
  const params = useSearchParams();
  const router = useRouter();
  const search = params.toString();
  useEffect(() => {
    if (!active) return;
    bridge.path = pathname;
    bridge.search = search;
  });
  const transport = useMemo(() => transportFor(meta.id), [meta.id]);
  const key = `dls:agent:${meta.id}:v1`;
  const { messages, setMessages, sendMessage, status, error, stop, regenerate, resumeStream, clearError } = useChat({
    id: `dls-agent-${meta.id}`,
    transport,
    onFinish: ({ isDisconnect }) => {
      if (!isDisconnect) settleRun(`agent-${meta.id}`);
    },
  });
  const [input, setInput] = useState("");
  const [hydrated, setHydrated] = useState(false);
  const followed = useRef(new Set<string>());
  const scroller = useRef<HTMLDivElement>(null);
  const box = useRef<HTMLTextAreaElement>(null);
  const busy = status === "submitted" || status === "streaming";

  useEffect(() => {
    try {
      const stored = sanitizeStored(JSON.parse(sessionStorage.getItem(key) ?? "[]") as UIMessage[], true);
      for (const m of stored) for (const p of m.parts) if (isToolUIPart(p)) followed.current.add(p.toolCallId);
      if (stored.length) setMessages(stored);
    } catch {}
    // eslint-disable-next-line react-hooks/set-state-in-effect -- storage only exists after mount
    setHydrated(true);
  }, [key, setMessages]);

  useResume(`agent-${meta.id}`, { ready: hydrated, status, clearError, resumeStream });
  useEffect(() => onBusy(meta.id, busy), [meta.id, busy, onBusy]);
  useEffect(() => {
    if (!hydrated) return;
    for (const m of messages) {
      for (const p of m.parts) {
        if (!isToolUIPart(p) || p.state !== "output-available" || followed.current.has(p.toolCallId)) continue;
        followed.current.add(p.toolCallId);
        const v = p.output as AgentView;
        const href = v.navigate ? internal(v.href) : null;
        // A reply finishing after the user has moved on must not drag them back.
        if (href && active) router.push(href, { scroll: false });
      }
    }
    if (status === "submitted") {
      try {
        sessionStorage.setItem(key, JSON.stringify(messages.slice(-20)));
      } catch {}
    }
    if (status === "ready" || (status === "error" && !pendingRun(`agent-${meta.id}`))) {
      if (hasStuckTool(messages)) setMessages(sanitizeStored(messages, true));
      else
        try {
          sessionStorage.setItem(key, JSON.stringify(messages.slice(-20)));
        } catch {}
    }
  }, [messages, status, hydrated, key, router, setMessages, active, meta.id]);

  useEffect(() => {
    const el = scroller.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [messages, status, error, open]);

  useEffect(() => {
    // Not on touch screens, where focusing would throw the keyboard over the suggestions.
    if (open && window.matchMedia("(pointer: fine)").matches) box.current?.focus();
  }, [open]);

  const send = (text: string) => {
    const t = text.trim();
    if (!t || busy) return;
    // A tapped suggestion leaves a half-typed message alone.
    if (text === input) setInput("");
    clearError();
    void sendMessage({ text: t.slice(0, 500) });
  };
  // On a phone the sheet covers the page, so following a link closes it.
  const follow = () => {
    if (window.matchMedia("(max-width: 639px)").matches) onClose();
  };
  const last = messages[messages.length - 1];
  const replies =
    messages.length === 0
      ? meta.suggestions(pathname, new URLSearchParams(search))
      : !busy && !error && last?.role === "assistant"
        ? (last.parts.flatMap((p) => (isToolUIPart(p) && p.state === "output-available" ? [(p.output as AgentView).replies ?? []] : [])).at(-1) ?? []).slice(0, 4)
        : [];

  return (
    <section
      role="dialog"
      aria-label={meta.title}
      hidden={!open}
      onKeyDown={(e) => e.key === "Escape" && onClose()}
      className="fixed inset-x-0 bottom-0 z-50 flex h-[82dvh] flex-col rounded-t-2xl border border-line-strong bg-panel shadow-[0_18px_60px_rgba(0,0,0,0.45)] sm:inset-x-auto sm:bottom-4 sm:right-4 sm:h-[min(640px,calc(100dvh-96px))] sm:w-[400px] sm:rounded-2xl [&[hidden]]:hidden"
    >
      <header className="flex items-center gap-2 border-b border-line py-1 pl-3 pr-1">
        <Sparkles className="size-4 text-accent" />
        <h2 className="flex-1 py-2 font-display text-lg font-bold uppercase tracking-wide">{meta.title}</h2>
        {messages.length > 0 && (
          <button type="button" onClick={() => { void stop(); cancelRun(`agent-${meta.id}`); clearError(); setMessages([]); followed.current.clear(); try { sessionStorage.removeItem(key); } catch {} }} aria-label="New chat" title="New chat" className="grid size-11 place-items-center rounded-md text-ink-2 hover:bg-hover hover:text-ink">
            <SquarePen className="size-4" />
          </button>
        )}
        <button type="button" onClick={onClose} aria-label="Close" className="grid size-11 place-items-center rounded-md text-ink-2 hover:bg-hover hover:text-ink">
          <X className="size-4" />
        </button>
      </header>
      <div ref={scroller} aria-live="polite" aria-busy={busy} className="min-h-0 flex-1 space-y-3 overflow-y-auto overscroll-contain p-3">
        {messages.length === 0 && <p className="w-fit max-w-[90%] rounded-xl rounded-tl-sm bg-raised px-3 py-2 text-sm">{meta.intro}</p>}
        {messages.map((m) => (
          <div key={m.id} className={m.role === "user" ? "flex justify-end" : "space-y-1.5"}>
            {m.parts.map((p, i) => {
              if (p.type === "text" && p.text.trim()) {
                return m.role === "user" ? (
                  <p key={i} className="max-w-[85%] whitespace-pre-wrap rounded-xl bg-accent-soft px-3 py-2 text-sm">{p.text}</p>
                ) : (
                  <div key={i} className="text-sm"><Markdown text={unlinked(p.text)} /></div>
                );
              }
              if (!isToolUIPart(p)) return null;
              if (p.state === "output-available") return <View key={i} v={p.output as AgentView} onFollow={follow} />;
              return p.state === "output-error" ? null : <p key={i} className="text-xs text-ink-3">Looking that up…</p>;
            })}
          </div>
        ))}
        {status === "submitted" && <p className="text-xs text-ink-3">Thinking…</p>}
        {error && (
          <div role="alert" className="rounded-lg border border-low/40 bg-low/10 px-3 py-2 text-sm text-low">
            <p>{errorText(error)}</p>
            <button type="button" onClick={() => { clearError(); void regenerate(); }} className="mt-1 min-h-8 font-semibold underline">Try again</button>
          </div>
        )}
        {replies.length > 0 && (
          <div role="group" aria-label="Suggested replies" className="flex flex-wrap gap-2">
            {replies.map((r) => (
              <button key={r} type="button" onClick={() => send(r)} className={chip}>{r}</button>
            ))}
          </div>
        )}
      </div>
      <form onSubmit={(e) => { e.preventDefault(); send(input); }} className="border-t border-line p-2.5 pb-[max(0.625rem,env(safe-area-inset-bottom))]">
        <div className="flex items-end gap-2 rounded-xl border border-line bg-sunk py-1 pl-2.5 pr-1 focus-within:border-accent focus-within:ring-2 focus-within:ring-accent/25">
          <textarea
            ref={box}
            value={input}
            rows={1}
            maxLength={500}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
                e.preventDefault();
                send(input);
              }
            }}
            placeholder="Ask anything about this page"
            aria-label={`Message the ${meta.title}`}
            className="field-sizing-content max-h-28 min-h-10 min-w-0 flex-1 resize-none bg-transparent py-2 text-base placeholder:text-ink-3"
          />
          {busy ? (
            <button type="button" onClick={() => void stop()} aria-label="Stop" className="grid size-10 shrink-0 place-items-center rounded-lg bg-raised hover:bg-hover"><Square className="size-3.5 fill-current" /></button>
          ) : (
            <button type="submit" disabled={!input.trim()} aria-label="Send" className="grid size-10 shrink-0 place-items-center rounded-lg bg-accent text-accent-ink disabled:opacity-40"><ArrowUp className="size-4" /></button>
          )}
        </div>
        <p className="mt-1.5 px-1 text-[11px] text-ink-3">AI can be wrong. Figures in the cards come from the database.</p>
      </form>
    </section>
  );
}

/** The page agent: a button in the corner of the pages that have one. */
export function AgentDock() {
  const meta = agentFor(usePathname());
  const [openFor, setOpenFor] = useState<string | null>(null);
  // Every agent used on this visit stays mounted, so moving to another page does not cut off its reply.
  const [used, setUsed] = useState<AgentMeta[]>([]);
  if (meta && !used.some((m) => m.id === meta.id)) setUsed([...used, meta]);
  const [busy, setBusy] = useState<Record<string, boolean>>({});
  const onBusy = useCallback((id: string, on: boolean) => setBusy((b) => (!!b[id] === on ? b : { ...b, [id]: on })), []);
  const launcher = useRef<HTMLButtonElement>(null);
  const closed = useRef(false);
  useEffect(() => {
    if (closed.current && !openFor) launcher.current?.focus();
    closed.current = !!openFor;
  }, [openFor]);
  const open = !!meta && openFor === meta.id;
  return (
    <>
      {meta && !open && (
        <button ref={launcher} type="button" onClick={() => setOpenFor(meta.id)} className="fixed bottom-[max(1rem,env(safe-area-inset-bottom))] right-4 z-40 flex min-h-12 items-center gap-2 rounded-full bg-accent px-4 font-semibold text-accent-ink shadow-[0_8px_30px_rgba(0,0,0,0.35)]">
          <Sparkles className={cn("size-4", busy[meta.id] && "animate-pulse")} /> {meta.title}
          {busy[meta.id] && <span className="text-xs font-normal">working…</span>}
        </button>
      )}
      {/* One per agent, so each has its own conversation. */}
      {used.map((m) => (
        <Chat key={m.id} meta={m} active={m.id === meta?.id} open={open && m.id === meta?.id} onClose={() => setOpenFor(null)} onBusy={onBusy} />
      ))}
    </>
  );
}
