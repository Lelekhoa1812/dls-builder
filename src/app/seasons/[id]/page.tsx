import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import { notFound } from "next/navigation";
import { getSeasonPass, listSeasons, phaseOf } from "@/lib/server/seasons";
import { PhaseBadge, PlayerChipLink, Rewards } from "@/components/seasons/parts";
import { toId } from "@/lib/ids";
import { nf } from "@/lib/utils";

/** Rebuilt every ten minutes, so the status is never far behind the clock. */
export const revalidate = 600;
/** Nothing is built up front: each page is made on its first visit, then cached. */
export const generateStaticParams = () => [];

type Props = PageProps<"/seasons/[id]">;

const dateFmt = new Intl.DateTimeFormat("en-AU", { day: "numeric", month: "long", year: "numeric", timeZone: "Australia/Sydney" });
const fmt = (ms: number) => dateFmt.format(new Date(ms));

async function load(params: Props["params"]) {
  const id = toId((await params).id);
  return id ? getSeasonPass(id) : null;
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const s = await load(params);
  if (!s) return { title: "Season pass not found" };
  return {
    title: `${s.name} season pass rewards, ${fmt(s.startsAt)}`,
    alternates: { canonical: `/seasons/${s.id}` },
    description: `Every Standard and Premium reward in the ${s.name} season pass for Dream League Soccer, tier by tier.`,
  };
}

const linkClass = "text-ink-2 underline decoration-line-strong underline-offset-4 pointer-coarse:inline-flex pointer-coarse:min-h-11 pointer-coarse:items-center hover:text-accent";

export default async function SeasonPassPage({ params }: Props) {
  const s = await load(params);
  if (!s) notFound();
  const all = await listSeasons();
  const at = all.findIndex((x) => x.id === s.id);
  const [newer, older] = [all[at - 1], all[at + 1]];
  const cards = Object.values(s.players);
  const twoOnATier = s.ladder.some((t) => t.premium.filter((r) => r.playerId).length > 1);

  return (
    <div className="mx-auto max-w-[900px] px-4 py-6 lg:px-6">
      <nav aria-label="Breadcrumb" className="mb-4 text-sm">
        <Link href="/seasons" className="text-ink-3 hover:text-ink">
          ← All seasons
        </Link>
      </nav>

      <header className="mb-8">
        <div className="flex items-center gap-4">
          <span
            className="flex size-16 shrink-0 items-center justify-center overflow-hidden rounded-xl ring-1 ring-line"
            style={{ background: s.colorTop && s.colorBottom ? `linear-gradient(160deg, ${s.colorTop}, ${s.colorBottom})` : "var(--raised)" }}
          >
            {s.logoUrl ? <Image src={s.logoUrl} width={64} height={64} alt="" className="size-full object-contain p-1" /> : null}
          </span>
          <div className="min-w-0">
            <h1 className="font-display text-4xl font-bold uppercase leading-none tracking-wide">{s.name}</h1>
            <p className="mt-2 flex flex-wrap items-center gap-2 text-sm text-ink-3">
              <PhaseBadge phase={phaseOf(s)} />
              <span>
                Season pass · {s.endsAt !== null ? `${fmt(s.startsAt)} to ${fmt(s.endsAt)}` : `from ${fmt(s.startsAt)}`}
              </span>
            </p>
          </div>
        </div>
        <dl className="mt-6 grid gap-4 sm:grid-cols-2">
          {([["Standard", s.standard], ["Premium", s.premium]] as const).map(([track, sum]) => (
            <div key={track}>
              <dt className="text-sm text-ink-3">{track} coins and gems</dt>
              <dd className="font-display text-2xl font-bold tabular">
                {nf.format(sum.coins)} coins, {nf.format(sum.gems)} gems
              </dd>
            </div>
          ))}
        </dl>
        {cards.length > 0 ? (
          <div className="mt-5">
            <h2 className="mb-2 text-sm text-ink-3">Special players</h2>
            <ul className="flex flex-wrap gap-2">
              {cards.map((p) => (
                <PlayerChipLink key={p.id} p={p} />
              ))}
            </ul>
          </div>
        ) : null}
      </header>

      <section aria-labelledby="rewards">
        <h2 id="rewards" className="mb-3 font-display text-2xl font-bold uppercase tracking-wide">
          Rewards by tier
        </h2>
        {s.ladder.length === 0 ? (
          <p className="rounded-xl border border-dashed border-line-strong bg-panel px-6 py-10 text-center text-ink-2">No rewards are recorded for this pass.</p>
        ) : (
          <div className="overflow-hidden rounded-xl border border-line bg-panel">
            <table className="w-full table-fixed text-sm">
              <thead className="text-[12px] uppercase tracking-wider text-ink-3">
                <tr className="border-b border-line">
                  <th scope="col" className="w-14 px-4 py-2 text-left font-semibold">Tier</th>
                  <th scope="col" className="px-3 py-2 text-left font-semibold">Standard</th>
                  <th scope="col" className="px-3 py-2 text-left font-semibold">Premium</th>
                </tr>
              </thead>
              <tbody>
                {s.ladder.map((t) => (
                  <tr key={t.tier} className="border-b border-line align-top last:border-b-0">
                    <th scope="row" className="px-4 py-2.5 text-left font-display text-base font-bold tabular">{t.tier}</th>
                    <td className="px-3 py-2.5"><Rewards items={t.standard} players={s.players} /></td>
                    <td className="px-3 py-2.5"><Rewards items={t.premium} players={s.players} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {twoOnATier ? <p className="mt-3 max-w-[68ch] text-sm text-ink-3">Two players share one Premium tier. The game data doesn&apos;t say whether you get both or choose one.</p> : null}
      </section>

      <nav aria-label="Other season passes" className="mt-8 flex flex-wrap justify-between gap-x-6 gap-y-2 text-sm">
        {older ? <Link href={`/seasons/${older.id}`} className={linkClass}>← {older.name}, {fmt(older.startsAt)}</Link> : <span />}
        {newer ? <Link href={`/seasons/${newer.id}`} className={linkClass}>{newer.name}, {fmt(newer.startsAt)} →</Link> : null}
      </nav>
    </div>
  );
}
