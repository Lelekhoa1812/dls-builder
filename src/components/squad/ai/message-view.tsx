"use client";
import { getToolName, isToolUIPart, type UIMessage } from "ai";
import { AlertTriangle, Check, ChevronRight, Copy, Loader2, Pencil, Plus, Sparkles, Undo2 } from "lucide-react";
import { Fragment, type ReactNode, useState } from "react";
import { stripStatus } from "@/lib/chat/mission";
import { cn } from "@/lib/utils";
import { CONTINUE_MARK, RETRY_MARK, STATE_MARK, STEER_READONLY_MARK, SUMMARY_MARK } from "@/lib/chat/history";

// ---- minimal, safe markdown (no HTML injection): headings, lists, tables, links, **bold**, `code` ----------------------------

/** A web source the assistant cited. The visible text is always the real host or the label with the host beside it. */
function SourceLink({ href, label }: { href: string; label?: string }) {
  const host = new URL(href).hostname.replace(/^www\./, "");
  return (
    <a href={href} target="_blank" rel="noopener noreferrer nofollow" title={href} className="break-all text-accent underline underline-offset-2">
      {label && label !== href ? `${label} (${host})` : host}
    </a>
  );
}

/** A web address, allowing one level of brackets inside it: ".../Rodri_(footballer)". */
const URL_RE = String.raw`https?:\/\/(?:[^\s<>|*\x60()]|\([^\s<>|*\x60()]*\))+`;
const TOKENS = new RegExp(String.raw`(\*\*[^*]+\*\*|\x60[^\x60]+\x60|\[[^\]\n]{1,200}\]\(${URL_RE}\)|${URL_RE})`, "g");
const LABELLED = new RegExp(String.raw`^\[(.+)\]\((${URL_RE})\)$`);

function inline(text: string): ReactNode[] {
  const out: ReactNode[] = [];
  let last = 0;
  let i = 0;
  for (const m of text.matchAll(TOKENS)) {
    let tok = m[0];
    const labelled = LABELLED.exec(tok);
    // The full stop after an address ends the sentence, not the address.
    if (!labelled && tok.startsWith("http")) tok = tok.replace(/[.,;:!?"'\]]+$/, "");
    if (m.index > last) out.push(text.slice(last, m.index));
    last = m.index + tok.length;
    const href = labelled?.[2] ?? tok;
    if (tok.startsWith("**")) out.push(<strong key={i++} className="font-semibold text-ink">{inline(tok.slice(2, -2))}</strong>);
    else if (tok.startsWith("`")) out.push(<code key={i++} className="rounded bg-sunk px-1 py-px text-[0.92em]">{tok.slice(1, -1)}</code>);
    else out.push(URL.canParse(href) ? <SourceLink key={i++} href={href} label={labelled?.[1].replace(/\*\*/g, "")} /> : tok);
  }
  if (last < text.length) out.push(text.slice(last));
  return out;
}

export function Markdown({ text }: { text: string }) {
  text = stripStatus(text);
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
  search_players: { run: "Searching players", done: (o) => (o.problem ? "Couldn't match a name" : `Found ${Number(o.total ?? 0).toLocaleString("en-AU")} ${o.total === 1 ? "player" : "players"}${(o.pageInfo as { totalPages?: number; page?: number } | undefined)?.totalPages && (o.pageInfo as { totalPages: number }).totalPages > 1 ? ` (page ${(o.pageInfo as { page: number }).page} of ${(o.pageInfo as { totalPages: number }).totalPages})` : ""}`) },
  position_coverage: { run: "Checking which positions have players", done: (o) => (o.problem ? "Couldn't match a name" : `Covered ${Number(o.total ?? 0).toLocaleString("en-AU")} players across positions`) },
  get_players: { run: "Looking up players", done: (o) => `Looked up ${(o.players as unknown[] | undefined)?.length ?? 0} players` },
  web_search: { run: "Searching the web", done: (o) => o.error ? "Web search unavailable" : `Found ${(o.results as unknown[] | undefined)?.length ?? 0} web results` },
  web_read: { run: "Reading a web page", done: (o) => (o.error ? "Couldn't read the page" : `Read ${String(o.title || "a web page").slice(0, 50)}`) },
  optimize_xi: { run: "Solving the best XI across formations", done: (o) => (o.problem ? "Couldn't match a name" : `Best XI: ${(o.best as { formation?: string; avgOvr?: number } | undefined)?.formation ?? "?"}, ${(o.best as { avgOvr?: number } | undefined)?.avgOvr ?? "?"} OVR`) },
  what_if: { run: "Comparing options", done: (o) => `Compared ${(o.options as unknown[] | undefined)?.length ?? 0} options` },
  plan_task: { run: "Planning the steps", done: (_o, i) => `Plan: ${String(i.goal ?? "").slice(0, 60)}` },
  analyze_players: { run: "Counting players", done: (o) => (o.problem ? "Couldn't match a name" : `Grouped ${Number(o.matching ?? 0).toLocaleString("en-AU")} players into ${o.groups ?? 0} groups`) },
  player_history: { run: "Reading a player's history", done: (o) => (o.error ? "No card found" : "Read the version history") },
  similar_players: { run: "Finding similar players", done: (o) => (o.error ? "No card found" : `Found ${(o.similar as unknown[] | undefined)?.length ?? 0} similar players`) },
  version_movers: { run: "Checking version changes", done: (o) => (o.error ? "No version data" : `Read ${String(o.version ?? "the version")} changes`) },
  find_players: { run: "Looking up players", done: (o) => `Looked up ${(o.results as unknown[] | undefined)?.length ?? 0} names` },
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
  swap_slot: { run: "Swapping a player", done: (o) => o.ok === false ? "Could not swap" : Array.isArray(o.changes) ? `Changed ${o.changes.length} slots` : `${String(o.placed ?? "Player")} → ${String(o.role ?? "slot")}` },
  undo_change: { run: "Undoing", done: (o) => o.ok === false ? "Nothing to undo" : `Undid ${(o.undone as string[] | undefined)?.join(", ") ?? "the last change"}` },
  clear_squad: { run: "Clearing the squad", done: () => "Cleared the squad" },
  autofill_squad: { run: "Filling the best XI", done: () => "Filled the best XI" },
  show_in_picker: { run: "Opening the picker", done: () => "Showed results in the picker" },
  rename_squad: { run: "Renaming", done: (_o, i) => `Renamed to ${i.name}` },
  ask_user: { run: "Asking you", done: (o) => (o.skipped === true ? "Question skipped" : "You answered") },
  update_mission: { run: "Updating the plan", done: (_o, i) => `Plan: ${String(i.goal ?? "").slice(0, 60)}` },
};
const MUTATING = new Set(["swap_slot", "undo_change", "build_squad", "apply_lineup", "set_formation", "remove_players", "clear_squad", "autofill_squad", "rename_squad"]);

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
          <b className="text-ink">{output.skipped === true ? "Skipped" : Array.isArray(a[q.id]) ? (a[q.id] as string[]).join(", ") : String(a[q.id] ?? "Skipped")}</b>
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
  const reason = failed ? String(part.errorText ?? output.error ?? output.problem ?? "That step didn't finish.").slice(0, 220) : "";
  const label = running ? `${meta.run}…` : failed ? `${meta.run} didn't finish` : meta.done(output, input);
  const hasDetail = part.state === "output-available" && !failed;
  return (
    <details className="group rounded-lg border border-line/70 bg-raised/60 text-xs">
      <summary className={cn("flex list-none items-center gap-2 px-2.5 py-1.5", hasDetail ? "cursor-pointer" : "cursor-default")}>
        {running ? <Loader2 className="size-3.5 shrink-0 animate-spin text-accent" /> : failed ? <AlertTriangle className="size-3.5 shrink-0 text-ink-3" /> : <Check className="size-3.5 shrink-0 text-accent" />}
        <span className={cn("min-w-0 flex-1 truncate font-medium", failed ? "text-ink-3" : "text-ink-2")}>{label}</span>
        {MUTATING.has(name) && !running && !failed && canUndo && onUndo && (
          <button type="button" onClick={(e) => { e.preventDefault(); onUndo(); }} className="rounded px-1.5 py-0.5 font-semibold text-accent hover:bg-hover">Undo</button>
        )}
        {hasDetail && <ChevronRight className="size-3.5 shrink-0 text-ink-3 transition-transform group-open:rotate-90" />}
      </summary>
      {failed && <p className="line-clamp-3 px-2.5 pb-2 pl-8 text-ink-3">{reason}</p>}
      {hasDetail && <div className="border-t border-line/60 px-2.5 pb-2"><Detail name={name} input={input} output={output} onAdd={onAdd} /></div>}
    </details>
  );
}

/** Several tool steps in a row collapse into one tidy block; it stays open while something is running. */
function ToolGroup({ parts, onAdd, onUndo, canUndo, undoId }: { parts: ToolPartLike[]; onAdd: (id: number) => void; onUndo: () => void; canUndo: boolean; undoId: string }) {
  const card = (p: ToolPartLike) => <ToolCard key={p.toolCallId} part={p} onAdd={onAdd} onUndo={onUndo} canUndo={canUndo && p.toolCallId === undoId} />;
  if (parts.length < 3) return <div className="my-2 space-y-1.5">{parts.map(card)}</div>;
  const running = parts.some((p) => p.state === "input-streaming" || p.state === "input-available");
  const failed = parts.filter((p) => p.state === "output-error").length;
  const current = parts.find((p) => p.state === "input-streaming" || p.state === "input-available");
  const title = running ? `${(LABELS[getToolName(current as never) as string]?.run ?? "Working")}…` : `Worked through ${parts.length} steps${failed ? ` · ${failed} skipped` : ""}`;
  return (
    <details key={running ? "live" : "done"} open={running || undefined} className="group my-2 rounded-lg border border-line/70 bg-raised/40 text-xs">
      <summary className="flex cursor-pointer list-none items-center gap-2 px-2.5 py-1.5 font-medium text-ink-2">
        {running ? <Loader2 className="size-3.5 shrink-0 animate-spin text-accent" /> : <Check className="size-3.5 shrink-0 text-accent" />}
        <span className="min-w-0 flex-1 truncate">{title}</span>
        <ChevronRight className="size-3.5 shrink-0 text-ink-3 transition-transform group-open:rotate-90" />
      </summary>
      <div className="space-y-1.5 border-t border-line/60 p-1.5">{parts.map(card)}</div>
    </details>
  );
}

/** Some models leak a malformed tool call as plain text; never show that markup (also while it is still streaming). */
const cleanText = (t: string) => t.replace(/<think>[\s\S]*?(<\/think>|$)/g, "").replace(/<\/?think>/g, "").replace(/<tool_call>[\s\S]*?(<\/tool_call>|$)/g, "").replace(/<\/?(arg_key|arg_value|tool_call)>/g, "").trim();

type Seg = { kind: "text"; text: string } | { kind: "tools"; parts: ToolPartLike[] };
function segments(parts: UIMessage["parts"]): Seg[] {
  const out: Seg[] = [];
  for (const p of parts) {
    if (p.type === "text") {
      const text = cleanText(p.text);
      if (text) out.push({ kind: "text", text });
    } else if (isToolUIPart(p)) {
      const last = out[out.length - 1];
      if (last?.kind === "tools") last.parts.push(p as unknown as ToolPartLike);
      else out.push({ kind: "tools", parts: [p as unknown as ToolPartLike] });
    }
  }
  return out;
}
const lastMutating = (parts: UIMessage["parts"]) => {
  const ids = parts.filter((p) => isToolUIPart(p) && MUTATING.has(getToolName(p as never) as string)).map((p) => (p as unknown as ToolPartLike).toolCallId);
  return ids[ids.length - 1] ?? "";
};

const actionButton = "inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[11px] font-semibold text-ink-3 hover:bg-hover hover:text-ink disabled:opacity-40";

/** The reply's written text (not the tool cards), joined in order. */
function replyText(parts: UIMessage["parts"]): string {
  const said = parts
    .flatMap((p) => (p.type === "text" && p.text.trim() ? [p.text.trim()] : []))
    .join("\n\n");
  return stripStatus(said);
}

// Copies the message text; shows "Copied" briefly.
async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    // Older browsers, or the clipboard API blocked: fall back to a selected textarea.
    const ta = document.createElement("textarea");
    ta.value = text;
    ta.setAttribute("readonly", "");
    ta.style.position = "fixed";
    ta.style.opacity = "0";
    document.body.appendChild(ta);
    ta.select();
    const ok = document.execCommand("copy");
    ta.remove();
    return ok;
  }
}

function CopyButton({ text }: { text: string }) {
  const [state, setState] = useState<"idle" | "done" | "failed">("idle");
  return (
    <button
      type="button"
      onClick={async () => {
        const ok = await copyText(text);
        setState(ok ? "done" : "failed");
        setTimeout(() => setState("idle"), 1600);
      }}
      aria-label="Copy message"
      title="Copy message"
      className={actionButton}
    >
      {state === "done" ? <Check className="size-3" aria-hidden /> : <Copy className="size-3" aria-hidden />}
      {state === "done" ? "Copied" : state === "failed" ? "Copy failed" : "Copy"}
    </button>
  );
}

// A sent message: hover (or tap on touch screens) for Edit, which resends from here, and Rewind, which puts the text back in the composer.
function UserBubble({ id, text, locked, onEdit, onRewind }: { id: string; text: string; locked: boolean; onEdit?: (id: string, text: string) => void; onRewind?: (id: string) => void }) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(text);
  const close = () => {
    setEditing(false);
    setDraft(text);
  };
  if (editing && onEdit) {
    return (
      <form
        className="flex justify-end"
        onSubmit={(e) => {
          e.preventDefault();
          const t = draft.trim();
          if (!t) return;
          setEditing(false);
          onEdit(id, t);
        }}
      >
        <div className="w-[88%] space-y-2">
          <textarea
            autoFocus
            value={draft}
            maxLength={2000}
            rows={Math.min(8, Math.max(2, draft.split("\n").length))}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Escape") {
                // Leaves the edit, not the whole panel.
                e.preventDefault();
                e.stopPropagation();
                close();
              }
              if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
                e.preventDefault();
                e.currentTarget.form?.requestSubmit();
              }
            }}
            aria-label="Edit your message"
            className="w-full resize-none rounded-2xl border border-accent bg-sunk px-3 py-2 text-sm text-ink outline-none focus:ring-2 focus:ring-accent/25"
          />
          <div className="flex justify-end gap-2">
            <p className="mr-auto text-[11px] text-ink-3">Resends from here. Later replies are replaced.</p>
            <button type="button" onClick={close} className="rounded-lg px-3 py-1.5 text-xs font-semibold text-ink-2 hover:bg-hover">Cancel</button>
            <button type="submit" disabled={!draft.trim()} className="rounded-lg bg-accent px-3 py-1.5 text-xs font-semibold text-accent-ink disabled:opacity-40">Save and send</button>
          </div>
        </div>
      </form>
    );
  }
  return (
    <div className="group flex flex-col items-end gap-0.5">
      <p className="max-w-[88%] whitespace-pre-wrap break-words rounded-2xl rounded-br-md bg-accent px-3 py-2 text-sm font-medium text-accent-ink">{text}</p>
      <div className="flex gap-1 opacity-100 transition-opacity md:opacity-0 md:group-focus-within:opacity-100 md:group-hover:opacity-100">
          <CopyButton text={text} />
          {onEdit && (
            <button
              type="button"
              disabled={locked}
              onClick={() => {
                setDraft(text);
                setEditing(true);
              }}
              title={locked ? "Wait for the reply to finish" : "Edit and resend from here"}
              className={actionButton}
            >
              <Pencil className="size-3" aria-hidden /> Edit
            </button>
          )}
          {onRewind && (
            <button type="button" disabled={locked} onClick={() => onRewind(id)} title={locked ? "Wait for the reply to finish" : "Rewind to before this message and put it back in the box"} className={actionButton}>
              <Undo2 className="size-3" aria-hidden /> Rewind
            </button>
          )}
      </div>
    </div>
  );
}

export function MessageView({ message, isLast, streaming, onAdd, onUndo, canUndo, onEdit, onRewind, onContinue, locked = false }: { message: UIMessage; isLast: boolean; streaming: boolean; onAdd: (id: number) => void; onUndo: () => void; canUndo: boolean; onEdit?: (id: string, text: string) => void; onRewind?: (id: string) => void; onContinue?: () => void; locked?: boolean }) {
  if (message.role === "user") {
    if (message.parts.some((p) => p.type === "text" && (p.text.startsWith(RETRY_MARK) || p.text.startsWith(CONTINUE_MARK)))) return null;
    const text = message.parts.map((p) => (p.type === "text" && !p.text.startsWith(STATE_MARK) && !p.text.startsWith(SUMMARY_MARK) && !p.text.startsWith(STEER_READONLY_MARK) ? p.text : "")).join("");
    const summarised = message.parts.some((p) => p.type === "text" && p.text.startsWith(SUMMARY_MARK));
    return (
      <div className="space-y-2">
        {summarised && <p className="mx-auto w-fit rounded-full bg-sunk px-2.5 py-0.5 text-[11px] text-ink-3">Earlier messages were summarised to keep things fast. Goals and choices are remembered.</p>}
        <UserBubble id={message.id} text={text} locked={locked} onEdit={onEdit} onRewind={onRewind} />
      </div>
    );
  }
  const cutOff = !(isLast && streaming) && (message.metadata as { cutOff?: boolean } | undefined)?.cutOff;
  return (
    <div className="group flex gap-2">
      <span className="mt-0.5 grid size-6 shrink-0 place-items-center rounded-full bg-accent-soft text-accent"><Sparkles className="size-3.5" /></span>
      <div className="min-w-0 flex-1 text-sm leading-relaxed text-ink-2">
        {segments(message.parts).map((seg, i) =>
          seg.kind === "text" ? (
            <Markdown key={i} text={seg.text} />
          ) : (
            <ToolGroup key={i} parts={seg.parts} onAdd={onAdd} onUndo={onUndo} canUndo={canUndo && isLast} undoId={lastMutating(message.parts)} />
          ),
        )}
        {isLast && streaming && message.parts.every((p) => p.type !== "text" || !p.text) && message.parts.length === 0 && <Loader2 className="size-4 animate-spin text-ink-3" />}
        {cutOff && (
          <p className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 rounded-lg border border-line-strong bg-raised px-3 py-2 text-sm text-ink">
            <span>This reply was cut off because it reached the length limit.</span>
            {isLast && !locked && onContinue && (
              <button type="button" onClick={onContinue} className="font-semibold text-accent underline underline-offset-4 pointer-coarse:min-h-11">Continue</button>
            )}
          </p>
        )}
        {!(isLast && streaming) && replyText(message.parts) && (
          <div className="mt-1 opacity-100 transition-opacity md:opacity-0 md:group-focus-within:opacity-100 md:group-hover:opacity-100">
            <CopyButton text={replyText(message.parts)} />
          </div>
        )}
      </div>
    </div>
  );
}
