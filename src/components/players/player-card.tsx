import Link from "next/link";
import type { PlayerRow } from "@/lib/dls/types";
import { CARD_TYPES, ratingBand, statValue } from "@/lib/dls/stats";
import { cn, fmtOvr } from "@/lib/utils";
import { Flag, PositionBadge } from "@/components/ui/badges";
import { PlayerPhoto } from "@/components/ui/player-photo";
import { PotentialAfter } from "./players-list";
import { FavouriteButton } from "@/components/favourites/favourite-button";

const CARD_STATS = [
  ["SPE", "spe", "spe"], ["ACC", "acc", "acc"], ["STA", "sta", "gkr"], ["STR", "str", "str"],
  ["CON", "con", "con"], ["PAS", "pas", "pas"], ["SHO", "sho", "gkh"], ["TAC", "tac", "tac"],
] as const;

/** Compact "kit" card: shirt-number lettering, tone from card type. */
export function PlayerCard({ p }: { p: PlayerRow }) {
  const tone = p.card_type === "normal" ? undefined : CARD_TYPES[p.card_type]?.tone;
  const gk = p.pos === "GK";
  const stats = p.stats as Record<string, number>;
  return (
    <Link
      href={`/players/${p.id}`}
      className="group relative flex flex-col overflow-hidden rounded-xl border border-line bg-panel transition-[border-color,transform] duration-200 ease-out-expo hover:-translate-y-0.5 hover:border-line-strong"
    >
      <div className="relative h-36 overflow-hidden" style={{ background: tone ? `linear-gradient(160deg, ${tone} 0%, color-mix(in oklab, ${tone} 35%, var(--panel)) 100%)` : "var(--raised)" }}>
        <PlayerPhoto id={p.id} name={p.display_name} className="absolute bottom-0 right-1 h-[132px] w-[132px]" />
        <div className="absolute right-2 top-2">
          <FavouriteButton id={p.id} name={p.display_name} variant="icon" />
        </div>
        <div className="absolute left-3 top-2.5 flex flex-col items-start gap-1">
          <span className={cn("font-display text-[44px] font-bold leading-none tabular", tone ? "text-white" : `band-${ratingBand(p.final_ovr)}`)}>{p.final_ovr}</span>
          <PositionBadge pos={p.pos} className={tone ? "border-white/50 text-white" : ""} />
          <Flag code={p.flag_code} country={p.country} className="mt-0.5" />
        </div>
      </div>
      <div className="px-3 pb-3 pt-2">
        <p className="truncate font-display text-lg font-bold uppercase leading-tight tracking-wide group-hover:text-accent">{p.display_name}</p>
        <p className="truncate text-xs text-ink-3">
          {p.team_name} · {p.year} · {fmtOvr(p.ovr_exact)}
          <PotentialAfter p={p} />
        </p>
        <dl className="mt-2 grid grid-cols-4 gap-x-1 gap-y-1">
          {CARD_STATS.map(([label, out, gkKey]) => {
            const v = statValue(stats[gk ? gkKey : out]);
            return (
              <div key={label} className="text-center">
                <dt className="text-[10px] font-semibold tracking-wider text-ink-3">{gk && label === "STA" ? "GKR" : gk && label === "SHO" ? "GKH" : label}</dt>
                <dd className={cn("font-display text-base font-semibold leading-tight tabular", `band-${ratingBand(v)}`)}>{Math.round(v)}</dd>
              </div>
            );
          })}
        </dl>
      </div>
    </Link>
  );
}
