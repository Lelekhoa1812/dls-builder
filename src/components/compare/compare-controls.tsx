"use client";
import { X } from "lucide-react";
import { usePathname, useRouter } from "next/navigation";
import { useTransition } from "react";
import { PlayerPicker } from "./player-picker";

export function CompareControls({ ids, max = 4 }: { ids: number[]; max?: number }) {
  const router = useRouter();
  const path = usePathname();
  const [pending, start] = useTransition();
  const go = (next: number[]) => start(() => router.replace(next.length ? `${path}?ids=${next.join(",")}` : path, { scroll: false }));
  return (
    <div className="flex flex-wrap items-center gap-3">
      <div className="min-w-64 flex-1">
        {ids.length < max ? (
          <PlayerPicker placeholder={ids.length ? "Add another player to compare" : "Search for a player to compare"} onPick={(p) => !ids.includes(p.id) && go([...ids, p.id])} autoFocus={ids.length === 0} />
        ) : (
          <p className="text-sm text-ink-3">Comparing the maximum of {max}. Remove one to add another.</p>
        )}
      </div>
      {ids.length > 0 && (
        <button onClick={() => go([])} className="flex h-11 items-center gap-1.5 rounded-lg px-3 text-sm font-semibold text-ink-3 hover:text-ink">
          <X className="size-4" /> Clear all
        </button>
      )}
      {pending && <span className="text-sm text-ink-3">Loading…</span>}
    </div>
  );
}

export function RemoveButton({ ids, id, name }: { ids: number[]; id: number; name: string }) {
  const router = useRouter();
  const path = usePathname();
  const next = ids.filter((x) => x !== id);
  return (
    <button
      onClick={() => router.replace(next.length ? `${path}?ids=${next.join(",")}` : path, { scroll: false })}
      aria-label={`Remove ${name} from comparison`}
      className="absolute right-0 top-1 z-10 grid size-11 place-items-center rounded-lg text-ink-2 hover:bg-hover hover:text-ink"
    >
      <X className="size-4" />
    </button>
  );
}
