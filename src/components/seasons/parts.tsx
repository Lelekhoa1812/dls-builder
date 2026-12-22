import Link from "next/link";
import type { Payout, Phase, PlayerChip } from "@/lib/server/seasons";
import type { RewardItem } from "@/lib/dls/rewards";
import { cn } from "@/lib/utils";
import { Rating } from "@/components/ui/rating";
import { PlayerPhoto } from "@/components/ui/player-photo";

export function PhaseBadge({ phase }: { phase: Phase }) {
  const label = { live: "Live", upcoming: "Upcoming", ended: "Ended" }[phase];
  return (
    <span
      className={cn(
        "inline-flex h-5 items-center whitespace-nowrap rounded px-1.5 text-[11px] font-semibold uppercase tracking-wider",
        phase === "live" && "bg-accent text-accent-ink",
        phase === "upcoming" && "border border-line-strong text-ink-2",
        phase === "ended" && "text-ink-3",
      )}
    >
      {label}
    </span>
  );
}

export function PlayerChipLink({ p }: { p: PlayerChip }) {
  return (
    <li>
      <Link
        href={`/players/${p.id}`}
        className="flex items-center gap-2 rounded-lg border border-line bg-raised py-1 pl-1 pr-2.5 pointer-coarse:min-h-11 hover:border-line-strong hover:bg-hover"
      >
        <PlayerPhoto id={p.id} name={p.display_name} className="size-8 shrink-0 rounded-md bg-raised" />
        <Rating value={p.final_ovr} size="sm" />
        <span className="max-w-[10rem] truncate text-sm font-medium">{p.display_name}</span>
      </Link>
    </li>
  );
}

/** Reward names in a line. Legendary ones carry weight, so the best prize is found at a glance. */
export function Rewards({ items, players }: { items: RewardItem[]; players?: Record<number, PlayerChip> }) {
  if (!items.length) return <span className="text-ink-3">–</span>;
  return (
    <ul className="space-y-0.5">
      {items.map((r, i) => {
        const card = r.playerId != null ? players?.[r.playerId] : undefined;
        return (
          <li key={i} className={cn(r.rarity === "legendary" || r.playerId ? "font-semibold text-ink" : "text-ink-2")}>
            {card ? (
              <Link href={`/players/${card.id}`} className="underline decoration-line-strong underline-offset-4 pointer-coarse:inline-flex pointer-coarse:min-h-11 pointer-coarse:items-center hover:text-accent">
                {card.display_name} {card.final_ovr} {card.pos}
              </Link>
            ) : (
              r.label
            )}
          </li>
        );
      })}
    </ul>
  );
}

/** Medal rewards, open while they can still be won and folded away once the competition has ended. */
export function MedalRewards({ payout, phase, name }: { payout: Payout; phase: Phase; name: string }) {
  if (!payout.medals.length) return null;
  return (
    <details open={phase !== "ended"} className="text-sm">
      <summary className="w-fit cursor-pointer rounded text-ink-2 underline decoration-line-strong underline-offset-4 pointer-coarse:py-3 hover:text-ink">
        Rewards<span className="sr-only"> for {name}</span>
      </summary>
      <dl className="mt-3 grid gap-x-6 gap-y-3 sm:grid-cols-3">
        {payout.medals.map((m) => (
          <div key={m.medal}>
            <dt className="mb-0.5">
              <span className="font-semibold">{m.medal}</span>
              {m.need ? <span className="text-ink-3"> · {m.need}</span> : null}
            </dt>
            <dd>
              <Rewards items={m.items} />
            </dd>
          </div>
        ))}
      </dl>
      {payout.matchCoins ? <p className="mt-3 text-ink-3">Coins per match: {payout.matchCoins}</p> : null}
    </details>
  );
}
