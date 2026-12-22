"use client";
import { ArrowRight, ChevronLeft, ChevronRight, Pencil } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { cn } from "@/lib/utils";

export type AskQuestion = { id: string; header?: string; question: string; options: { label: string; description?: string }[]; multiSelect?: boolean };
type Answer = string | string[];

const RECOMMENDED = /\(recommended\)/i;
const clean = (l: string) => l.replace(/\s*\(recommended\)\s*/i, " ").trim();

/**
 * Interactive question card, pinned above the composer. One question at a time with a pager; picking an option
 * answers and moves on, "Something else" takes free text, Skip leaves a question unanswered. Fully keyboard
 * operable: A-D pick an option, arrows page, Enter confirms free text.
 */
export function QuestionDock({ questions, onDone }: { questions: AskQuestion[]; onDone: (answers: Record<string, Answer> | null) => void }) {
  const [i, setI] = useState(0);
  const [answers, setAnswers] = useState<Record<string, Answer>>({});
  const [other, setOther] = useState("");
  const [typing, setTyping] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const q = questions[i];
  const letters = "ABCD";

  useEffect(() => {
    rootRef.current?.focus();
  }, [i]);

  const finish = (next: Record<string, Answer>) => {
    const answered = Object.keys(next).length;
    onDone(answered ? next : null);
  };
  const advance = (next: Record<string, Answer>) => {
    setOther("");
    setTyping(false);
    if (i < questions.length - 1) {
      setAnswers(next);
      setI(i + 1);
    } else finish(next);
  };
  const choose = (rawLabel: string) => {
    const label = clean(rawLabel);
    if (q.multiSelect) {
      const cur = (answers[q.id] as string[] | undefined) ?? [];
      setAnswers({ ...answers, [q.id]: cur.includes(label) ? cur.filter((x) => x !== label) : [...cur, label] });
    } else advance({ ...answers, [q.id]: label });
  };
  const skip = () => {
    const { [q.id]: _drop, ...rest } = answers;
    void _drop;
    advance(rest);
  };
  const submitOther = () => {
    const t = other.trim();
    if (!t) return;
    const cur = answers[q.id];
    advance({ ...answers, [q.id]: q.multiSelect ? [...((cur as string[] | undefined) ?? []), t] : t });
  };
  const picked = (l: string) => (Array.isArray(answers[q.id]) ? (answers[q.id] as string[]).includes(clean(l)) : answers[q.id] === clean(l));

  return (
    <div
      ref={rootRef}
      tabIndex={-1}
      role="group"
      aria-label={`Question ${i + 1} of ${questions.length}`}
      onKeyDown={(e) => {
        // Cmd/Ctrl+C on the text must copy, not pick option C.
        if (typing || e.metaKey || e.ctrlKey || e.altKey) return;
        const idx = letters.indexOf(e.key.toUpperCase());
        if (e.key.length === 1 && idx >= 0 && idx < q.options.length) choose(q.options[idx].label);
        if (e.key === "ArrowRight" && i < questions.length - 1) setI(i + 1);
        if (e.key === "ArrowLeft" && i > 0) setI(i - 1);
      }}
      className="mx-3 mb-2 flex max-h-[46dvh] flex-col overflow-hidden rounded-xl border border-line-strong bg-panel p-3 shadow-card outline-none focus-visible:border-accent"
    >
      {q.header && <p className="mb-1 text-[11px] font-semibold uppercase tracking-wider text-ink-3">{q.header}</p>}
      <p className="text-sm font-medium leading-snug text-ink">{q.question}</p>
      <ul className="mt-2.5 min-h-0 flex-1 space-y-1.5 overflow-y-auto overscroll-contain">
        {q.options.map((o, oi) => {
          const rec = RECOMMENDED.test(o.label);
          return (
            <li key={o.label}>
              <button
                type="button"
                onClick={() => choose(o.label)}
                aria-pressed={q.multiSelect ? picked(o.label) : undefined}
                className={cn("flex w-full items-start gap-2.5 rounded-lg border px-2.5 py-2 text-left transition-colors hover:border-line-strong hover:bg-hover", picked(o.label) ? "border-accent bg-accent-soft" : rec ? "border-line bg-raised" : "border-transparent")}
              >
                <span className="mt-0.5 grid size-5 shrink-0 place-items-center rounded bg-sunk text-[11px] font-bold text-ink-3">{letters[oi]}</span>
                <span className="min-w-0 flex-1">
                  <span className="flex flex-wrap items-center gap-1.5 text-sm font-semibold text-ink">
                    {clean(o.label)}
                    {rec && <span className="rounded bg-accent-soft px-1.5 py-px text-[10px] font-semibold text-accent">Recommended</span>}
                  </span>
                  {o.description && <span className="block text-xs text-ink-3 [@media(max-height:600px)]:hidden">{o.description}</span>}
                </span>
                <ArrowRight className="mt-1 size-3.5 shrink-0 text-ink-3" />
              </button>
            </li>
          );
        })}
        <li>
          <div className="flex items-center gap-2.5 rounded-lg px-2.5 py-1.5">
            <span className="grid size-5 shrink-0 place-items-center rounded bg-sunk text-ink-3"><Pencil className="size-3" /></span>
            <input
              value={other}
              onChange={(e) => setOther(e.target.value)}
              onFocus={() => setTyping(true)}
              onBlur={() => setTyping(false)}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  submitOther();
                }
              }}
              maxLength={200}
              placeholder="Something else"
              aria-label="Something else: type your own answer"
              className="h-8 min-w-0 flex-1 bg-transparent text-sm outline-none focus-visible:underline focus-visible:decoration-accent placeholder:text-ink-3"
            />
            {other.trim() && <button type="button" onClick={submitOther} className="h-7 rounded-md bg-accent px-2 text-xs font-semibold text-accent-ink">Send</button>}
          </div>
        </li>
      </ul>
      <div className="mt-2 flex items-center justify-between text-xs text-ink-3">
        <span className="flex items-center gap-1">
          <button type="button" aria-label="Previous question" disabled={i === 0} onClick={() => setI(i - 1)} className="grid size-6 place-items-center rounded hover:bg-hover disabled:opacity-30"><ChevronLeft className="size-4" /></button>
          {i + 1} of {questions.length}
          <button type="button" aria-label="Next question" disabled={i >= questions.length - 1} onClick={() => setI(i + 1)} className="grid size-6 place-items-center rounded hover:bg-hover disabled:opacity-30"><ChevronRight className="size-4" /></button>
        </span>
        <span className="flex items-center gap-2">
          {q.multiSelect && <button type="button" onClick={() => advance(answers)} className="h-7 rounded-md bg-accent px-2.5 text-xs font-semibold text-accent-ink">Next</button>}
          <button type="button" onClick={skip} className="h-7 rounded-md px-2 font-semibold hover:bg-hover hover:text-ink">Skip</button>
        </span>
      </div>
    </div>
  );
}
