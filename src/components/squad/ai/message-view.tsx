"use client";
import { getToolName, isToolUIPart, type UIMessage } from "ai";
import { AlertTriangle, Check, ChevronRight, Loader2, Plus, Sparkles } from "lucide-react";
import { Fragment, type ReactNode } from "react";
import { cn } from "@/lib/utils";
import { STATE_MARK, SUMMARY_MARK } from "@/lib/chat/history";

// ---- minimal, safe markdown (no HTML injection): headings, lists, tables, **bold**, `code` ----------------------------

function inline(text: string): ReactNode[] {
  const out: ReactNode[] = [];
  const re = /(\*\*[^*]+\*\*|`[^`]+`)/g;
  let last = 0;
  let m: RegExpExecArray | null;
  let i = 0;
  while ((m = re.exec(text))) {
    if (m.index > last) out.push(text.slice(last, m.index));
    const tok = m[0];
    out.push(tok.startsWith("**") ? <strong key={i++} className="font-semibold text-ink">{tok.slice(2, -2)}</strong> : <code key={i++} className="rounded bg-sunk px-1 py-px text-[0.92em]">{tok.slice(1, -1)}</code>);
    last = m.index + tok.length;
  }
  if (last < text.length) out.push(text.slice(last));
  return out;
}

export function Markdown({ text }: { text: string }) {
  const lines = text.replace(/\r/g, "").split("\n");
  const blocks: ReactNode[] = [];
  let i = 0;
  let k = 0;
  while (i < lines.length) {
    const line = lines[i];
    if (!line.trim()) {
      i++;
      continue;
    }
    if (/^\s*\|/.test(line)) {
      const rows: string[][] = [];
      while (i < lines.length && /^\s*\|/.test(lines[i])) {
        const cells = lines[i].trim().replace(/^\||\|$/g, "").split("|").map((c) => c.trim());
        if (!cells.every((c) => /^:?-{2,}:?$/.test(c))) rows.push(cells);
        i++;
      }
      const [head, ...body] = rows;
      blocks.push(
        <div key={k++} className="my-1.5 overflow-x-auto">
          <table className="w-full border-collapse text-left text-[13px]">
            <thead><tr>{head.map((c, j) => <th key={j} className="border-b border-line px-1.5 py-1 font-semibold text-ink-2">{inline(c)}</th>)}</tr></thead>
            <tbody>{body.map((r, ri) => <tr key={ri}>{r.map((c, j) => <td key={j} className="border-b border-line/60 px-1.5 py-1 align-top">{inline(c)}</td>)}</tr>)}</tbody>
          </table>
        </div>,
      );
      continue;
    }
    const list = /^\s*([-*•]|\d+[.)])\s+/;
    if (list.test(line)) {
      const ordered = /^\s*\d/.test(line);
      const items: string[] = [];
      while (i < lines.length && list.test(lines[i])) items.push(lines[i++].replace(list, ""));
      const Tag = ordered ? "ol" : "ul";
      blocks.push(
        <Tag key={k++} className={cn("my-1 space-y-0.5 pl-5", ordered ? "list-decimal" : "list-disc")}>
          {items.map((t, j) => <li key={j} className="pl-0.5">{inline(t)}</li>)}
        </Tag>,
      );
      continue;
    }
    const h = /^#{1,4}\s+(.*)$/.exec(line);
    if (h) {
      blocks.push(<p key={k++} className="mb-0.5 mt-2 font-semibold text-ink">{inline(h[1])}</p>);
      i++;
      continue;
    }
    const para: string[] = [];
    while (i < lines.length && lines[i].trim() && !list.test(lines[i]) && !/^\s*\|/.test(lines[i]) && !/^#{1,4}\s/.test(lines[i])) para.push(lines[i++]);
    blocks.push(<p key={k++} className="my-1">{para.map((l, j) => <Fragment key={j}>{j > 0 && <br />}{inline(l)}</Fragment>)}</p>);
  }
  return <div className="break-words">{blocks}</div>;
}

// ---- tool cards --------------------------------------------------------------------------------------------------

type Player = { id: number; name: string; pos: string; ovr: number; team?: string | null; card?: string; fit?: string; ovrChange?: number | null; [k: string]: unknown };

const LABELS: Record<string, { run: string; done: (o: Record<string, unknown>, i: Record<string, unknown>) => string }> = {
  search_players: { run: "Searching players", done: (o) => (o.problem ? "Couldn't match a name" : `Found ${Number(o.total ?? 0).toLocaleString("en-AU")} ${o.total === 1 ? "player" : "players"}`) },
  get_players: { run: "Looking up players", done: (o) => `Looked up ${(o.players as unknown[] | undefined)?.length ?? 0} players` },
  lookup_names: { run: "Matching a name", done: (o) => `Matched “${(o.resolution as { input?: string } | undefined)?.input ?? ""}”` },
  list_teams: { run: "Listing teams", done: (o) => `Listed ${o.count ?? 0} teams` },
  explain_filters: { run: "Checking how filters match", done: () => "Checked how filters match" },
  list_formations: { run: "Reading formations", done: () => "Read the formation list" },
  get_formation: { run: "Reading a formation", done: (_o, i) => `Read ${i.name ?? "formation"}` },
  rank_formations: { run: "Ranking formations for your squad", done: () => "Ranked formations for your squad" },
  plan_lineup: { run: "Planning a lineup", done: (o) => (o.problem ? "Couldn't match a name" : `Planned a ${o.formation} lineup`) },
  build_squad: { run: "Building the lineup", done: (o) => (o.ok === false ? "Couldn't build it" : "Built the lineup") },
  get_squad: { run: "Reading your squad", done: () => "Read your squad" },
  suggest_for_slot: { run: "Finding options for a slot", done: (o) => `Found ${(o.candidates as unknown[] | undefined)?.length ?? 0} options for ${o.role ?? "the slot"}` },
  apply_lineup: { run: "Updating your squad", done: () => "Updated your squad" },
  set_formation: { run: "Switching formation", done: (_o, i) => `Switched to ${i.formation}` },
  remove_players: { run: "Removing players", done: () => "Removed players" },
  clear_squad: { run: "Clearing the squad", done: () => "Cleared the squad" },
  autofill_squad: { run: "Filling the best XI", done: () => "Filled the best XI" },
  show_in_picker: { run: "Opening the picker", done: () => "Showed results in the picker" },
  rename_squad: { run: "Renaming", done: (_o, i) => `Renamed to ${i.name}` },
  ask_user: { run: "Asking you", done: (o) => (o.skipped ? "Question skipped" : "You answered") },
  update_mission: { run: "Updating the plan", done: (_o, i) => `Plan: ${String(i.goal ?? "").slice(0, 60)}` },
};
const MUTATING = new Set(["build_squad", "apply_lineup", "set_formation", "remove_players", "clear_squad", "autofill_squad", "rename_squad"]);

function PlayerList({ players, onAdd }: { players: Player[]; onAdd?: (id: number) => void }) {
  return (
    <ul className="mt-1.5 divide-y divide-line/60 rounded-md border border-line bg-sunk">
      {players.slice(0, 12).map((p) => (
        <li key={p.id} className="flex items-center gap-2 px-2 py-1 text-xs">
          <span className="w-9 shrink-0 font-semibold text-ink-3">{p.pos}</span>
          <span className="min-w-0 flex-1 truncate"><span className="font-semibold text-ink">{p.name}</span> <span className="text-ink-3">{p.team ?? ""}</span></span>
          {typeof p.ovrChange === "number" && <span className={cn("tabular", p.ovrChange >= 0 ? "text-great" : "text-low")}>{p.ovrChange > 0 ? "+" : ""}{p.ovrChange}</span>}
          {p.fit && p.fit !== "natural" && <span className="text-ink-3">{p.fit}</span>}
          {["spe", "acc", "sta", "str", "con", "pas", "sho", "tac", "gkr", "gkh"].filter((s) => typeof p[s] === "number").map((s) => <span key={s} className="tabular text-ink-3">{s.toUpperCase()} {String(p[s])}</span>)}
          <span className="w-6 text-right font-display text-sm font-bold tabular">{p.ovr}</span>
          {onAdd && (
            <button type="button" onClick={() => onAdd(p.id)} aria-label={`Add ${p.name} to squad`} className="grid size-6 shrink-0 place-items-center rounded bg-accent-soft text-accent hover:bg-hover">
              <Plus className="size-3.5" />
            </button>
          )}
        </li>
      ))}
    </ul>
  );
}

function AskSummary({ input, output }: { input: Record<string, unknown>; output: Record<string, unknown> }) {
  const qs = (input.questions as { id: string; question: string }[] | undefined) ?? [];
  const a = (output.answers ?? {}) as Record<string, unknown>;
  return (
    <ul className="space-y-1 pt-1.5 text-xs">
      {qs.map((q) => (
        <li key={q.id}>
          <span className="text-ink-3">{q.question}</span>
          <br />
          <b className="text-ink">{output.skipped ? "Skipped" : Array.isArray(a[q.id]) ? (a[q.id] as string[]).join(", ") : String(a[q.id] ?? "Skipped")}</b>
        </li>
      ))}
    </ul>
  );
}

function Detail({ name, input, output, onAdd }: { name: string; input: Record<string, unknown>; output: Record<string, unknown>; onAdd?: (id: number) => void }) {
  const applied = output.applied as string[] | undefined;
  const resolved = output.resolved as { you_said: string; matched: string; confidence: string }[] | undefined;
  const players = (output.players ?? output.candidates ?? (output.proposal as Player[] | undefined)?.filter((p) => p.name)) as Player[] | undefined;
  const relax = output.relax as { drop: string; total: number }[] | undefined;
  if (name === "ask_user") return <AskSummary input={input} output={output} />;
  if (name === "update_mission") {
    const crit = (input.criteria as string[] | undefined) ?? [];
    return (
      <div className="space-y-1 pt-1.5 text-xs text-ink-2">
        <p className="text-ink">{String(input.goal ?? "")}</p>
        {crit.length > 0 && <ul className="list-disc pl-4">{crit.map((c) => <li key={c}>{c}</li>)}</ul>}
      </div>
    );
  }
  return (
    <div className="space-y-1.5 pt-1.5 text-xs text-ink-2">
      {typeof output.problem === "string" && <p className="text-low">{output.problem}</p>}
      {applied && (
        <div>
          <p className="font-semibold text-ink-3">How it matched</p>
          <ul className="mt-0.5 flex flex-wrap gap-1">{applied.map((a) => <li key={a} className="rounded bg-accent-soft px-1.5 py-px text-accent">{a}</li>)}</ul>
        </div>
      )}
      {resolved && resolved.length > 0 && (
        <ul className="space-y-0.5">{resolved.map((r, i) => <li key={i}>“{r.you_said}” → <b className="text-ink">{r.matched}</b> <span className="text-ink-3">({r.confidence})</span></li>)}</ul>
      )}
      {relax && relax.length > 0 && <p>Dropping one filter would give: {relax.map((r) => `${r.drop} → ${r.total}`).join(", ")}</p>}
      {players && players.length > 0 && <PlayerList players={players} onAdd={onAdd} />}
      {name === "get_formation" && typeof output.summary === "string" && <p>{output.summary as string}</p>}
      {!applied && !players && <pre className="max-h-40 overflow-auto whitespace-pre-wrap rounded bg-sunk p-1.5 text-[11px] text-ink-3">{JSON.stringify(Object.keys(output).length > 6 ? input : output, null, 1).slice(0, 900)}</pre>}
    </div>
  );
}

type ToolPartLike = { type: string; toolCallId: string; state: string; input?: unknown; output?: unknown; errorText?: string };

export function ToolCard({ part, onAdd, onUndo, canUndo }: { part: ToolPartLike; onAdd?: (id: number) => void; onUndo?: () => void; canUndo?: boolean }) {
  const name = getToolName(part as never) as string;
  const meta = LABELS[name] ?? { run: `Running ${name}`, done: () => `Ran ${name}` };
  const input = (part.input ?? {}) as Record<string, unknown>;
  const output = (part.output ?? {}) as Record<string, unknown>;
  const running = part.state === "input-streaming" || part.state === "input-available";
  const failed = part.state === "output-error" || part.state === "output-denied" || output.ok === false || typeof output.error === "string";
  const label = running ? `${meta.run}…` : failed ? `${meta.run.replace(/ing\b/, "ing")} didn't work` : meta.done(output, input);
  const hasDetail = part.state === "output-available" && !failed;
  return (
    <details className="group my-1 rounded-lg border border-line bg-raised text-xs open:bg-raised" open={name === "search_players" && !running && !failed ? undefined : undefined}>
      <summary className={cn("flex cursor-pointer list-none items-center gap-1.5 px-2 py-1.5", !hasDetail && "cursor-default")}>
        {running ? <Loader2 className="size-3.5 shrink-0 animate-spin text-accent" /> : failed ? <AlertTriangle className="size-3.5 shrink-0 text-low" /> : <Check className="size-3.5 shrink-0 text-accent" />}
        <span className={cn("min-w-0 flex-1 truncate font-medium", failed && "text-low")}>{label}</span>
        {MUTATING.has(name) && !running && !failed && canUndo && onUndo && (
          <button type="button" onClick={(e) => { e.preventDefault(); onUndo(); }} className="rounded px-1.5 py-0.5 font-semibold text-accent hover:bg-hover">Undo</button>
        )}
        {hasDetail && <ChevronRight className="size-3.5 shrink-0 text-ink-3 transition-transform group-open:rotate-90" />}
      </summary>
      {failed && <p className="px-2 pb-1.5 text-low">{part.errorText ?? (output.error as string) ?? "That step failed."}</p>}
      {hasDetail && <div className="border-t border-line/60 px-2 pb-2"><Detail name={name} input={input} output={output} onAdd={onAdd} /></div>}
    </details>
  );
}

export function MessageView({ message, isLast, streaming, onAdd, onUndo, canUndo }: { message: UIMessage; isLast: boolean; streaming: boolean; onAdd: (id: number) => void; onUndo: () => void; canUndo: boolean }) {
  if (message.role === "user") {
    const text = message.parts.map((p) => (p.type === "text" && !p.text.startsWith(STATE_MARK) && !p.text.startsWith(SUMMARY_MARK) ? p.text : "")).join("");
    const summarised = message.parts.some((p) => p.type === "text" && p.text.startsWith(SUMMARY_MARK));
    return (
      <div className="space-y-2">
        {summarised && <p className="mx-auto w-fit rounded-full bg-sunk px-2.5 py-0.5 text-[11px] text-ink-3">Earlier messages were summarised to keep things fast. Goals and choices are remembered.</p>}
      <div className="flex justify-end">
        <p className="max-w-[88%] whitespace-pre-wrap break-words rounded-2xl rounded-br-md bg-accent px-3 py-2 text-sm font-medium text-accent-ink">{text}</p>
      </div>
      </div>
    );
  }
  const lastToolIdx = message.parts.map((p, i) => (isToolUIPart(p) && MUTATING.has(getToolName(p as never) as string) ? i : -1)).reduce((a, b) => Math.max(a, b), -1);
  return (
    <div className="flex gap-2">
      <span className="mt-0.5 grid size-6 shrink-0 place-items-center rounded-full bg-accent-soft text-accent"><Sparkles className="size-3.5" /></span>
      <div className="min-w-0 flex-1 text-sm leading-relaxed text-ink-2">
        {message.parts.map((part, i) => {
          if (part.type === "text") return part.text ? <Markdown key={i} text={part.text} /> : null;
          if (isToolUIPart(part)) {
            return <ToolCard key={i} part={part as unknown as ToolPartLike} onAdd={onAdd} onUndo={onUndo} canUndo={canUndo && isLast && i === lastToolIdx} />;
          }
          return null;
        })}
        {isLast && streaming && message.parts.every((p) => p.type !== "text" || !p.text) && message.parts.length === 0 && <Loader2 className="size-4 animate-spin text-ink-3" />}
      </div>
    </div>
  );
}
