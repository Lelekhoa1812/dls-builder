import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { getPlayer } from "@/lib/server/players";
import { DEV_COEFFICIENTS, STAT_LABELS, POSITION_NAMES } from "@/lib/dls/stats";
import { toId } from "@/lib/ids";
import { fmtOvr } from "@/lib/utils";
import { UpgradeLab } from "@/components/player/upgrade-lab";
import { UpgradePicker } from "./picker";
import { Rating } from "@/components/ui/rating";
import { Flag, PositionBadge } from "@/components/ui/badges";
import { PlayerPhoto } from "@/components/ui/player-photo";

export const metadata: Metadata = {
  alternates: { canonical: "/upgrade" },
  title: "Upgrade",
  description: "Simulate Dream League Soccer player development: spend 100 development points, see each stat's cost and the overall you end up with.",
};

export default async function UpgradePage({ searchParams }: PageProps<"/upgrade">) {
  const sp = await searchParams;
  const id = toId(sp.p);
  const p = id ? await getPlayer(id) : null;
  return (
    <div className="mx-auto max-w-[1100px] px-4 py-6 lg:px-6">
      <header className="mb-5">
        <h1 className="font-display text-4xl font-bold uppercase tracking-wide">Upgrade</h1>
        <p className="mt-1 max-w-[70ch] text-ink-2">
          Every standard card has 100 development points. Each stat costs a different number of points per +1, so the same budget lands differently depending on where you spend it.
        </p>
      </header>
      <Suspense>
        <UpgradePicker />
      </Suspense>
      {p ? (
        <div className="mt-6 space-y-4">
          <div className="flex items-center gap-4 rounded-xl border border-line bg-panel p-3">
            <PlayerPhoto id={p.id} name={p.display_name} className="size-16 rounded-lg bg-raised" />
            <div className="min-w-0 flex-1">
              <Link href={`/players/${p.id}`} className="font-display text-2xl font-bold uppercase hover:text-accent">{p.display_name}</Link>
              <p className="flex flex-wrap items-center gap-2 text-sm text-ink-3">
                <PositionBadge pos={p.pos} /> {POSITION_NAMES[p.pos]} · <Flag code={p.flag_code} country={p.country} /> {p.team_name} · {p.year}
              </p>
            </div>
            <div className="text-right">
              <Rating value={p.final_ovr} size="lg" />
              <p className="mt-1 text-xs tabular text-ink-3">{fmtOvr(p.ovr_exact)}</p>
            </div>
          </div>
          <UpgradeLab key={p.id} pos={p.pos} stats={p.stats} cardType={p.card_type} initial={typeof sp.build === "string" ? sp.build : null} />
        </div>
      ) : (
        <div className="mt-6 grid gap-6 md:grid-cols-2">
          <div className="rounded-xl border border-dashed border-line-strong bg-panel p-6">
            <p className="font-display text-2xl font-bold uppercase">Pick a player to start</p>
            <p className="mt-2 text-ink-2">Search above for any standard card. Special cards (Dynamic Star, Champion and friends) arrive already fully developed.</p>
          </div>
          <div className="rounded-xl border border-line bg-panel">
            <table className="w-full text-sm">
              <caption className="px-4 pb-1 pt-4 text-left font-display text-lg font-bold uppercase">Cost per +1</caption>
              <tbody>
                {Object.entries(DEV_COEFFICIENTS).map(([k, v]) => (
                  <tr key={k} className="border-t border-line">
                    <th scope="row" className="px-4 py-2 text-left font-medium text-ink-2">{STAT_LABELS[k as keyof typeof STAT_LABELS].long}</th>
                    <td className="px-4 py-2 text-right tabular">{v} pts</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
