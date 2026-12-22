import type { Metadata } from "next";
import type { ReactNode } from "react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { getNations, getNationRoster, POSITION_GROUPS, positionGroup, type PositionGroup } from "@/lib/server/teams";
import type { PlayerRow } from "@/lib/dls/types";
import { cn, slugify } from "@/lib/utils";
import { Flag } from "@/components/ui/badges";
import { Rating } from "@/components/ui/rating";
import { ResponsivePlayers } from "@/components/players/players-list";
import { ratingBand } from "@/lib/dls/stats";

/** Card data changes weekly. The page is served from the edge and rebuilt in the background at most once an hour. */
export const revalidate = 3600;
/** Nothing is built up front: each page is made on its first visit, then cached. */
export const generateStaticParams = () => [];

async function findNation(slug: string) {
  return (await getNations()).find((n) => slugify(n.country) === slug) ?? null;
}

export async function generateMetadata({ params }: PageProps<"/nations/[country]">): Promise<Metadata> {
  const { country } = await params;
  const nation = await findNation(country);
  if (!nation) return { title: "Nation not found" };
  return {
    title: nation.country,
    alternates: { canonical: `/nations/${country}` },
    description: `${nation.country} players in Dream League Soccer: every current card by position, with overall ratings.`,
  };
}

function Stat({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex flex-col items-start gap-1">
      <dt className="text-[11px] font-semibold uppercase tracking-wider text-ink-3">{label}</dt>
      <dd>{children}</dd>
    </div>
  );
}

/** Cards shown per position group. Bigger nations have 900+ cards; the rest live in the player database. */
const GROUP_LIMIT = 20;

function RosterGroup({ id, title, players, country }: { id: string; title: string; players: PlayerRow[]; country: string }) {
  return (
    <section aria-labelledby={id} className="space-y-2">
      <h2 id={id} className="flex items-baseline gap-2 font-display text-2xl font-bold uppercase tracking-wide">
        {title}
        <span className="font-sans text-sm font-normal normal-case tracking-normal text-ink-3">{players.length}</span>
      </h2>
      {players.length === 0 ? (
        <div className="rounded-xl border border-dashed border-line-strong bg-panel px-6 py-8 text-center text-ink-2">No {title.toLowerCase()} for {country}.</div>
      ) : (
        <>
          <ResponsivePlayers label={`${title} table`}
            items={players.slice(0, GROUP_LIMIT)}
            sort="ovr"
            dir="desc"
            sortHref={(k, d) => `/players?country=${encodeURIComponent(country)}&sort=${encodeURIComponent(k)}&dir=${d}`}
          />
          {players.length > GROUP_LIMIT && (
            <p className="text-sm text-ink-2">
              Top {GROUP_LIMIT} of {players.length} by overall.{" "}
              <Link href={`/players?country=${encodeURIComponent(country)}`} className="font-semibold text-ink underline underline-offset-2 hover:text-accent">
                See every {country} card
              </Link>
            </p>
          )}
        </>
      )}
    </section>
  );
}

export default async function NationPage({ params }: PageProps<"/nations/[country]">) {
  const { country: slug } = await params;
  const nation = await findNation(slug);
  if (!nation) notFound();
  const roster = await getNationRoster(nation.country);
  const byGroup = new Map<PositionGroup, PlayerRow[]>(POSITION_GROUPS.map((g) => [g.key, []]));
  for (const p of roster) byGroup.get(positionGroup(p.pos))?.push(p);
  const countryHref = encodeURIComponent(nation.country);

  return (
    <div className="mx-auto max-w-[1440px] space-y-8 px-4 py-6 lg:px-6">
      <header className="flex flex-wrap items-start gap-6 rounded-xl border border-line bg-panel p-5">
        <div className="flex min-w-0 flex-1 flex-wrap items-center gap-4">
          <Flag code={nation.flag_code} country={nation.country} className="!h-8 !w-12 rounded-sm" decorative />
          <div className="min-w-0">
            <h1 className="font-display text-4xl font-bold uppercase tracking-wide">{nation.country}</h1>
            <p className="mt-1 text-ink-2">
              {nation.players} {nation.players === 1 ? "player" : "players"} in the database
            </p>
          </div>
        </div>
        <dl className="flex flex-wrap items-start gap-6">
          <Stat label="Best OVR">{nation.best == null ? <span className="text-ink-3">–</span> : <Rating value={nation.best} size="lg" />}</Stat>
          <Stat label="Top 11 avg">
            {nation.top11 == null ? (
              <span className="font-display text-2xl font-bold text-ink-3">–</span>
            ) : (
              <span className={cn("font-display text-3xl font-bold leading-none tabular", `band-${ratingBand(nation.top11)}`)}>{nation.top11.toFixed(1)}</span>
            )}
          </Stat>
        </dl>
        <div className="flex w-full flex-wrap gap-2 border-t border-line pt-4">
          <Link href={`/players?country=${countryHref}`} className="rounded-lg border border-line-strong px-4 py-2 text-sm font-semibold hover:bg-hover">
            Open in player database
          </Link>
          <Link href="/nations" className="rounded-lg px-4 py-2 text-sm font-semibold text-ink-2 hover:text-ink">
            All nations
          </Link>
        </div>
      </header>

      {roster.length === 0 ? (
        <div className="rounded-xl border border-dashed border-line-strong bg-panel px-6 py-16 text-center">
          <p className="font-display text-2xl font-bold uppercase">No players for {nation.country}</p>
          <p className="mt-2 text-ink-2">No visible cards list this nationality. Removed cards are hidden from this page.</p>
        </div>
      ) : (
        <div className="space-y-10">
          {POSITION_GROUPS.map((g) => (
            <RosterGroup key={g.key} id={`group-${g.key}`} title={g.label} players={byGroup.get(g.key) ?? []} country={nation.country} />
          ))}
        </div>
      )}
    </div>
  );
}
