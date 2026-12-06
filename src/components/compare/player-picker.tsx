"use client";
import { Plus, Search } from "lucide-react";
import { useState } from "react";
import { usePlayerSearch } from "@/components/shell/command-search";
import { Rating } from "@/components/ui/rating";
import { PositionBadge, Flag } from "@/components/ui/badges";
import { PlayerPhoto } from "@/components/ui/player-photo";
import type { PlayerRow } from "@/lib/dls/types";

/** Inline typeahead that hands back a player. Used by compare and the Upgrade page. */
export function PlayerPicker({ onPick, placeholder = "Add a player", autoFocus }: { onPick: (p: PlayerRow) => void; placeholder?: string; autoFocus?: boolean }) {
  const [q, setQ] = useState("");
  const [open, setOpen] = useState(false);
  const { results, loading } = usePlayerSearch(q);
  return (
    <div className="relative">
      <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-ink-3" />
      <input
        value={q}
        autoFocus={autoFocus}
        onChange={(e) => {
          setQ(e.target.value);
          setOpen(true);
        }}
        onFocus={() => setOpen(true)}
        onBlur={() => setTimeout(() => setOpen(false), 150)}
        placeholder={placeholder}
        aria-label={placeholder}
        className="h-11 w-full rounded-lg border border-line bg-panel pl-9 pr-3 text-[15px] outline-none placeholder:text-ink-3 hover:border-line-strong focus:border-accent"
      />
      {open && q.trim().length >= 2 && (
        <ul className="absolute inset-x-0 top-full z-30 mt-1 max-h-80 overflow-y-auto rounded-xl border border-line-strong bg-panel p-1.5 shadow-card">
          {results.length === 0 ? (
            <li className="px-3 py-4 text-center text-sm text-ink-3">{loading ? "Searching…" : `No players match “${q}”.`}</li>
          ) : (
            results.map((p) => (
              <li key={p.id}>
                <button
                  type="button"
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => {
                    onPick(p);
                    setQ("");
                    setOpen(false);
                  }}
                  className="flex w-full items-center gap-2.5 rounded-lg px-2 py-1.5 text-left hover:bg-hover"
                >
                  <PlayerPhoto id={p.id} name={p.display_name} className="size-9 rounded-md bg-raised" />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate font-semibold">{p.display_name}</span>
                    <span className="flex items-center gap-1.5 text-xs text-ink-3"><Flag code={p.flag_code} country={p.country} />{p.team_name} · {p.year}</span>
                  </span>
                  <PositionBadge pos={p.pos} />
                  <Rating value={p.final_ovr} size="sm" />
                  <Plus className="size-4 text-ink-3" />
                </button>
              </li>
            ))
          )}
        </ul>
      )}
    </div>
  );
}
