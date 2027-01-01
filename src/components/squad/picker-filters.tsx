"use client";
import { RotateCcw, X } from "lucide-react";
import { useEffect, useRef } from "react";
import { FilterFields, type FieldApi } from "@/components/players/filter-panel";
import { STAT_LABELS, cardTypeLabel } from "@/lib/dls/stats";
import type { Facets } from "@/lib/server/players";
import { nf } from "@/lib/utils";

export type FilterParams = Record<string, string>;
type Patch = Record<string, string | string[] | number | null | undefined>;
export type Chip = { id: string; label: string; patch: Patch };

const range = (name: string, lo?: string, hi?: string, unit = "") => (lo && hi ? `${name} ${lo}–${hi}${unit}` : lo ? `${name} ${lo}+${unit}` : `${name} up to ${hi}${unit}`);

/** One removable chip per active filter, so any single filter can be dropped without opening the dialog. */
export function activeChips(fp: FilterParams): Chip[] {
  const out: Chip[] = [];
  const csv = (k: string) => (fp[k] ?? "").split(",").filter(Boolean);
  for (const [k, lo, hi, name, unit] of [
    ["ovr", "ovrMin", "ovrMax", "OVR", ""],
    ["height", "heightMin", "heightMax", "Height", " cm"],
    ["age", "ageMin", "ageMax", "Age", ""],
    ["born", "birthYearMin", "birthYearMax", "Born", ""],
  ] as const) {
    if (fp[lo] || fp[hi]) out.push({ id: k, label: range(name, fp[lo], fp[hi], unit), patch: { [lo]: null, [hi]: null } });
  }
  for (const k of ["card", "team", "country"]) {
    for (const v of csv(k)) out.push({ id: `${k}:${v}`, label: k === "card" ? cardTypeLabel(v) : v, patch: { [k]: csv(k).filter((x) => x !== v) } });
  }
  for (const [k, prefix] of [["secPos", "2nd pos"], ["canPlay", "Plays"], ["adaptable", "Adapts to"]] as const) {
    for (const v of csv(k)) out.push({ id: `${k}:${v}`, label: `${prefix} ${v}`, patch: { [k]: csv(k).filter((x) => x !== v) } });
  }
  if (fp.exPlayers === "1" && fp.team) out.push({ id: "exPlayers", label: "Incl. ex-players", patch: { exPlayers: null } });
  if (fp.special === "1") out.push({ id: "special", label: "Special only", patch: { special: null } });
  if (fp.special === "0") out.push({ id: "special", label: "Standard only", patch: { special: null } });
  if (fp.foot) out.push({ id: "foot", label: `${fp.foot} foot`, patch: { foot: null } });
  if (fp.market === "1") out.push({ id: "market", label: "On transfer market", patch: { market: null } });
  if (fp.market === "0") out.push({ id: "market", label: "Off transfer market", patch: { market: null } });
  if (fp.retired === "1") out.push({ id: "retired", label: "Incl. removed cards", patch: { retired: null } });
  for (const [k, v] of Object.entries(fp)) {
    if (k.startsWith("min_")) out.push({ id: k, label: `${STAT_LABELS[k.slice(4) as keyof typeof STAT_LABELS]?.short ?? k.slice(4)} ≥ ${v}`, patch: { [k]: null } });
  }
  return out;
}

export function FilterChips({ chips, onRemove, onReset }: { chips: Chip[]; onRemove: (c: Chip) => void; onReset: () => void }) {
  if (!chips.length) return null;
  return (
    <ul className="mt-2 flex flex-wrap items-center gap-1.5" aria-label="Active filters">
      {chips.map((c) => (
        <li key={c.id}>
          <button type="button" onClick={() => onRemove(c)} aria-label={`Remove filter: ${c.label}`} className="flex h-7 max-w-[200px] items-center gap-1 rounded-md bg-accent-soft pl-2 pr-1 text-xs font-semibold text-accent hover:bg-hover">
            <span className="truncate">{c.label}</span>
            <X className="size-3.5 shrink-0" />
          </button>
        </li>
      ))}
      <li>
        <button type="button" onClick={onReset} className="flex h-7 items-center gap-1 rounded-md px-2 text-xs font-semibold text-ink-3 hover:text-ink">
          <RotateCcw className="size-3" /> Reset
        </button>
      </li>
    </ul>
  );
}

export function FilterDialog({ open, onClose, facets, fieldApi, count, total, loading, onReset }: { open: boolean; onClose: () => void; facets: Facets | null; fieldApi: FieldApi; count: number; total: number; loading: boolean; onReset: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open && !d.open) d.showModal();
    if (!open && d.open) d.close();
  }, [open]);
  return (
    <dialog
      ref={ref}
      onClose={onClose}
      onClick={(e) => e.target === e.currentTarget && onClose()}
      aria-label="Player filters"
      className="m-auto max-h-[min(720px,88dvh)] w-[min(480px,calc(100vw-24px))] max-w-none overflow-hidden rounded-2xl border border-line-strong bg-panel p-0 text-ink shadow-card backdrop:bg-black/65 max-lg:mb-0 max-lg:w-full max-lg:rounded-b-none"
    >
      {open && (
        <div className="flex max-h-[min(720px,88dvh)] flex-col">
          <div className="flex items-center gap-2 border-b border-line px-4 py-3">
            <h2 className="font-display text-lg font-bold uppercase tracking-wide">Filters</h2>
            {count > 0 && <span className="rounded bg-accent px-1.5 text-xs font-semibold text-accent-ink">{count}</span>}
            <span className="flex-1" />
            {count > 0 && (
              <button type="button" onClick={onReset} className="flex h-8 items-center gap-1 rounded-md px-2 text-sm font-semibold text-ink-3 hover:text-ink">
                <RotateCcw className="size-3.5" /> Reset all
              </button>
            )}
            <button type="button" onClick={onClose} aria-label="Close filters" className="grid size-9 place-items-center rounded-lg hover:bg-hover">
              <X className="size-5" />
            </button>
          </div>
          <div className="min-h-0 flex-1 overflow-y-auto">
            {facets ? <FilterFields facets={facets} omit={["pos"]} {...fieldApi} /> : <p className="px-4 py-8 text-center text-sm text-ink-3">Loading filters…</p>}
          </div>
          <div className="border-t border-line p-3 pb-[max(12px,env(safe-area-inset-bottom))]">
            <button type="button" onClick={onClose} className="h-11 w-full rounded-lg bg-accent font-semibold text-accent-ink">
              {loading ? "Updating…" : `Show ${nf.format(total)} ${total === 1 ? "player" : "players"}`}
            </button>
          </div>
        </div>
      )}
    </dialog>
  );
}
