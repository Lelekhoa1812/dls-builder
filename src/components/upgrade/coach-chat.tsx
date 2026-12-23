"use client";
import { useChat } from "@ai-sdk/react";
import { DefaultChatTransport, getToolName, isToolUIPart, lastAssistantMessageIsCompleteWithToolCalls, type UIMessage } from "ai";
import { ArrowUp, Check, Sparkles, Square, SquarePen } from "lucide-react";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { Markdown } from "@/components/squad/ai/message-view";
import { QuestionDock, type AskQuestion } from "@/components/squad/ai/question-dock";
import { hasStuckTool, sanitizeStored } from "@/lib/chat/history";
import type { Goal } from "@/lib/dls/coach";
import type { Build } from "@/lib/dls/upgrade";

const KEY = "dls:coach-chat:v1";
const KEEP = 30;
const SEND = 20;
/** Questions and plans the model may chain on its own before it has to wait for the user. */
const MAX_AUTO = 12;

export type CoachPlanOutput = { playerId: number; goal: Goal; now: Build };
export type CoachContext = { playerId: number | null; goal: Goal | null; now: Build | null };

const load = (): UIMessage[] => {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? "[]");
    return Array.isArray(v) ? v : [];
  } catch {
    return [];
  }
};
const save = (m: UIMessage[]) => {
  try {
    localStorage.setItem(KEY, JSON.stringify(m.slice(-KEEP)));
  } catch {}
};

function errorText(e: Error) {
  try {
    const j = JSON.parse(e.message) as { error?: string };
    if (j.error) return j.error;
  } catch {}
  if (/failed to fetch|load failed|network/i.test(e.message)) return "The connection dropped. Check you're online, then try again.";
  return e.message && e.message.length < 200 ? e.message : "Something went wrong. Please try again.";
}

const toolCalls = (messages: UIMessage[]) => {
  const from = messages.map((m) => m.role).lastIndexOf("user");
  return messages.slice(from + 1).reduce((n, m) => n + m.parts.filter(isToolUIPart).length, 0);
};

// The request body is read from this bridge at send time, so it always carries the page's current card and plan.
const bridge: { context: CoachContext; saved: () => Record<string, unknown>; askedFrom: number | null } = { context: { playerId: null, goal: null, now: null }, saved: () => ({}), askedFrom: null };
/** Remembers the card a question was sent from, so a late answer does not pull the user back to it. */
const askedOn = (id: number | null) => {
  bridge.askedFrom = id;
};
const transport = new DefaultChatTransport({
  api: "/api/upgrade-chat",
  prepareSendMessagesRequest: ({ messages }) => {
    const recent = messages.slice(-SEND);
    return { body: { messages: recent.slice(Math.max(0, recent.findIndex((m) => m.role === "user"))), state: { ...bridge.context, saved: bridge.saved() } } };
  },
});

export function CoachChat({ context, readSaved, playerName, onPlan }: { context: CoachContext; readSaved: () => Record<string, unknown>; playerName?: string; onPlan: (p: CoachPlanOutput, askedFrom: number | null) => void }) {
  useEffect(() => {
    bridge.context = context;
    bridge.saved = readSaved;
  });
  const { messages, setMessages, sendMessage, addToolOutput, status, error, stop, regenerate, clearError } = useChat({
    id: "dls-upgrade-coach",
    transport,
    sendAutomaticallyWhen: (o) => lastAssistantMessageIsCompleteWithToolCalls(o) && toolCalls(o.messages) < MAX_AUTO,
  });

  const [input, setInput] = useState("");
  const [hydrated, setHydrated] = useState(false);
  // Plans already on the page. Ones from a restored chat are never replayed over what the user has now.
  const applied = useRef(new Set<string>());
  const scroller = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const stored = sanitizeStored(load(), true);
    for (const m of stored) for (const p of m.parts) if (isToolUIPart(p)) applied.current.add(p.toolCallId);
    if (stored.length) setMessages(stored);
    // eslint-disable-next-line react-hooks/set-state-in-effect -- localStorage only exists after mount
    setHydrated(true);
  }, [setMessages]);

  useEffect(() => {
    if (!hydrated) return;
    for (const m of messages) {
      for (const p of m.parts) {
        if (!isToolUIPart(p) || getToolName(p) !== "plan_upgrade" || p.state !== "output-available" || applied.current.has(p.toolCallId)) continue;
        applied.current.add(p.toolCallId);
        const out = p.output as Partial<CoachPlanOutput>;
        if (out.playerId && out.goal && out.now) onPlan(out as CoachPlanOutput, bridge.askedFrom);
      }
    }
    if (status === "ready" || status === "error") {
      if (hasStuckTool(messages)) setMessages(sanitizeStored(messages, true));
      else save(messages);
    }
  }, [messages, status, hydrated, onPlan, setMessages]);

  useEffect(() => {
    const el = scroller.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [messages, status, error]);

  const busy = status === "submitted" || status === "streaming";
  const last = messages[messages.length - 1];
  const pending = (() => {
    if (last?.role !== "assistant") return null;
    for (const p of last.parts) {
      if (!isToolUIPart(p) || getToolName(p) !== "ask_user" || p.state !== "input-available") continue;
      const questions = (p.input as { questions?: AskQuestion[] } | undefined)?.questions;
      if (questions?.length) return { toolCallId: p.toolCallId, questions };
    }
    return null;
  })();

  const send = (text: string) => {
    const t = text.trim();
    if (!t || busy || pending) return;
    setInput("");
    clearError();
    askedOn(context.playerId);
    void sendMessage({ text: t.slice(0, 1000) });
  };
  const answer = (answers: Record<string, string | string[]> | null) => {
    if (!pending) return;
    const output = answers ? { answers } : { skipped: true, note: "The user skipped. Do not ask again: choose sensibly and say what you assumed." };
    askedOn(context.playerId);
    addToolOutput({ tool: "ask_user", toolCallId: pending.toolCallId, output } as never);
  };
  const reset = () => {
    void stop();
    clearError();
    setMessages([]);
    save([]);
    applied.current.clear();
  };

  const suggestions = playerName
    ? [`Make ${playerName} as fast as possible`, "Ask me questions and recommend a plan", "I've already upgraded this card. What next?", "Physical or Technical for this card?"]
    : ["Help me choose how to upgrade a player", "I've got a half-upgraded striker. What next?", "What's the difference between Physical and Technical?"];

  return (
    <section aria-label="Upgrade coach" className="flex h-[min(72dvh,640px)] min-h-96 flex-col rounded-xl border border-line bg-panel lg:h-[min(calc(100dvh-7rem),680px)]">
      <header className="flex items-center gap-2 border-b border-line py-1 pl-3 pr-1">
        <Sparkles className="size-4 text-accent" />
        <h2 className="flex-1 py-2 font-display text-lg font-bold uppercase tracking-wide">Ask the coach</h2>
        {messages.length > 0 && (
          <button type="button" onClick={reset} aria-label="New chat" title="New chat" className="grid size-11 place-items-center rounded-md text-ink-2 hover:bg-hover hover:text-ink">
            <SquarePen className="size-4" />
          </button>
        )}
      </header>

      <div ref={scroller} aria-live="polite" aria-busy={busy} className="min-h-0 flex-1 space-y-3 overflow-y-auto overscroll-contain p-3">
        {messages.length === 0 && (
          <div>
            <p className="text-sm text-ink-2">Say what you want this card to become, or tell me how far you have already upgraded it.</p>
            <ul className="mt-3 space-y-1.5">
              {suggestions.map((s) => (
                <li key={s}>
                  <button type="button" onClick={() => send(s)} className="min-h-11 w-full rounded-lg border border-line bg-raised px-3 py-2 text-left text-sm text-ink-2 hover:border-line-strong hover:text-ink">{s}</button>
                </li>
              ))}
            </ul>
          </div>
        )}
        {messages.map((m) => (
          <div key={m.id} className={m.role === "user" ? "flex justify-end" : "space-y-1.5"}>
            {m.parts.map((p, i) => {
              if (p.type === "text" && p.text.trim()) {
                return m.role === "user" ? (
                  <p key={i} className="max-w-[85%] whitespace-pre-wrap rounded-xl bg-accent-soft px-3 py-2 text-sm text-ink">{p.text}</p>
                ) : (
                  <div key={i} className="text-sm"><Markdown text={p.text} /></div>
                );
              }
              if (!isToolUIPart(p)) return null;
              const name = getToolName(p);
              const out = (p.state === "output-available" ? p.output : null) as { error?: string; playerId?: number; card?: { name: string }; plannedOvr?: number; cards?: unknown[]; ignoredStats?: string } | null;
              if (name === "ask_user") return out ? <p key={i} className="text-xs text-ink-3">Thanks, noted your answers.</p> : null;
              return (
                <div key={i}>
                <p className="flex items-center gap-1.5 text-xs text-ink-3">
                  {out ? <Check className="size-3.5 shrink-0 text-great" /> : <span className="size-1.5 shrink-0 animate-pulse rounded-full bg-accent" />}
                  {name === "find_player"
                    ? out ? `Found ${out.cards?.length ?? 0} cards` : "Searching cards"
                    : out ? (out.error ?? `Plan saved: ${out.card?.name}, ${out.plannedOvr?.toFixed(1)} OVR`) : "Working out the plan"}
                  {name === "plan_upgrade" && out?.playerId && out.playerId !== context.playerId && <Link href={`/upgrade?p=${out.playerId}`} className="ml-auto min-h-8 font-semibold text-accent underline">Open</Link>}
                </p>
                {out?.ignoredStats && <p className="mt-0.5 text-xs text-fair">{out.ignoredStats}</p>}
                </div>
              );
            })}
          </div>
        ))}
        {status === "submitted" && <p className="text-xs text-ink-3">Thinking…</p>}
        {error && (
          <div role="alert" className="rounded-lg border border-low/40 bg-low/10 px-3 py-2 text-sm text-low">
            <p>{errorText(error)}</p>
            <button type="button" onClick={() => { clearError(); askedOn(context.playerId); void regenerate(); }} className="mt-1 min-h-8 font-semibold underline">Try again</button>
          </div>
        )}
      </div>

      {pending && <QuestionDock key={pending.toolCallId} questions={pending.questions} onDone={answer} />}

      <form onSubmit={(e) => { e.preventDefault(); send(input); }} className="border-t border-line p-2.5">
        <div className="flex items-end gap-2 rounded-xl border border-line bg-sunk py-1 pl-2.5 pr-1 focus-within:border-accent focus-within:ring-2 focus-within:ring-accent/25">
          <textarea
            value={input}
            rows={1}
            maxLength={1000}
            disabled={!!pending}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
                e.preventDefault();
                send(input);
              }
            }}
            placeholder={pending ? "Answer above, or skip" : "e.g. more pace, keep passing"}
            aria-label="Message the upgrade coach"
            className="field-sizing-content max-h-28 min-h-10 min-w-0 flex-1 resize-none bg-transparent py-2 text-base placeholder:text-ink-3 disabled:opacity-60"
          />
          {busy ? (
            <button type="button" onClick={() => void stop()} aria-label="Stop" className="grid size-10 shrink-0 place-items-center rounded-lg bg-raised text-ink hover:bg-hover"><Square className="size-3.5 fill-current" /></button>
          ) : (
            <button type="submit" disabled={!input.trim() || !!pending} aria-label="Send" className="grid size-10 shrink-0 place-items-center rounded-lg bg-accent text-accent-ink disabled:opacity-40"><ArrowUp className="size-4" /></button>
          )}
        </div>
        <p className="mt-1.5 px-1 text-[11px] text-ink-3">AI can be wrong. The planner does the numbers.</p>
      </form>
    </section>
  );
}
