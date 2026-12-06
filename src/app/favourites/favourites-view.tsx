"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import type { PlayerRow } from "@/lib/dls/types";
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
