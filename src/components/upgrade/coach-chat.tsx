"use client";
import { Chat, useChat } from "@ai-sdk/react";
import { DefaultChatTransport, getToolName, isToolUIPart, lastAssistantMessageIsCompleteWithToolCalls, type UIMessage } from "ai";
import { ArrowUp, Check, Sparkles, Square, SquarePen } from "lucide-react";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { Markdown } from "@/components/squad/ai/message-view";
import { QuestionDock, type AskQuestion } from "@/components/squad/ai/question-dock";
import { hasStuckTool, sanitizeStored } from "@/lib/chat/history";
import { cancelRun, pendingRun, resumable, settleRun } from "@/lib/chat/resumable";
import { useResume } from "@/lib/chat/use-resume";
import { heardStats, mentionedStats, type Advice, type Goal } from "@/lib/dls/coach";
import { STAT_LABELS, type StatKey } from "@/lib/dls/stats";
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

type ToolOut = { error?: string; playerId?: number; role?: string; card?: { name: string; ovrNow?: number }; plannedOvr?: number; cards?: unknown[]; ignoredStats?: string; aimFor?: string[]; advice?: Advice; askNext?: AskQuestion[] };
/** Starts the message that carries the interview answers, and marks the interview as done. */
const ANSWERS = "My answers:";
/** A tappable thing to say next. `label` is what the button reads; `text` is what is sent, or with `fill`, what is started for the user to finish. */
type Reply = { label: string; text: string; fill?: boolean };

const SESSION: Reply = { label: "I've done a session", text: "I've done some coaching sessions on this card." };

/** What the user would most likely say next, from the last plan in the conversation. Built here so it never costs a model call. */
function followUps(messages: UIMessage[], playerId: number | null, styles: string[]): Reply[] {
  let plan: ToolOut | undefined;
  for (const m of messages) for (const p of m.parts) if (isToolUIPart(p) && p.state === "output-available" && (getToolName(p) === "plan_upgrade" || getToolName(p) === "find_player") && (p.output as ToolOut).advice) plan = p.output as ToolOut;
  const latest = [...messages].reverse().find((m) => m.role === "user")?.parts.find((p) => p.type === "text");
  // Stats mentioned without numbers ("a third went to passing"): start those sentences.
  const owed = playerId && latest?.type === "text" ? mentionedStats("CM", latest.text).concat(mentionedStats("GK", latest.text)) : [];
  if (owed.length) return owed.slice(0, 4).map((k) => ({ label: `${STAT_LABELS[k].long} is now…`, text: `${STAT_LABELS[k].long} is now `, fill: true }));
  if (!plan || (playerId && plan.playerId !== playerId)) {
    return [{ label: "Ask me some questions", text: "Ask me a few questions and recommend a plan." }, ...(playerId ? [SESSION] : [])];
  }
  const said = new Set(messages.filter((m) => m.role === "user").flatMap((m) => m.parts.map((p) => (p.type === "text" ? p.text : ""))));
  // While sessions are being reported, start the sentence for the stats not yet given.
  const lastSaid = [...messages].reverse().find((m) => m.role === "user")?.parts.find((p) => p.type === "text");
  const reported = lastSaid?.type === "text" ? heardStats(lastSaid.text) : {};
  if (lastSaid?.type === "text" && (lastSaid.text === SESSION.text || Object.keys(reported).length)) {
    const given = heardStats([...said].join(". "));
    const fills: Reply[] = (plan.aimFor ?? [])
      .map((line) => line.split(/\s+\d/)[0])
      .filter((stat) => !Object.keys(given).some((k) => STAT_LABELS[k as StatKey].long === stat))
      .slice(0, 3)
      .map((stat) => ({ label: `${stat} is now…`, text: `${stat} is now `, fill: true }));
    return lastSaid.text === SESSION.text ? fills : [{ label: "That's all, what next?", text: "That's all of them. What should I train next?" }, ...fills];
  }
  const other = styles.find((s) => s !== plan.role);
  const nudge = Math.floor(plan.card?.ovrNow ?? 0) + 3;
  return [
    { label: "Why that coach?", text: "Physical or Technical for this style, and why?" },
    ...(other ? [{ label: `Try ${other}`, text: `What if I make them a ${other} instead?` }] : []),
    SESSION,
    ...(plan.card?.ovrNow && (plan.plannedOvr ?? 0) > nudge ? [{ label: `Just reach ${nudge}`, text: `I only want to reach ${nudge} overall.` }] : []),
  ].filter((r) => r.text === SESSION.text || !said.has(r.text));
}

/** The coach's read, drawn from the planner's figures rather than the model's words. */
function AdviceCard({ name, a }: { name?: string; a: Advice }) {
  const rows: [string, string][] = [
    ["Strong", a.strengths.join(", ")],
    ["Weak", a.gaps.join(", ")],
    ["Build", `${a.style}, ${a.ovrNow.toFixed(1)} → ${a.plannedOvr.toFixed(1)} OVR`],
    ["Next", a.nextCoach],
    ["Aim for", a.targets.join(", ")],
  ];
  return (
    <div className="mt-1.5 rounded-lg border border-line bg-raised p-2.5">
      <p className="text-sm font-semibold">{name}: my read</p>
      <dl className="mt-1 grid grid-cols-[auto_1fr] gap-x-2 gap-y-0.5 text-xs">
        {rows.filter(([, v]) => v).map(([k, v]) => (
          <div key={k} className="contents">
            <dt className="text-ink-3">{k}</dt>
            <dd className="tabular text-ink">{v}</dd>
          </div>
        ))}
      </dl>
    </div>
  );
}

/** Picked options, shown as the user's side of the conversation. */
function answered(output: unknown) {
  const a = (output as { answers?: Record<string, string | string[]> } | undefined)?.answers;
  return a ? Object.values(a).flat().filter(Boolean).join(" · ") : "Skipped, you choose.";
}

const chipButton = "min-h-10 shrink-0 rounded-full border border-line bg-raised px-3.5 text-sm font-semibold text-ink-2 hover:border-accent hover:text-ink";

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
  ...resumable("coach"),
  prepareSendMessagesRequest: ({ messages }) => {
    const recent = messages.slice(-SEND);
    return { body: { messages: recent.slice(Math.max(0, recent.findIndex((m) => m.role === "user"))), state: { ...bridge.context, saved: bridge.saved() } } };
  },
});

// Held outside the component, so leaving the Upgrade page does not cut off a reply or the steps that follow it.
const chat = new Chat({
  transport,
  sendAutomaticallyWhen: (o) => lastAssistantMessageIsCompleteWithToolCalls(o) && toolCalls(o.messages) < MAX_AUTO,
  onFinish: ({ messages, isDisconnect }) => {
    if (isDisconnect) return;
    settleRun("coach");
    save(messages);
  },
});
/** Plans already put on the page. Ones from a restored chat are never replayed over what the user has now. */
const applied = new Set<string>();
let restored = false;

export function CoachChat({ context, readSaved, playerName, styles, advice, onStyle, onPlan, onShowPlan }: { context: CoachContext; readSaved: () => Record<string, unknown>; playerName?: string; styles: string[]; advice: Advice | null; onStyle: (label: string) => void; onPlan: (p: CoachPlanOutput, askedFrom: number | null) => void; onShowPlan: () => void }) {
  useEffect(() => {
    bridge.context = context;
    bridge.saved = readSaved;
  });
  const { messages, setMessages, sendMessage, addToolOutput, status, error, stop, regenerate, resumeStream, clearError } = useChat({ chat });

  const [input, setInput] = useState("");
  const [hydrated, setHydrated] = useState(false);
  const scroller = useRef<HTMLDivElement>(null);
  const box = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    if (!restored) {
      restored = true;
      const stored = sanitizeStored(load(), true);
      for (const m of stored) for (const p of m.parts) if (isToolUIPart(p)) applied.add(p.toolCallId);
      if (stored.length) setMessages(stored);
    }
    // eslint-disable-next-line react-hooks/set-state-in-effect -- localStorage only exists after mount
    setHydrated(true);
  }, [setMessages]);

  useEffect(() => {
    if (!hydrated) return;
    for (const m of messages) {
      for (const p of m.parts) {
        if (!isToolUIPart(p) || (getToolName(p) !== "plan_upgrade" && getToolName(p) !== "find_player") || p.state !== "output-available" || applied.has(p.toolCallId)) continue;
        applied.add(p.toolCallId);
        const out = p.output as Partial<CoachPlanOutput>;
        if (out.playerId && out.goal && out.now) onPlan(out as CoachPlanOutput, bridge.askedFrom);
      }
    }
    if (status === "submitted") save(messages);
    if (status === "ready" || (status === "error" && !pendingRun("coach"))) {
      if (hasStuckTool(messages)) setMessages(sanitizeStored(messages, true));
      else save(messages);
    }
  }, [messages, status, hydrated, onPlan, setMessages]);

  useEffect(() => {
    const el = scroller.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [messages, status, error]);

  useResume("coach", { ready: hydrated, status, clearError, resumeStream });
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

  // The interview after a card is studied. The page asks it, because a small model cannot be relied on to.
  const [skipped, setSkipped] = useState<string | null>(null);
  const interview = (() => {
    if (busy || pending || error || last?.role !== "assistant") return null;
    if (messages.some((m) => m.parts.some((p) => (m.role === "user" && p.type === "text" && p.text.startsWith(ANSWERS)) || (isToolUIPart(p) && getToolName(p) === "ask_user")))) return null;
    for (const p of [...last.parts].reverse()) {
      if (!isToolUIPart(p) || p.state !== "output-available") continue;
      const questions = (p.output as ToolOut).askNext;
      if (questions?.length) return p.toolCallId === skipped ? null : { id: p.toolCallId, questions };
    }
    return null;
  })();
  const interviewDone = (answers: Record<string, string | string[]> | null) => {
    if (!interview) return;
    const said = interview.questions.flatMap((q) => {
      const a = answers?.[q.id];
      return a ? [`${q.header ?? q.question}: ${[a].flat().join(", ").replace(/ \(Recommended\)/g, "")}`] : [];
    });
    // The picked style goes onto the page at once, whatever the model does with the answer.
    const style = [answers?.style ?? ""].flat().join("").replace(" (Recommended)", "");
    if (style) onStyle(style);
    if (said.length) send(`${ANSWERS} ${said.join("; ")}.`);
    else setSkipped(interview.id);
  };

  // "What next, and what should we aim for?" is answered from the planner even when the model leaves figures out.
  const asks = last?.role === "assistant" && !busy && !!advice && messages.findLast((m) => m.role === "user")?.parts.some((p) => p.type === "text" && !p.text.startsWith(ANSWERS) && /\b(which coach|what (coach|next)|next|target|aim|best)\b/i.test(p.text))
    && !last.parts.some((p) => isToolUIPart(p) && p.state === "output-available" && !!(p.output as ToolOut).advice);

  const send = (text: string) => {
    const t = text.trim();
    if (!t || busy || pending) return;
    setInput("");
    clearError();
    askedOn(context.playerId);
    void sendMessage({ text: t.slice(0, 1000) });
  };
  const replies = !busy && !pending && !error && !interview && last?.role === "assistant" ? followUps(messages, context.playerId, styles) : [];
  const tap = (r: Reply) => {
    if (!r.fill) return send(r.text);
    // Several can be started in one go: "Speed is now 96, Acceleration is now 92".
    setInput((v) => (v.trim() ? `${v.trim().replace(/[,.]$/, "")}, ${r.text}` : r.text));
    box.current?.focus();
  };
  const answer = (answers: Record<string, string | string[]> | null) => {
    if (!pending) return;
    const output = answers ? { answers } : { skipped: true, note: "The user skipped. Do not ask again: choose sensibly and say what you assumed." };
    askedOn(context.playerId);
    addToolOutput({ tool: "ask_user", toolCallId: pending.toolCallId, output } as never);
  };
  const reset = () => {
    void stop();
    cancelRun("coach");
    clearError();
    setMessages([]);
    save([]);
    applied.clear();
  };

  const openers: Reply[] = playerName
    ? [
        ...styles.map((s) => ({ label: s, text: `Make ${playerName} a ${s}.` })),
        { label: "Not sure, ask me", text: "I'm not sure how to build them. Ask me about playing style and how I use them, then recommend a plan." },
        SESSION,
      ]
    : [
        { label: "Help me choose", text: "Help me choose how to upgrade a player." },
        { label: "I'm part-way through", text: "I've got a half-upgraded player. What should I do next?" },
        { label: "Physical vs Technical?", text: "What's the difference between Physical and Technical coaches?" },
      ];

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
            <p className="w-fit max-w-[90%] rounded-xl rounded-tl-sm bg-raised px-3 py-2 text-sm text-ink">
              {playerName ? `G'day! What kind of player do you want ${playerName} to be?` : "G'day! Who are we training? Search a player above, or tell me who and what you want from them."}
            </p>
            <div className="mt-3 flex flex-wrap gap-2">
              {openers.map((r) => (
                <button key={r.label} type="button" onClick={() => send(r.text)} className={chipButton}>{r.label}</button>
              ))}
            </div>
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
              const out = (p.state === "output-available" ? p.output : null) as ToolOut | null;
              if (name === "ask_user") return out ? <div key={i} className="flex justify-end"><p className="max-w-[85%] rounded-xl bg-accent-soft px-3 py-2 text-sm text-ink">{answered(out)}</p></div> : null;
              return (
                <div key={i}>
                <p className="flex items-center gap-1.5 text-xs text-ink-3">
                  {out ? <Check className="size-3.5 shrink-0 text-great" /> : <span className="size-1.5 shrink-0 animate-pulse rounded-full bg-accent" />}
                  {name === "find_player"
                    ? out ? `Found ${out.cards?.length ?? 0} cards` : "Searching cards"
                    : out ? (out.error ?? `Plan saved: ${out.card?.name}, ${out.plannedOvr?.toFixed(1)} OVR`) : "Working out the plan"}
                  {name === "plan_upgrade" && out?.playerId && out.playerId !== context.playerId && <Link href={`/upgrade?p=${out.playerId}`} className="ml-auto min-h-8 font-semibold text-accent underline">Open</Link>}
                  {/* On a phone the plan is behind the chat tab. */}
                  {name === "plan_upgrade" && !!out?.playerId && out.playerId === context.playerId && <button type="button" onClick={onShowPlan} className="ml-auto min-h-10 font-semibold text-accent underline lg:hidden">See plan</button>}
                </p>
                {/* Once per reply: a study followed by a re-plan shows the newer figures only. */}
                {out?.advice && !m.parts.slice(i + 1).some((q) => isToolUIPart(q) && q.state === "output-available" && !!(q.output as ToolOut).advice) && <AdviceCard name={out.card?.name} a={out.advice} />}
                {out?.ignoredStats && <p className="mt-0.5 text-xs text-fair">{out.ignoredStats}</p>}
                </div>
              );
            })}
          </div>
        ))}
        {asks && advice && <AdviceCard name={playerName} a={advice} />}
        {status === "submitted" && <p className="text-xs text-ink-3">Coach is thinking…</p>}
        {error && (
          <div role="alert" className="rounded-lg border border-low/40 bg-low/10 px-3 py-2 text-sm text-low">
            <p>{errorText(error)}</p>
            <button type="button" onClick={() => { clearError(); askedOn(context.playerId); void regenerate(); }} className="mt-1 min-h-8 font-semibold underline">Try again</button>
          </div>
        )}
      </div>

      {replies.length > 0 && (
        <div role="group" aria-label="Suggested replies" className="flex gap-2 overflow-x-auto border-t border-line px-2.5 pt-2.5">
          {replies.map((r) => (
            <button key={r.label} type="button" onClick={() => tap(r)} className={chipButton}>{r.label}</button>
          ))}
        </div>
      )}

      {interview && <QuestionDock key={interview.id} questions={interview.questions} onDone={interviewDone} />}

      {pending && <QuestionDock key={pending.toolCallId} questions={pending.questions} onDone={answer} />}

      <form onSubmit={(e) => { e.preventDefault(); send(input); }} className={replies.length ? "p-2.5" : "border-t border-line p-2.5"}>
        <div className="flex items-end gap-2 rounded-xl border border-line bg-sunk py-1 pl-2.5 pr-1 focus-within:border-accent focus-within:ring-2 focus-within:ring-accent/25">
          <textarea
            ref={box}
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
            placeholder={pending ? "Answer above, or skip" : replies.length ? "Or type a reply…" : "e.g. more pace, keep passing"}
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
