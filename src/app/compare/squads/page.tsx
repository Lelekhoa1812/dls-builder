import type { Metadata } from "next";
import Link from "next/link";
import { CompareTabs } from "@/components/compare/compare-tabs";
import { SquadChooser } from "@/components/compare/squad-chooser";
import { PlayerPhoto } from "@/components/ui/player-photo";
import { Rating } from "@/components/ui/rating";
import { decodeSquadIds, type SquadState } from "@/lib/dls/squad";
import { compareSquads } from "@/lib/dls/squad-compare";
import { OUTFIELD_STATS, STAT_LABELS } from "@/lib/dls/stats";
import type { PlayerRow } from "@/lib/dls/types";
import { SQUAD_ID } from "@/lib/ids";
import { currentUser } from "@/lib/server/auth";
import { listPublicSquads, listUserSquads } from "@/lib/server/community";
import { getPlayersByIds } from "@/lib/server/players";
import { getSavedSquad } from "@/lib/server/squads";
import { cn } from "@/lib/utils";

export const metadata: Metadata = {
  title: "Compare squads",
  description: "Put two Dream League Soccer squads side by side: line ratings, average stats and every position head to head.",
  alternates: { canonical: "/compare/squads" },
};

type Loaded = { squad: SquadState; href: string };

async function load(ref: string | null): Promise<Loaded | null> {
  if (!ref) return null;
  const saved = SQUAD_ID.test(ref) ? await getSavedSquad(ref) : null;
  const raw = saved ? { name: saved.name, formation: saved.formation, slots: saved.payload.slots, bench: saved.payload.bench } : decodeSquadIds(ref);
  if (!raw) return null;
  const byId = new Map((await getPlayersByIds([...raw.slots.filter((x): x is number => !!x), ...raw.bench])).map((p) => [p.id, p]));
  const squad = { name: raw.name, formation: raw.formation, slots: raw.slots.map((id) => (id ? (byId.get(id) ?? null) : null)), bench: raw.bench.flatMap((id) => byId.get(id) ?? []) };
  return { squad, href: saved ? `/squad-builder/${saved.id}` : `/squad-builder?s=${encodeURIComponent(ref)}` };
}

const ovr = (p: PlayerRow | null) => (p ? Number(p.ovr_exact ?? p.final_ovr) : null);
const fmt = (v: number | null) => (v === null ? "–" : v.toFixed(1));

/** One measure for both squads. The better side is bold and says by how much, so colour is never the only signal. */
function Versus({ label, a, b, unit = "" }: { label: string; a: number | null; b: number | null; unit?: string }) {
  const d = a === null || b === null ? 0 : Math.round((a - b) * 10) / 10;
  const side = (v: number | null, lead: number, right: boolean) => (
    <td className={cn("w-[36%] py-2.5 tabular", right ? "pl-2 pr-4 text-left" : "pl-4 pr-2 text-right")}>
      <span className={cn("inline-flex items-baseline gap-2", !right && "flex-row-reverse")}>
        <span className={cn("font-display text-xl", lead > 0 ? "font-bold text-ink" : "font-medium text-ink-2")}>{fmt(v)}{v !== null && unit}</span>
        {lead > 0 && <span className="text-sm font-semibold text-accent">+{lead.toFixed(1)}</span>}
      </span>
    </td>
  );
  return (
    <tr className="border-b border-line last:border-b-0">
      {side(a, d, false)}
      <th scope="row" className="py-2.5 text-center text-sm font-semibold text-ink-2">{label}</th>
      {side(b, -d, true)}
    </tr>
  );
}

function Panel({ title, a, b, children }: { title: string; a: string; b: string; children: React.ReactNode }) {
  return (
    <section className="min-w-0">
      <h2 className="mb-3 font-display text-2xl font-bold uppercase tracking-wide">{title}</h2>
      <div className="overflow-hidden rounded-xl border border-line bg-panel">
        <table className="w-full table-fixed">
          <thead className="text-sm text-ink-3"><tr className="border-b border-line"><th scope="col" className="w-[36%] truncate py-2 pl-4 pr-2 text-right font-semibold">{a}</th><td /><th scope="col" className="w-[36%] truncate py-2 pl-2 pr-4 text-left font-semibold">{b}</th></tr></thead>
          <tbody>{children}</tbody>
        </table>
      </div>
    </section>
  );
}

function PairSide({ role, player, lead, right }: { role: string; player: PlayerRow | null; lead: number; right?: boolean }) {
  return (
    <div className={cn("flex min-w-0 items-center gap-2 sm:gap-3", right && "flex-row-reverse text-right")}>
      {player ? <PlayerPhoto id={player.id} name="" className="size-9 shrink-0 rounded-lg bg-raised sm:size-11" /> : <span aria-hidden className="size-9 shrink-0 rounded-lg border border-dashed border-line-strong sm:size-11" />}
      <div className="min-w-0 flex-1">
        <p className="truncate text-sm font-semibold sm:text-base">{player ? <Link href={`/players/${player.id}`} className="hover:text-accent">{player.display_name}</Link> : <span className="text-ink-3">Empty</span>}</p>
        <p className="text-xs text-ink-3">{role}{lead > 0 && <span className="font-semibold text-accent"> +{lead.toFixed(1)}</span>}</p>
      </div>
      {player && <Rating value={player.final_ovr} size="sm" />}
    </div>
  );
}

export default async function CompareSquadsPage({ searchParams }: PageProps<"/compare/squads">) {
  const sp = await searchParams;
  const one = (v: unknown) => (typeof v === "string" && v.length <= 1500 ? v : null);
  const [ra, rb] = [one(sp.a), one(sp.b)];
  const user = await currentUser();
  const [a, b] = await Promise.all([load(ra), load(rb)]);
  const choosing = !a || !b;
  const [mine, top] = choosing ? await Promise.all([user ? listUserSquads(user.id) : [], listPublicSquads({ sort: "top", page: 1 })]) : [[], { items: [] }];
  const option = (s: { id: string; name: string; formation: string; avgOvr: number | null }) => ({ id: s.id, name: s.name, detail: `${s.formation}${s.avgOvr === null ? "" : `, ${s.avgOvr.toFixed(1)}`}` });
  const c = a && b ? compareSquads(a.squad, b.squad) : null;
  const names: [string, string] = [a?.squad.name ?? "First squad", b?.squad.name ?? "Second squad"];

  return (
    <div className="mx-auto max-w-[1100px] px-4 py-6 lg:px-6">
      <header className="mb-5">
        <h1 className="font-display text-4xl font-bold uppercase tracking-wide">Compare squads</h1>
        <p className="mt-1 max-w-[70ch] text-ink-2">Two squads side by side. The stronger side of each row is in bold, with its lead.</p>
      </header>
      <CompareTabs on="squads" />
      <div className="grid gap-3 sm:grid-cols-2">
        {([["a", a, ra, rb], ["b", b, rb, ra]] as const).map(([side, s, ref, other], i) => (
          <section key={side} aria-label={i ? "Second squad" : "First squad"} className="min-w-0 rounded-xl border border-line bg-panel p-4">
            <h2 className="break-words font-display text-2xl font-bold uppercase leading-tight">{s ? <Link href={s.href} className="hover:text-accent">{s.squad.name}</Link> : i ? "Second squad" : "First squad"}</h2>
            {s && <p className="mb-1 text-sm text-ink-3">{s.squad.formation} · {s.squad.slots.filter(Boolean).length}/11 starters</p>}
            <div className={s ? "-ml-3" : "mt-3"}>
              <SquadChooser side={side} current={s ? ref : null} other={other} missing={!!ref && !s} mine={mine.map(option)} community={top.items.map(option)} />
            </div>
          </section>
        ))}
      </div>

      {c && a && b && (
        <div className="mt-8 space-y-8">
          <div className="grid gap-x-6 gap-y-8 lg:grid-cols-2">
            <Panel title="Ratings" a={names[0]} b={names[1]}>
              <Versus label="Overall" a={c.ratings.a.overall} b={c.ratings.b.overall} />
              <Versus label="Attack" a={c.ratings.a.att} b={c.ratings.b.att} />
              <Versus label="Midfield" a={c.ratings.a.mid} b={c.ratings.b.mid} />
              <Versus label="Defence" a={c.ratings.a.def} b={c.ratings.b.def} />
              <Versus label="Keeper" a={c.ratings.a.gk} b={c.ratings.b.gk} />
              <Versus label="Height" a={c.ratings.a.height} b={c.ratings.b.height} unit=" cm" />
            </Panel>
            <Panel title="Average stats, outfield" a={names[0]} b={names[1]}>
              {OUTFIELD_STATS.map((k) => <Versus key={k} label={STAT_LABELS[k].long} a={c.stats.a[k]} b={c.stats.b[k]} />)}
            </Panel>
          </div>
          <section>
            <h2 className="font-display text-2xl font-bold uppercase tracking-wide">Position by position</h2>
            <p className="mb-3 mt-1 text-sm text-ink-3">
              Each role is matched with the nearest one in the other formation.
              {c.shared.length > 0 && ` In both squads: ${c.shared.map((p) => p.display_name).join(", ")}.`}
            </p>
            <div aria-hidden className="grid grid-cols-2 gap-4 px-4 pb-1 text-sm font-semibold text-ink-3 sm:gap-10"><span className="truncate">{names[0]}</span><span className="truncate text-right">{names[1]}</span></div>
            <ul className="divide-y divide-line rounded-xl border border-line bg-panel">
              {c.pairs.map((row, i) => {
                const [x, y] = [ovr(row.a.player), ovr(row.b.player)];
                const d = x === null || y === null ? 0 : Math.round((x - y) * 10) / 10;
                return (
                  <li key={i} className="grid grid-cols-2 gap-4 px-3 py-2.5 sm:gap-10 sm:px-4">
                    <PairSide role={row.a.role} player={row.a.player} lead={d} />
                    <PairSide role={row.b.role} player={row.b.player} lead={-d} right />
                  </li>
                );
              })}
            </ul>
          </section>
        </div>
      )}
    </div>
  );
}
