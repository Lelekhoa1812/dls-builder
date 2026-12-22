import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { PlayerPhoto } from "@/components/ui/player-photo";
import { Flag, PositionBadge } from "@/components/ui/badges";
import { Rating } from "@/components/ui/rating";
import { cardTypeLabel } from "@/lib/dls/stats";
import {
  NEW_CARD_LIMIT,
  getVersion,
  getVersionDetail,
  type ChangeRow,
  type NewCardRow,
} from "@/lib/server/versions";
import { cn, nf } from "@/lib/utils";
import { ScrollTable } from "@/components/ui/scroll-table";

/** Card data changes weekly. The page is served from the edge and rebuilt in the background at most once an hour. */
export const revalidate = 3600;
/** Nothing is built up front: each page is made on its first visit, then cached. */
export const generateStaticParams = () => [];

type Props = PageProps<"/versions/[key]">;

const dateFmt = new Intl.DateTimeFormat("en-AU", { day: "numeric", month: "long", year: "numeric", timeZone: "Australia/Sydney" });
const gameName = (g: string) => g.replace(/^dls(\d+)$/i, "DLS $1");

/** Signed change with a true minus sign for falls. */
const signed = (n: number) => (n > 0 ? `+${n}` : n < 0 ? `−${Math.abs(n)}` : "0");
const deltaTone = (n: number | null | undefined) => (n == null || n === 0 ? "text-ink-2" : n > 0 ? "text-great" : "text-low");

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { key } = await params;
  const v = await getVersion(key);
  if (!v) return { title: "Version not found" };
  return {
    title: `${v.label} changes`,
    alternates: { canonical: `/versions/${key}` },
    description: `Biggest overall upgrades and downgrades, and new cards, for ${gameName(v.game)} roster version ${v.label}.`,
  };
}

function PlayerCell({ id, name, country, flagCode, teamName, hasPhoto }: Pick<ChangeRow, "id" | "name" | "country" | "flagCode" | "teamName" | "hasPhoto">) {
  return (
    <div className="flex min-w-0 items-center gap-3">
      {hasPhoto ? (
        <PlayerPhoto id={id} name={name} className="size-10 shrink-0 rounded-md bg-raised" />
      ) : (
        <span aria-hidden className="size-10 shrink-0 rounded-md bg-raised" />
      )}
      <div className="min-w-0">
        <Link href={`/players/${id}`} className="block truncate font-semibold hover:text-accent">
          {name}
        </Link>
        <p className="flex items-center gap-1.5 truncate text-sm text-ink-3">
          <Flag code={flagCode} country={country} />
          <span className="truncate">{teamName ?? country ?? "Free agent"}</span>
        </p>
      </div>
    </div>
  );
}

function ChangeSection({
  id,
  title,
  intro,
  rows,
  total,
  emptyText,
}: {
  id: string;
  title: string;
  intro: string;
  rows: ChangeRow[];
  total: number;
  emptyText: string;
}) {
  return (
    <section aria-labelledby={id} className="space-y-3">
      <div>
        <h2 id={id} className="font-display text-2xl font-bold uppercase tracking-wide">
          {title}
        </h2>
        <p className="mt-1 text-ink-2">{intro}</p>
      </div>
      {rows.length === 0 ? (
        <p className="rounded-xl border border-dashed border-line-strong bg-panel px-6 py-10 text-center text-ink-2">{emptyText}</p>
      ) : (
        <ScrollTable label={`${title} table`} className="rounded-xl border border-line bg-panel">
          <table className="w-full min-w-[480px] border-collapse text-left">
            <thead className="text-sm text-ink-3">
              <tr className="border-b border-line">
                <th scope="col" className="px-4 py-3 font-medium">Player</th>
                <th scope="col" className="px-3 py-3 font-medium">Pos</th>
                <th scope="col" className="px-3 py-3 text-right font-medium">OVR change</th>
                <th scope="col" className="px-4 py-3 text-right font-medium">Stat change</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.id} className="border-b border-line last:border-0 hover:bg-hover">
                  <td className="px-4 py-2.5">
                    <PlayerCell id={r.id} name={r.name} country={r.country} flagCode={r.flagCode} teamName={r.teamName} hasPhoto={r.hasPhoto} />
                  </td>
                  <td className="px-3 py-2.5">
                    <PositionBadge pos={r.pos} />
                  </td>
                  <td className={cn("px-3 py-2.5 text-right font-display text-xl font-bold tabular", deltaTone(r.ovrDelta))}>
                    {signed(r.ovrDelta)}
                  </td>
                  <td className={cn("px-4 py-2.5 text-right tabular", deltaTone(r.statDelta))}>
                    {r.statDelta == null ? "–" : signed(r.statDelta)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </ScrollTable>
      )}
      {rows.length > 0 && total > rows.length ? (
        <p className="text-sm text-ink-3">Showing the top {rows.length} of {nf.format(total)}.</p>
      ) : null}
    </section>
  );
}

function NewCardsSection({ rows, total, versionKey }: { rows: NewCardRow[]; total: number; versionKey: string }) {
  return (
    <section aria-labelledby="new-cards" className="space-y-3">
      <div>
        <h2 id="new-cards" className="font-display text-2xl font-bold uppercase tracking-wide">
          New cards
        </h2>
        <p className="mt-1 text-ink-2">Cards that first appear in this version, highest overall first.</p>
      </div>
      {rows.length === 0 ? (
        <p className="rounded-xl border border-dashed border-line-strong bg-panel px-6 py-10 text-center text-ink-2">
          No new cards are recorded for this version.
        </p>
      ) : (
        <ScrollTable label="New cards table" className="rounded-xl border border-line bg-panel">
          <table className="w-full min-w-[520px] border-collapse text-left text-[15px]">
            <thead className="text-sm text-ink-3">
              <tr className="border-b border-line">
                <th scope="col" className="px-4 py-2.5 font-medium">Player</th>
                <th scope="col" className="px-3 py-2.5 font-medium">Pos</th>
                <th scope="col" className="px-3 py-2.5 font-medium">Card</th>
                <th scope="col" className="px-3 py-2.5 text-right font-medium">OVR</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.id} className="border-b border-line last:border-0 hover:bg-hover">
                  <td className="px-4 py-2">
                    <div className="flex min-w-0 items-center gap-2">
                      <Flag code={r.flagCode} country={r.country} />
                      <Link href={`/players/${r.id}`} className="truncate font-medium hover:text-accent">
                        {r.name}
                      </Link>
                      {r.teamName ? <span className="hidden truncate text-ink-3 sm:inline">{r.teamName}</span> : null}
                    </div>
                  </td>
                  <td className="px-3 py-2">
                    <PositionBadge pos={r.pos} />
                  </td>
                  <td className="px-3 py-2 text-ink-2">{cardTypeLabel(r.cardType)}</td>
                  <td className="px-3 py-2 text-right">
                    <Rating value={r.finalOvr} size="sm" className="ml-auto" />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </ScrollTable>
      )}
      {rows.length > 0 && total > rows.length ? (
        <p className="text-sm text-ink-3">
          Showing the top {nf.format(rows.length)} of {nf.format(total)}
          {total > NEW_CARD_LIMIT ? " by overall" : ""}.{" "}
          <Link href={`/players?newIn=${versionKey}`} className="text-ink-2 underline decoration-line-strong underline-offset-4 pointer-coarse:inline-flex pointer-coarse:min-h-11 pointer-coarse:items-center hover:text-accent">Browse and filter them all</Link>
        </p>
      ) : null}
    </section>
  );
}

export default async function VersionPage({ params }: Props) {
  const { key } = await params;
  const data = await getVersionDetail(key);
  if (!data) notFound();
  const { version: v, totals } = data;

  return (
    <div className="mx-auto max-w-[1100px] px-4 py-6 lg:px-6">
      <nav aria-label="Breadcrumb" className="mb-4 text-sm">
        <Link href="/versions" className="text-ink-3 hover:text-ink">
          ← All versions
        </Link>
      </nav>

      <header className="mb-10 max-w-[68ch]">
        <h1 className="font-display text-4xl font-bold uppercase tracking-wide">{v.label}</h1>
        <p className="mt-1 text-sm text-ink-3">
          {gameName(v.game)}
          {v.gameBuild ? ` · build ${v.gameBuild}` : ""}
          {v.capturedAt ? ` · captured ${dateFmt.format(new Date(v.capturedAt))}` : " · capture date not recorded"}
        </p>
        {v.note ? <p className="mt-4 leading-relaxed text-ink-2">{v.note}</p> : null}
        <dl className="mt-5 grid grid-cols-2 gap-x-6 gap-y-3 sm:grid-cols-4">
          <div>
            <dt className="text-sm text-ink-3">Players</dt>
            <dd className="font-display text-2xl font-bold tabular">{nf.format(totals.players)}</dd>
          </div>
          <div>
            <dt className="text-sm text-ink-3">New cards</dt>
            <dd className="font-display text-2xl font-bold tabular">{nf.format(totals.newCards)}</dd>
          </div>
          <div>
            <dt className="text-sm text-ink-3">Upgrades</dt>
            <dd className="font-display text-2xl font-bold tabular text-great">{nf.format(totals.upgrades)}</dd>
          </div>
          <div>
            <dt className="text-sm text-ink-3">Downgrades</dt>
            <dd className="font-display text-2xl font-bold tabular text-low">{nf.format(totals.downgrades)}</dd>
          </div>
        </dl>
      </header>

      <div className="space-y-12">
        <ChangeSection
          id="biggest-upgrades"
          title="Biggest upgrades"
          intro="Cards whose overall rating rose the most in this version."
          rows={data.upgrades}
          total={totals.upgrades}
          emptyText="No overall upgrades are recorded for this version."
        />
        <ChangeSection
          id="biggest-downgrades"
          title="Biggest downgrades"
          intro="Cards whose overall rating fell the most in this version."
          rows={data.downgrades}
          total={totals.downgrades}
          emptyText="No overall downgrades are recorded for this version."
        />
        <NewCardsSection rows={data.newCards} total={totals.newCards} versionKey={data.version.key} />
      </div>
      <p className="mt-10 max-w-[68ch] text-sm text-ink-3">
        Stat change is the value recorded for each card between versions, as stored. Removed cards are not counted.
      </p>
    </div>
  );
}
