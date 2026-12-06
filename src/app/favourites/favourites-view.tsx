"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import type { PlayerRow } from "@/lib/dls/types";
import type { PlayerChange } from "@/lib/server/versions";
import { cn } from "@/lib/utils";
import { useFavourites } from "@/components/favourites/use-favourites";
import { PlayerCard } from "@/components/players/player-card";

export function FavouritesView() {
  const { ids, clear } = useFavourites();
  const [players, setPlayers] = useState<PlayerRow[] | null>(null);
  const key = ids.join(",");
  useEffect(() => {
    if (!key) return;
    const ctrl = new AbortController();
    fetch(`/api/players/batch?ids=${key}`, { signal: ctrl.signal })
      .then((r) => r.json())
      .then((d: { items: PlayerRow[] }) => {
        const order = key.split(",").map(Number);
        setPlayers([...d.items].sort((a, b) => order.indexOf(a.id) - order.indexOf(b.id)));
      })
      .catch(() => {});
    return () => ctrl.abort();
  }, [key]);

  const [changes, setChanges] = useState<PlayerChange[]>([]);
  useEffect(() => {
    if (!key) return;
    const ctrl = new AbortController();
    fetch(`/api/players/changes?ids=${key}`, { signal: ctrl.signal })
      .then((r) => r.json())
      .then((d: { items: PlayerChange[] }) => setChanges(d.items))
      .catch(() => {});
    return () => ctrl.abort();
  }, [key]);
  const nameOf = new Map((players ?? []).map((p) => [p.id, p.display_name]));

  if (!key) {
    return (
      <div className="rounded-xl border border-dashed border-line-strong bg-panel px-6 py-14 text-center">
        <p className="font-display text-2xl font-bold uppercase">No favourites yet</p>
        <p className="mx-auto mt-2 max-w-md text-ink-2">Tap the heart on any player card or player page. Favourites stay on this device.</p>
        <Link href="/players" className="mt-4 inline-flex h-10 items-center rounded-lg bg-accent px-4 font-semibold text-accent-ink">Browse players</Link>
      </div>
    );
  }
  const shown = players?.filter((p) => ids.includes(p.id));
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <p className="text-ink-2">{ids.length} {ids.length === 1 ? "player" : "players"}</p>
        <Link href={`/compare?ids=${ids.slice(0, 4).join(",")}`} className="ml-auto flex h-9 items-center rounded-lg border border-line-strong px-3 text-sm font-semibold hover:bg-hover">Compare first {Math.min(4, ids.length)}</Link>
        <button onClick={clear} className="h-9 rounded-lg px-3 text-sm font-semibold text-ink-3 hover:text-danger">Clear all</button>
      </div>
      {changes.length > 0 && (
        <section aria-labelledby="changes-h" className="rounded-xl border border-line bg-panel p-4">
          <h2 id="changes-h" className="font-display text-xl font-bold uppercase tracking-wide">Rating changes</h2>
          <p className="mb-3 text-sm text-ink-3">Overall moves for your favourites between game versions.</p>
          <ul className="grid gap-x-8 gap-y-1.5 sm:grid-cols-2">
            {changes.slice(0, 12).map((c) => (
              <li key={`${c.id}-${c.versionKey}`} className="flex items-baseline gap-2 text-sm">
                <span className={cn("w-9 shrink-0 font-display text-base font-bold tabular", c.ovrDelta > 0 ? "text-great" : "text-danger")}>{c.ovrDelta > 0 ? `+${c.ovrDelta}` : c.ovrDelta}</span>
                <Link href={`/players/${c.id}`} className="min-w-0 truncate font-semibold hover:text-accent">{nameOf.get(c.id) ?? `Player ${c.id}`}</Link>
                <span className="ml-auto shrink-0 text-ink-3">{c.ovrNow != null ? `${c.ovrNow} · ` : ""}<Link href={`/versions/${c.versionKey}`} className="hover:text-ink">{c.label}</Link></span>
              </li>
            ))}
          </ul>
        </section>
      )}
      {!shown ? (
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-5">
          {ids.slice(0, 10).map((id) => (
            <div key={id} className="skeleton h-64 rounded-xl" />
          ))}
        </div>
      ) : (
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-5">
          {shown.map((p) => (
            <PlayerCard key={p.id} p={p} />
          ))}
        </div>
      )}
    </div>
  );
}
