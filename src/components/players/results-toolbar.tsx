"use client";
import { LayoutGrid, Rows3, Search, X } from "lucide-react";
import { useEffect, useState } from "react";
import { cn, nf } from "@/lib/utils";
import { SavedSearches } from "./saved-searches";
import { useQueryUpdate } from "./use-query-update";

const SORT_OPTIONS: [string, string][] = [
  ["ovr", "Overall"], ["potential", "Potential"], ["total", "Stat total"], ["spe", "Speed"], ["acc", "Acceleration"], ["sta", "Stamina"], ["str", "Strength"],
  ["con", "Ball control"], ["pas", "Passing"], ["sho", "Shooting"], ["tac", "Tackling"], ["gkr", "GK reactions"], ["gkh", "GK handling"],
  ["height", "Height"], ["age", "Age (youngest)"], ["name", "Name"], ["newest", "Newest cards"],
];

export function ResultsToolbar({ total, filters }: { total: number; filters: React.ReactNode }) {
  const { params, update, pending } = useQueryUpdate();
  const urlQ = params.get("q") ?? "";
  const [q, setQ] = useState(urlQ);
  const [seenUrlQ, setSeenUrlQ] = useState(urlQ);
  if (urlQ !== seenUrlQ) {
    setSeenUrlQ(urlQ);
    setQ(urlQ);
  }
  useEffect(() => {
    const t = setTimeout(() => {
      if ((params.get("q") ?? "") !== q.trim()) update({ q: q.trim() || null });
    }, 300);
    return () => clearTimeout(t);
  }, [q]); // eslint-disable-line react-hooks/exhaustive-deps
  const view = params.get("view") === "grid" ? "grid" : "table";
  return (
    <div className="flex flex-wrap items-center gap-2">
      <div className="relative min-w-0 flex-1 basis-64">
        <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-ink-3" />
        <input
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder="Filter by name, club or nation"
          aria-label="Filter by name, club or nation"
          className="h-11 w-full rounded-lg border border-line bg-panel pl-9 pr-9 text-[15px] outline-none transition-colors placeholder:text-ink-3 hover:border-line-strong focus:border-accent"
        />
        {q && (
          <button onClick={() => setQ("")} aria-label="Clear search" className="absolute right-0 top-1/2 grid size-11 -translate-y-1/2 place-items-center rounded-md text-ink-3 hover:bg-hover">
            <X className="size-4" />
          </button>
        )}
      </div>
      {filters}
      <label className="flex h-11 items-center gap-2 rounded-lg bg-panel pl-3 ring-1 ring-inset ring-line text-sm text-ink-3">
        Sort
        <select
          value={params.get("sort") ?? "ovr"}
          onChange={(e) => update({ sort: e.target.value === "ovr" ? null : e.target.value, dir: null })}
          className="h-full rounded-r-lg bg-transparent pr-2 font-semibold text-ink"
        >
          {SORT_OPTIONS.map(([v, l]) => (
            <option key={v} value={v} className="bg-panel">
              {l}
            </option>
          ))}
        </select>
      </label>
      <SavedSearches />
      <div className="flex h-11 overflow-hidden rounded-lg bg-panel ring-1 ring-inset ring-line" role="group" aria-label="Layout">
        {(
          [
            ["table", Rows3, "Table"],
            ["grid", LayoutGrid, "Cards"],
          ] as const
        ).map(([v, Icon, label]) => (
          <button
            key={v}
            aria-pressed={view === v}
            aria-label={`${label} view`}
            onClick={() => update({ view: v === "table" ? null : v }, { resetPage: false })}
            className={cn("grid w-11 place-items-center transition-colors", view === v ? "bg-hover text-ink" : "text-ink-3 hover:text-ink")}
          >
            <Icon className="size-4" />
          </button>
        ))}
      </div>
      <p className="w-full text-sm text-ink-3" aria-live="polite">
        {pending ? "Updating…" : `${nf.format(total)} ${total === 1 ? "player" : "players"}`}
      </p>
    </div>
  );
}
