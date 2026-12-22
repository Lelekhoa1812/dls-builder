import Link from "next/link";
import type { PlayerRow } from "@/lib/dls/types";
import { ratingBand, statValue } from "@/lib/dls/stats";
import { cardPotential, canDevelop } from "@/lib/dls/upgrade";
import { cn, fmtOvr } from "@/lib/utils";
import { Rating } from "@/components/ui/rating";
import { Flag, PositionBadge } from "@/components/ui/badges";
import { PlayerPhoto } from "@/components/ui/player-photo";

const KEYS = [["SPE", "spe", "spe"], ["ACC", "acc", "acc"], ["STA", "sta", "gkr"], ["STR", "str", "str"], ["CON", "con", "con"], ["PAS", "pas", "pas"], ["SHO", "sho", "gkh"], ["TAC", "tac", "tac"]] as const;

/** " → 95.3" after the exact overall, for a card that still has points to spend. */
export function PotentialAfter({ p }: { p: PlayerRow }) {
  if (!canDevelop(p.card_type)) return null;
  return (
    <>
      <span aria-hidden> → </span>
      <span className="sr-only"> overall, potential </span>
      <span className="font-semibold text-ink-2">{fmtOvr(cardPotential(p))}</span>
    </>
  );
}

/** Phone layout of the results table: identity and OVR first, all eight stats in one compact row. */
export function PlayersList({ items }: { items: PlayerRow[] }) {
  return (
    <ul className="divide-y divide-line overflow-hidden rounded-xl border border-line bg-panel">
      {items.map((p) => {
        const gk = p.pos === "GK";
        const s = p.stats as Record<string, number>;
        return (
          <li key={p.id}>
            <Link href={`/players/${p.id}`} className="block px-3 py-2.5 active:bg-hover">
              <div className="flex items-center gap-3">
                <PlayerPhoto id={p.id} name={p.display_name} className="size-11 shrink-0 rounded-lg bg-raised" />
                <div className="min-w-0 flex-1">
                  <p className="truncate font-semibold">{p.display_name}</p>
                  <p className="flex items-center gap-1.5 text-xs text-ink-3">
                    <Flag code={p.flag_code} country={p.country} />
                    <span className="truncate">{p.team_name} · {p.year}</span>
                  </p>
                </div>
                <PositionBadge pos={p.pos} />
                <div className="flex flex-col items-center">
                  <Rating value={p.final_ovr} />
                  <span className="text-[10px] tabular text-ink-3">{fmtOvr(p.ovr_exact)}<PotentialAfter p={p} /></span>
                </div>
              </div>
              <dl className="mt-2 grid grid-cols-8 gap-0.5 pl-14">
                {KEYS.map(([label, out, gkKey]) => {
                  const v = statValue(s[gk ? gkKey : out]);
                  return (
                    <div key={label} className="text-center">
                      <dt className="text-[9px] font-semibold tracking-wider text-ink-3">{gk && label === "STA" ? "GKR" : gk && label === "SHO" ? "GKH" : label}</dt>
                      <dd className={cn("font-display text-[15px] font-semibold leading-tight tabular", `band-${ratingBand(v)}`)}>{Math.round(v)}</dd>
                    </div>
                  );
                })}
              </dl>
            </Link>
          </li>
        );
      })}
    </ul>
  );
}

import { PlayersTable } from "./players-table";

/** Table on tablet/desktop, compact list on phones. */
export function ResponsivePlayers(props: React.ComponentProps<typeof PlayersTable>) {
  return (
    <>
      <div className="md:hidden">
        <PlayersList items={props.items} />
      </div>
      <div className="hidden md:block">
        <PlayersTable {...props} />
      </div>
    </>
  );
}
