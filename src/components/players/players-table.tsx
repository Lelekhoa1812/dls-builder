import Link from "next/link";
import { ArrowDown, ArrowUp } from "lucide-react";
import type { PlayerRow } from "@/lib/dls/types";
import { ratingBand, statValue } from "@/lib/dls/stats";
import { cardPotential } from "@/lib/dls/upgrade";
import { age, cn, fmtOvr } from "@/lib/utils";
import { Rating } from "@/components/ui/rating";
import { CardTypeBadge, Flag, PositionBadge } from "@/components/ui/badges";
import { PlayerPhoto } from "@/components/ui/player-photo";
import { ScrollTable } from "@/components/ui/scroll-table";

const OUT = ["spe", "acc", "sta", "str", "con", "pas", "sho", "tac"] as const;
/** A list of only keepers shows their two keeper stats, labelled and sorted as such. A mixed list keeps one meaning per column. */
const GK = ["spe", "acc", "gkr", "str", "con", "pas", "gkh", "tac"] as const;

const statFor = (p: PlayerRow, k: string) => statValue((p.stats as Record<string, number>)[k]);

export function SortHeader({ k, label, sort, dir, href, title }: { k: string; label: string; sort: string; dir: string; href: (k: string, dir: string) => string; title?: string }) {
  const on = sort === k;
  const nextDir = on && dir === "desc" ? "asc" : "desc";
  return (
    <th scope="col" className="px-1 py-2 text-center font-semibold" aria-sort={on ? (dir === "asc" ? "ascending" : "descending") : "none"}>
      <Link href={href(k, nextDir)} scroll={false} title={title} className={cn("inline-flex items-center gap-0.5 rounded px-1 hover:text-ink", on && "text-accent")}>
        {label}
        {on && (dir === "asc" ? <ArrowUp className="size-3" /> : <ArrowDown className="size-3" />)}
      </Link>
    </th>
  );
}

export function PlayersTable({ items, sort, dir, sortHref, label = "Players table" }: { items: PlayerRow[]; label?: string; sort: string; dir: string; sortHref: (k: string, dir: string) => string }) {
  const cols = items.length > 0 && items.every((p) => p.pos === "GK") ? GK : OUT;
  return (
    <ScrollTable label={label} className="rounded-xl border border-line bg-panel">
      <table className="w-full min-w-[900px] border-collapse text-sm">
        <thead className="sticky top-0 bg-panel text-[12px] uppercase tracking-wider text-ink-3">
          <tr className="border-b border-line">
            <th scope="col" className="py-2 pl-3 pr-2 text-left font-semibold">Player</th>
            <th scope="col" className="px-1 py-2 font-semibold">Pos</th>
            <SortHeader k="ovr" label="OVR" sort={sort} dir={dir} href={sortHref} title="Overall" />
            <SortHeader k="potential" label="Pot" sort={sort} dir={dir} href={sortHref} title="Potential: overall when fully developed" />
            {cols.map((s) => (
              <SortHeader key={s} k={s} label={s.toUpperCase()} sort={sort} dir={dir} href={sortHref} />
            ))}
            <SortHeader k="total" label="Total" sort={sort} dir={dir} href={sortHref} title="Sum of all stats" />
            <SortHeader k="height" label="Ht" sort={sort} dir={dir} href={sortHref} title="Height (cm)" />
            <th scope="col" className="px-1 py-2 font-semibold">Foot</th>
            <SortHeader k="age" label="Age" sort={sort} dir={dir} href={sortHref} />
          </tr>
        </thead>
        <tbody>
          {items.map((p) => (
            <tr key={p.id} className="group border-b border-line last:border-b-0 hover:bg-hover">
              <td className="py-1.5 pl-3 pr-2">
                <Link href={`/players/${p.id}`} className="flex items-center gap-3 pointer-coarse:min-h-11">
                  <PlayerPhoto id={p.id} name={p.display_name} className="size-10 shrink-0 rounded-lg bg-raised" />
                  <span className="min-w-0">
                    <span className="flex items-center gap-2">
                      <span className="truncate text-[15px] font-semibold group-hover:text-accent">{p.display_name}</span>
                      <CardTypeBadge type={p.card_type} />
                      {p.retired && <span className="rounded border border-line px-1 text-[10px] uppercase text-ink-3">Removed</span>}
                    </span>
                    <span className="flex items-center gap-1.5 text-xs text-ink-3">
                      <Flag code={p.flag_code} country={p.country} />
                      <span className="truncate">{p.team_name}</span>
                      <span aria-hidden>·</span>
                      <span>{p.year}</span>
                    </span>
                  </span>
                </Link>
              </td>
              <td className="px-1 text-center">
                <PositionBadge pos={p.pos} />
                {p.sec_pos && <div className="mt-0.5 text-[11px] text-ink-3">{p.sec_pos.replaceAll(",", ", ")}</div>}
              </td>
              <td className="px-1 text-center">
                <div className="flex flex-col items-center">
                  <Rating value={p.final_ovr} exact={p.ovr_exact} size="md" />
                  <span className="mt-0.5 text-[11px] tabular text-ink-3">{fmtOvr(p.ovr_exact)}</span>
                </div>
              </td>
              <td className={cn("px-1 text-center font-display text-[17px] font-semibold tabular", `band-${ratingBand(cardPotential(p))}`)}>{fmtOvr(cardPotential(p))}</td>
              {cols.map((s) => {
                const v = statFor(p, s);
                return (
                  <td key={s} className={cn("px-1 text-center font-display text-[17px] font-semibold tabular", `band-${ratingBand(v)}`)}>
                    {Math.round(v)}
                  </td>
                );
              })}
              <td className="px-1 text-center tabular text-ink-2">{p.total_stat ? Math.round(p.total_stat / 10) : "–"}</td>
              <td className="px-1 text-center tabular text-ink-2">{p.height ?? "–"}</td>
              <td className="px-1 text-center text-ink-2">{p.foot?.[0] ?? "–"}</td>
              <td className="px-1 pr-3 text-center tabular text-ink-2">{age(p) ?? "–"}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </ScrollTable>
  );
}
