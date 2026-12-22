import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import { notFound } from "next/navigation";
import { getTeamBySlug } from "@/lib/server/players";
import { getTeamRoster, POSITION_GROUPS, positionGroup, type PositionGroup } from "@/lib/server/teams";
import { ratingBand } from "@/lib/dls/stats";
import type { PlayerRow } from "@/lib/dls/types";
import { crestUrl, cn } from "@/lib/utils";
import { Rating } from "@/components/ui/rating";
import { ResponsivePlayers } from "@/components/players/players-list";

/** Card data changes weekly. The page is served from the edge and rebuilt in the background at most once an hour. */
export const revalidate = 3600;
/** Nothing is built up front: each page is made on its first visit, then cached. */
export const generateStaticParams = () => [];

export async function generateMetadata({ params }: PageProps<"/clubs/[slug]">): Promise<Metadata> {
  const { slug } = await params;
  const team = await getTeamBySlug(slug);
  if (!team) return { title: "Club not found" };
  return {
    title: team.full_name,
    alternates: { canonical: `/clubs/${slug}` },
    description: `${team.full_name} squad in Dream League Soccer: formation, team rating and every current player card.`,
  };
}

function RatingStat({ label, value }: { label: string; value: number | null }) {
  return (
    <div className="flex flex-col items-start gap-1">
      <dt className="text-[11px] font-semibold uppercase tracking-wider text-ink-3">{label}</dt>
      <dd className={cn("font-display text-2xl font-bold leading-none tabular", value != null && `band-${ratingBand(value)}`, value == null && "text-ink-3")}>
        {value ?? "–"}
      </dd>
    </div>
  );
}

function RosterGroup({ id, title, players, team }: { id: string; title: string; players: PlayerRow[]; team: string }) {
  return (
    <section aria-labelledby={id} className="space-y-2">
      <h2 id={id} className="flex items-baseline gap-2 font-display text-2xl font-bold uppercase tracking-wide">
        {title}
        <span className="font-sans text-sm font-normal normal-case tracking-normal text-ink-3">{players.length}</span>
      </h2>
      {players.length === 0 ? (
        <div className="rounded-xl border border-dashed border-line-strong bg-panel px-6 py-8 text-center text-ink-2">No {title.toLowerCase()} in this squad.</div>
      ) : (
        <ResponsivePlayers
          items={players}
          label={`${title} table`}
          sort="ovr"
          dir="desc"
          sortHref={(k, d) => `/players?team=${encodeURIComponent(team)}&sort=${encodeURIComponent(k)}&dir=${d}`}
        />
      )}
    </section>
  );
}

export default async function ClubPage({ params }: PageProps<"/clubs/[slug]">) {
  const { slug } = await params;
  const team = await getTeamBySlug(slug);
  if (!team) notFound();
  const roster = await getTeamRoster(team.name);
  const byGroup = new Map<PositionGroup, PlayerRow[]>(POSITION_GROUPS.map((g) => [g.key, []]));
  for (const p of roster) byGroup.get(positionGroup(p.pos))?.push(p);
  const crest = crestUrl(team.id);
  const teamHref = encodeURIComponent(team.name);

  return (
    <div className="mx-auto max-w-[1440px] space-y-8 px-4 py-6 lg:px-6">
      <header className="flex flex-wrap items-start gap-6 rounded-xl border border-line bg-panel p-5">
        <div className="flex min-w-0 flex-1 flex-wrap items-center gap-5">
          {crest && (
            <Image src={crest} alt={`${team.full_name} crest`} width={72} height={72} className="size-18 shrink-0 object-contain" />
          )}
          <div className="min-w-0">
            <h1 className="font-display text-4xl font-bold uppercase tracking-wide">{team.full_name}</h1>
            <p className="mt-1 text-ink-2">
              {team.league ?? "No league listed"}
              {team.formation ? ` · Formation ${team.formation}` : ""}
            </p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-6">
          <div className="flex flex-col items-start gap-1">
            <span className="text-[11px] font-semibold uppercase tracking-wider text-ink-3">Rating</span>
            {team.rating == null ? <span className="font-display text-2xl font-bold text-ink-3">–</span> : <Rating value={team.rating} size="lg" />}
          </div>
          <dl className="flex gap-5">
            <RatingStat label="ATT" value={team.attack} />
            <RatingStat label="MID" value={team.midfield} />
            <RatingStat label="DEF" value={team.defence} />
          </dl>
        </div>
        <div className="flex w-full flex-wrap gap-2 border-t border-line pt-4">
          {roster.length > 0 && (
            <>
              <Link href={`/squad-builder?club=${encodeURIComponent(team.slug)}`} className="rounded-lg bg-accent px-4 py-2 text-sm font-semibold text-accent-ink hover:opacity-90">
                Build this squad
              </Link>
              <Link href={`/players?team=${teamHref}`} className="rounded-lg border border-line-strong px-4 py-2 text-sm font-semibold hover:bg-hover">
                Open in player database
              </Link>
            </>
          )}
          <Link href="/clubs" className="rounded-lg px-4 py-2 text-sm font-semibold text-ink-2 hover:text-ink">
            All clubs
          </Link>
        </div>
      </header>

      {roster.length === 0 ? (
        <div className="rounded-xl border border-dashed border-line-strong bg-panel px-6 py-16 text-center">
          <p className="font-display text-2xl font-bold uppercase">No players in this squad</p>
          <p className="mt-2 text-ink-2">No visible cards are listed for {team.full_name}. Removed cards are hidden from squads.</p>
        </div>
      ) : (
        <div className="space-y-10">
          {POSITION_GROUPS.map((g) => (
            <RosterGroup
              key={g.key}
              id={`group-${g.key}`}
              title={g.label}
              players={byGroup.get(g.key) ?? []}
              team={team.name}
            />
          ))}
        </div>
      )}
    </div>
  );
}
