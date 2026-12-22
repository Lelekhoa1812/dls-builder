"use client";
import { useState } from "react";
import { useMe } from "@/components/account/use-me";
import { errorText, sendJson } from "@/lib/fetch-json";
import type { Review } from "@/lib/dls/types";
import { cn } from "@/lib/utils";

const dateFmt = new Intl.DateTimeFormat("en-AU", { day: "numeric", month: "short", year: "numeric", timeZone: "Australia/Sydney" });

export function Reviews({ playerId, initial }: { playerId: number; initial: { items: Review[]; avg: number | null; count: number } }) {
  const [data, setData] = useState(initial);
  const [score, setScore] = useState(8);
  const [author, setAuthor] = useState("");
  const [body, setBody] = useState("");
  const [state, setState] = useState<{ kind: "idle" | "saving" | "done" | "error"; msg?: string }>({ kind: "idle" });

  const me = useMe()?.name ?? null;
  const [reported, setReported] = useState<Set<number>>(new Set());
  const report = async (id: number) => {
    setReported((s) => new Set(s).add(id));
    try {
      await sendJson(`/api/reviews/${id}/report`, "POST");
    } catch (e) {
      // Never leave "Reported" on screen for a report that did not arrive.
      setReported((s) => new Set([...s].filter((x) => x !== id)));
      setState({ kind: "error", msg: errorText(e) });
    }
  };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setState({ kind: "saving" });
    let json: typeof initial & { held?: boolean };
    try {
      json = await sendJson(`/api/players/${playerId}/reviews`, "POST", { author: me ?? author, score, body });
    } catch (e) {
      return setState({ kind: "error", msg: errorText(e) });
    }
    setData({ items: json.items, avg: json.avg, count: json.count });
    setBody("");
    setState({ kind: "done", msg: json.held ? "Thanks. Reviews with links are checked by a moderator before they appear." : "Review posted. Posting again replaces your earlier review." });
  };

  return (
    <div className="grid gap-6 lg:grid-cols-[1fr_380px]">
      <div>
        <p className="mb-4 flex items-baseline gap-3">
          <span className="font-display text-4xl font-bold tabular">{data.avg != null ? data.avg.toFixed(1) : "–"}</span>
          <span className="text-ink-2">{data.count ? `community score from ${data.count} ${data.count === 1 ? "review" : "reviews"}` : "No reviews yet. Be the first to say how this card plays."}</span>
        </p>
        <ul className="space-y-3">
          {data.items.map((r) => (
            <li key={r.id} className="rounded-xl border border-line bg-panel p-4">
              <div className="mb-1.5 flex items-center gap-3">
                <span className="grid h-7 min-w-7 place-items-center rounded-md bg-accent-soft px-1.5 font-display text-base font-bold text-accent tabular">{r.score}</span>
                <span className="font-semibold">{r.author}</span>
                <span className="ml-auto text-xs text-ink-3">{dateFmt.format(new Date(r.created_at))}</span>
                <button type="button" onClick={() => report(r.id)} disabled={reported.has(r.id)} className="min-h-11 px-1 text-xs text-ink-3 underline-offset-2 hover:text-ink hover:underline disabled:no-underline" aria-label={`Report review by ${r.author}`}>
                  {reported.has(r.id) ? "Reported" : "Report"}
                </button>
              </div>
              <p className="whitespace-pre-line text-[15px] leading-relaxed text-ink-2">{r.body}</p>
            </li>
          ))}
        </ul>
      </div>
      <form onSubmit={submit} className="h-fit space-y-3 rounded-xl border border-line bg-panel p-4">
        <h3 className="font-display text-xl font-bold uppercase">Rate this card</h3>
        <fieldset>
          <legend className="mb-1.5 text-sm text-ink-2">In-game feel, out of 10</legend>
          <div className="grid grid-cols-5 gap-1 sm:grid-cols-10">
            {Array.from({ length: 10 }, (_, i) => i + 1).map((n) => (
              <button type="button" key={n} onClick={() => setScore(n)} aria-pressed={score === n} className={cn("h-11 min-w-0 rounded-md border text-sm font-semibold tabular", n <= score ? "border-accent bg-accent-soft text-accent" : "border-line text-ink-3")}>
                {n}
              </button>
            ))}
          </div>
        </fieldset>
        <label className="block text-sm text-ink-2">
          Display name{me ? " (your account)" : ""}
          <input required minLength={2} maxLength={32} value={me ?? author} readOnly={!!me} onChange={(e) => setAuthor(e.target.value)} className="mt-1 h-11 w-full rounded-lg border border-line bg-sunk px-3 text-ink outline-none focus:border-accent" />
        </label>
        <label className="block text-sm text-ink-2">
          How does this card play?
          <textarea required minLength={10} maxLength={1200} rows={4} value={body} onChange={(e) => setBody(e.target.value)} placeholder="Pace, finishing, how it copes in your formation…" className="mt-1 w-full rounded-lg border border-line bg-sunk px-3 py-2 text-ink outline-none placeholder:text-ink-3 focus:border-accent" />
        </label>
        <button disabled={state.kind === "saving"} className="h-11 w-full rounded-lg bg-accent font-semibold text-accent-ink disabled:opacity-60">
          {state.kind === "saving" ? "Posting…" : "Post review"}
        </button>
        {state.msg && <p role="status" className={cn("text-sm", state.kind === "error" ? "text-danger" : "text-great")}>{state.msg}</p>}
      </form>
    </div>
  );
}
