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
import { StatShifts, shiftTone } from "@/components/versions/stat-shifts";
import { noBaselineReason, signedShift } from "@/lib/dls/version-diff";
import { cn, nf } from "@/lib/utils";
import { ScrollTable } from "@/components/ui/scroll-table";

/** Card data changes weekly. The page is served from the edge and rebuilt in the background at most once an hour. */
export const revalidate = 3600;
/** Nothing is built up front: each page is made on its first visit, then cached. */
export const generateStaticParams = () => [];

type Props = PageProps<"/versions/[key]">;

const dateFmt = new Intl.DateTimeFormat("en-AU", { day: "numeric", month: "long", year: "numeric", timeZone: "Australia/Sydney" });
const gameName = (g: string) => g.replace(/^dls(\d+)$/i, "DLS $1");

/** A dash where nothing was measured, so a missing comparison never reads as zero changes. */
const count = (n: number, known: boolean) => (known ? nf.format(n) : "–");

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { key } = await params;
  const v = await getVersion(key);
  if (!v) return { title: "Version not found" };
  return {
    title: `${v.label} changes`,
    alternates: { canonical: `/versions/${key}` },
    description: `Biggest upgrades and downgrades with the exact stats that changed, and new cards, for ${gameName(v.game)} roster version ${v.label}.`,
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
        <ul className="divide-y divide-line rounded-xl border border-line bg-panel">
          {rows.map((r) => (
            <li key={r.id} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4 gap-y-2 px-4 py-3 lg:grid-cols-[minmax(0,17rem)_9.5rem_minmax(0,1fr)]">
              <PlayerCell id={r.id} name={r.name} country={r.country} flagCode={r.flagCode} teamName={r.teamName} hasPhoto={r.hasPhoto} />
              <div className="flex items-center justify-end gap-3 lg:justify-start">
                <PositionBadge pos={r.pos} />
                <p className="flex items-baseline gap-1.5 whitespace-nowrap font-display text-xl font-bold tabular">
                  <span className="sr-only">Overall </span>
                  {r.ovrTo}
                  {r.ovrDelta !== 0 && <span className={cn("text-base", shiftTone(r.ovrDelta))}>{signedShift(r.ovrDelta * 10)}</span>}
                </p>
              </div>
              <div className="col-span-2 lg:col-span-1">
                <StatShifts shifts={r.shifts} />
                {r.oldPos ? <p className="mt-1 text-sm text-ink-3">Position changed from {r.oldPos} to {r.pos}</p> : null}
              </div>
            </li>
          ))}
        </ul>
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
  const { version: v, totals, comparedWith } = data;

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
            <dd className="font-display text-2xl font-bold tabular">{count(totals.newCards, totals.newCards > 0)}</dd>
          </div>
          <div>
            <dt className="text-sm text-ink-3">Upgrades</dt>
            <dd className={cn("font-display text-2xl font-bold tabular", comparedWith && "text-great")}>{count(totals.upgrades, !!comparedWith)}</dd>
          </div>
          <div>
            <dt className="text-sm text-ink-3">Downgrades</dt>
            <dd className={cn("font-display text-2xl font-bold tabular", comparedWith && "text-low")}>{count(totals.downgrades, !!comparedWith)}</dd>
          </div>
        </dl>
        <p className="mt-5 leading-relaxed text-ink-2">
          {comparedWith ? (
            <>
              Changes are measured against{" "}
              <Link href={`/versions/${comparedWith.key}`} className="font-medium text-ink underline decoration-line-strong underline-offset-4 hover:text-accent">{comparedWith.label}</Link>
              , the last complete snapshot before this one. Stat moves under 0.5 are left out.
            </>
          ) : (
            noBaselineReason(v.key)
          )}
        </p>
      </header>

      <div className="space-y-12">
        {comparedWith && (
          <>
            <ChangeSection
              id="biggest-upgrades"
              title="Biggest upgrades"
              intro="Cards whose overall rose the most, with the stats that moved."
              rows={data.upgrades}
              total={totals.upgrades}
              emptyText="No card's overall rose in this version."
            />
            <ChangeSection
              id="biggest-downgrades"
              title="Biggest downgrades"
              intro="Cards whose overall fell the most, with the stats that moved."
              rows={data.downgrades}
              total={totals.downgrades}
              emptyText="No card's overall fell in this version."
            />
            <ChangeSection
              id="same-overall"
              title="Same overall, new stats"
              intro="Cards that play differently although the overall didn't move, biggest total change first."
              rows={data.reshaped}
              total={totals.reshaped}
              emptyText="No card changed its stats without changing its overall."
            />
          </>
        )}
        <NewCardsSection rows={data.newCards} total={totals.newCards} versionKey={data.version.key} />
      </div>
      <p className="mt-10 max-w-[68ch] text-sm text-ink-3">Clubs shown are current. Removed cards are not counted.</p>
    </div>
  );
}
