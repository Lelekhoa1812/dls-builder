import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { getPlayer } from "@/lib/server/players";
import { POSITION_NAMES } from "@/lib/dls/stats";
import { toId } from "@/lib/ids";
import { fmtOvr } from "@/lib/utils";
import { UpgradeWorkspace } from "@/components/upgrade/workspace";
import { UpgradePicker } from "./picker";
import { Rating } from "@/components/ui/rating";
import { Flag, PositionBadge } from "@/components/ui/badges";
import { PlayerPhoto } from "@/components/ui/player-photo";

export const metadata: Metadata = {
  alternates: { canonical: "/upgrade" },
  title: "Upgrade",
  description: "Plan a Dream League Soccer player upgrade: pick a playing style, see which coaches to use and what to aim for, and re-plan as you train.",
};

export default async function UpgradePage({ searchParams }: PageProps<"/upgrade">) {
  const sp = await searchParams;
  const id = toId(sp.p);
  const p = id ? await getPlayer(id) : null;
  const header = p && (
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
  );
  return (
    <div className="mx-auto max-w-[1180px] px-4 py-6 lg:px-6">
      <header className="mb-5">
        <h1 className="font-display text-4xl font-bold uppercase tracking-wide">Upgrade</h1>
        <p className="mt-1 max-w-[70ch] text-ink-2">
          A standard card has 100 development points. Say what you want the player to be and get a plan: which coaches to use, what to aim for, and what to do next.
        </p>
      </header>
      <Suspense>
        <UpgradePicker />
      </Suspense>
      <Suspense>
        <UpgradeWorkspace header={header} player={p ? { id: p.id, name: p.display_name, pos: p.pos, cardType: p.card_type, stats: p.stats } : null} />
      </Suspense>
    </div>
  );
}
