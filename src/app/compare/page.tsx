import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { getPlayersByIds } from "@/lib/server/players";
import { OUTFIELD_STATS, STAT_LABELS, cardTypeLabel, ratingBand, statValue, type StatKey } from "@/lib/dls/stats";
import { toIds } from "@/lib/ids";
import { CompareTabs } from "@/components/compare/compare-tabs";
import { age, cn, floorOvr, fmtOvr } from "@/lib/utils";
import { Rating } from "@/components/ui/rating";
import { Flag, PositionBadge } from "@/components/ui/badges";
import { PlayerPhoto } from "@/components/ui/player-photo";
import { StatRadar } from "@/components/player/stat-radar";
import { CompareControls, RemoveButton } from "@/components/compare/compare-controls";
import { ScrollTable } from "@/components/ui/scroll-table";

export const metadata: Metadata = { alternates: { canonical: "/compare" }, title: "Compare players", description: "Put up to four Dream League Soccer cards side by side: every stat, the radar overlay and the physical profile." };

const COLORS = ["var(--accent)", "#38d9ea", "#ff8a7a", "#c792ff"];

export default async function ComparePage({ searchParams }: PageProps<"/compare">) {
  const sp = await searchParams;
  const ids = toIds(typeof sp.ids === "string" ? sp.ids : "", 4);
  const rows = await getPlayersByIds(ids);
  const players = ids.map((id) => rows.find((r) => r.id === id)).filter((p) => !!p);
  const anyGk = players.some((p) => p.pos === "GK");
  const allGk = players.length > 0 && players.every((p) => p.pos === "GK");
  const keys: StatKey[] = allGk ? ["spe", "acc", "gkr", "str", "con", "pas", "gkh", "tac"] : [...OUTFIELD_STATS];
  const val = (p: (typeof players)[number], k: StatKey) => statValue((p.stats as Record<string, number>)[k]);
  const best = (k: StatKey) => Math.max(...players.map((p) => val(p, k)));
  const facts: { label: string; get: (p: (typeof players)[number]) => string | number | null; num?: boolean; lowBetter?: boolean }[] = [
    { label: "Exact overall", get: (p) => floorOvr(Number(p.ovr_exact ?? p.final_ovr)), num: true },
    { label: "Stat total", get: (p) => (p.total_stat ? p.total_stat / 10 : null), num: true },
    { label: "Age", get: (p) => age(p), num: true, lowBetter: true },
    { label: "Height (cm)", get: (p) => p.height, num: true },
    { label: "Weight (kg)", get: (p) => p.weight },
    { label: "Foot", get: (p) => p.foot },
    { label: "Card", get: (p) => `${cardTypeLabel(p.card_type)} ${p.year ?? ""}` },
    { label: "Club", get: (p) => p.team_name },
  ];

  return (
    <div className="mx-auto max-w-[1280px] px-4 py-6 lg:px-6">
      <header className="mb-5">
        <h1 className="font-display text-4xl font-bold uppercase tracking-wide">Compare players</h1>
        <p className="mt-1 text-ink-2">Up to four cards side by side. The best value in each row is highlighted.</p>
      </header>
      <CompareTabs on="players" />
      <Suspense>
        <CompareControls ids={players.map((p) => p.id)} />
      </Suspense>

      {players.length === 0 ? (
        <div className="mt-6 rounded-xl border border-dashed border-line-strong bg-panel px-6 py-14 text-center">
          <p className="font-display text-2xl font-bold uppercase">Pick two players to start</p>
          <p className="mx-auto mt-2 max-w-md text-ink-2">
            Search above, or try{" "}
            <Link className="text-accent underline" href="/compare?ids=27509,27512">Nico Williams v Rodrigo de Paul</Link>.
          </p>
        </div>
      ) : (
        <div className="mt-6 space-y-6">
          <div className="grid gap-3" style={{ gridTemplateColumns: `repeat(${players.length}, minmax(0, 1fr))` }}>
            {players.map((p, i) => (
              <div key={p.id} className="relative overflow-hidden rounded-xl border border-line bg-panel">
                <div className="h-1" style={{ background: COLORS[i] }} />
                <RemoveButton ids={players.map((x) => x.id)} id={p.id} name={p.display_name} />
                <Link href={`/players/${p.id}`} className="flex flex-col items-center p-4 text-center hover:bg-hover">
                  <PlayerPhoto id={p.id} name={p.display_name} className="size-24 rounded-xl bg-raised sm:size-28" />
                  <p className="mt-2 font-display text-xl font-bold uppercase leading-tight">{p.display_name}</p>
                  <p className="mt-1 flex items-center gap-1.5 text-xs text-ink-3"><Flag code={p.flag_code} country={p.country} decorative />{p.country}</p>
                  <div className="mt-2 flex items-center gap-2">
                    <PositionBadge pos={p.pos} />
                    <Rating value={p.final_ovr} />
                  </div>
                  <p className="mt-1 text-xs tabular text-ink-3">{fmtOvr(p.ovr_exact)}</p>
                </Link>
              </div>
            ))}
          </div>

          <div className="grid gap-6 lg:grid-cols-[1fr_340px]">
            <ScrollTable label="Stats side by side" className="rounded-xl border border-line bg-panel">
              <table className="w-full text-sm">
                <tbody>
                  {keys.map((k) => (
                    <tr key={k} className="border-b border-line last:border-b-0">
                      <th scope="row" className="w-28 px-4 py-2.5 text-left font-semibold text-ink-2">{STAT_LABELS[k].long}</th>
                      {players.map((p) => {
                        const v = val(p, k);
                        const top = players.length > 1 && v === best(k);
                        return (
                          <td key={p.id} className="px-3 py-2.5">
                            <div className="flex items-center gap-2">
                              <span className={cn("w-11 font-display text-xl font-semibold tabular", `band-${ratingBand(v)}`, top && "underline decoration-2 underline-offset-4")}>{v % 1 ? v.toFixed(1) : v}</span>
                              <span className="relative hidden h-1.5 flex-1 overflow-hidden rounded-full bg-line sm:block">
                                <span className={cn("absolute inset-y-0 left-0 rounded-full", `bg-band-${ratingBand(v)}`)} style={{ width: `${v}%` }} />
                              </span>
                            </div>
                          </td>
                        );
                      })}
                    </tr>
                  ))}
                  {facts.map((f) => {
                    const vals = players.map(f.get);
                    const nums = vals.filter((v): v is number => typeof v === "number");
                    const target = f.num && nums.length > 1 ? (f.lowBetter ? Math.min(...nums) : Math.max(...nums)) : null;
                    return (
                      <tr key={f.label} className="border-b border-line last:border-b-0">
                        <th scope="row" className="px-4 py-2.5 text-left font-semibold text-ink-2">{f.label}</th>
                        {vals.map((v, i) => (
                          <td key={i} className={cn("px-3 py-2.5 tabular", v === target && "font-bold text-accent")}>
                            {v == null ? "–" : typeof v === "number" && !Number.isInteger(v) ? v.toFixed(1) : v}
                          </td>
                        ))}
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </ScrollTable>
            <div className="rounded-xl border border-line bg-panel p-4">
              <StatRadar keys={keys} series={players.map((p, i) => ({ label: p.display_name, color: COLORS[i], values: Object.fromEntries(keys.map((k) => [k, val(p, k)])) }))} />
              <ul className="mt-2 space-y-1 text-sm">
                {players.map((p, i) => (
                  <li key={p.id} className="flex items-center gap-2"><span className="size-2.5 rounded-full" style={{ background: COLORS[i] }} />{p.display_name}</li>
                ))}
              </ul>
              {anyGk && !allGk && <p className="mt-3 text-xs text-ink-3">Goalkeepers are compared on outfield stats here. Compare keepers with each other to see reactions and handling.</p>}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
