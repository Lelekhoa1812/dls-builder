import type { Metadata } from "next";
import type { ReactNode } from "react";
import Image from "next/image";
import Link from "next/link";
import { getTeams } from "@/lib/server/players";
import { ratingBand } from "@/lib/dls/stats";
import { crestUrl, cn } from "@/lib/utils";
import { Rating } from "@/components/ui/rating";
import { ScrollTable } from "@/components/ui/scroll-table";

/** Card data changes weekly. The page is served from the edge and rebuilt in the background at most once an hour. */
export const revalidate = 3600;

export const metadata: Metadata = {
  alternates: { canonical: "/clubs" },
  title: "Clubs",
  description: "Every club, national side and all-star team in the Dream League Soccer database, with formation, team ratings and squad size.",
};

type TeamRow = Awaited<ReturnType<typeof getTeams>>[number];
const OTHER = "Other clubs";
const kindOf = (t: TeamRow) => t.kind as string;

function groupByLeague(teams: TeamRow[]): [string, TeamRow[]][] {
  const groups = new Map<string, TeamRow[]>();
  for (const t of teams) {
    const key = t.league ?? OTHER;
    groups.set(key, [...(groups.get(key) ?? []), t]);
  }
  return [...groups.entries()].sort(([a], [b]) => (a === OTHER ? 1 : b === OTHER ? -1 : a.localeCompare(b)));
}

function StatCell({ value }: { value: number | null }) {
  if (value == null) return <span className="text-ink-3">–</span>;
  return <span className={cn("font-display text-[17px] font-semibold tabular", `band-${ratingBand(value)}`)}>{value}</span>;
}

function TeamTable({ teams, caption }: { teams: TeamRow[]; caption: string }) {
  return (
    <ScrollTable label={`${caption} table`} className="rounded-xl border border-line bg-panel">
      <table className="w-full min-w-[640px] border-collapse text-sm">
        <caption className="sr-only">{caption}</caption>
        <thead className="text-[12px] uppercase tracking-wider text-ink-3">
          <tr className="border-b border-line">
            <th scope="col" className="w-12 py-2 pl-3 pr-2 text-right font-semibold">
              #
            </th>
            <th scope="col" className="py-2 pl-3 pr-2 text-left font-semibold">
              Club
            </th>
            <th scope="col" className="px-2 py-2 text-left font-semibold">
              Formation
            </th>
            <th scope="col" className="px-2 py-2 text-center font-semibold" title="Team rating">
              Rating
            </th>
            <th scope="col" className="px-2 py-2 text-center font-semibold" title="Attack">
              ATT
            </th>
            <th scope="col" className="px-2 py-2 text-center font-semibold" title="Midfield">
              MID
            </th>
            <th scope="col" className="px-2 py-2 text-center font-semibold" title="Defence">
              DEF
            </th>
            <th scope="col" className="px-2 pr-3 py-2 text-right font-semibold">
              Players
            </th>
          </tr>
        </thead>
        <tbody>
          {teams.map((t, i) => {
            const crest = crestUrl(t.id);
            return (
              <tr key={t.id} className="border-b border-line last:border-b-0 hover:bg-hover">
                <td className="py-2 pl-3 pr-2 text-right tabular text-ink-3">{i + 1}</td>
                <td className="py-2 pl-3 pr-2">
                  <Link href={`/clubs/${t.slug}`} className="flex items-center gap-3 hover:text-accent pointer-coarse:min-h-11">
                    {crest && (
                      <Image src={crest} alt="" width={28} height={28} loading="lazy" className="size-7 shrink-0 object-contain" />
                    )}
                    <span className="truncate font-semibold">{t.full_name}</span>
                  </Link>
                </td>
                <td className="px-2 py-2 text-ink-2">{t.formation ?? "–"}</td>
                <td className="px-2 py-2 text-center">{t.rating == null ? <span className="text-ink-3">–</span> : <Rating value={t.rating} size="sm" />}</td>
                <td className="px-2 py-2 text-center">
                  <StatCell value={t.attack} />
                </td>
                <td className="px-2 py-2 text-center">
                  <StatCell value={t.midfield} />
                </td>
                <td className="px-2 py-2 text-center">
                  <StatCell value={t.defence} />
                </td>
                <td className="px-2 pr-3 py-2 text-right tabular text-ink-2">{t.players}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </ScrollTable>
  );
}

function Section({ id, title, count, children }: { id: string; title: string; count: number; children: ReactNode }) {
  return (
    <section aria-labelledby={id} className="space-y-2">
      <h2 id={id} className="flex items-baseline gap-2 font-display text-2xl font-bold uppercase tracking-wide">
        {title}
        <span className="font-sans text-sm font-normal normal-case tracking-normal text-ink-3">
          {count} {count === 1 ? "team" : "teams"}
        </span>
      </h2>
      {children}
    </section>
  );
}

export default async function ClubsPage() {
  const teams = await getTeams();
  const clubs = teams.filter((t) => kindOf(t) === "club");
  const nationals = teams.filter((t) => kindOf(t) === "national");
  const allstars = teams.filter((t) => kindOf(t) === "allstar");
  const clubGroups = groupByLeague(clubs);
  const nationalGroups = groupByLeague(nationals);

  return (
    <div className="mx-auto max-w-[1440px] space-y-10 px-4 py-6 lg:px-6">
      <header>
        <h1 className="font-display text-4xl font-bold uppercase tracking-wide">Clubs</h1>
        <p className="mt-1 text-ink-2">Clubs grouped by league, ranked by team rating. Each team rating is out of 100 and split into attack, midfield and defence.</p>
      </header>

      {clubs.length === 0 ? (
        <div className="rounded-xl border border-dashed border-line-strong bg-panel px-6 py-16 text-center">
          <p className="font-display text-2xl font-bold uppercase">No clubs yet</p>
          <p className="mt-2 text-ink-2">The club list is empty. Check back after the next data sync.</p>
        </div>
      ) : (
        clubGroups.map(([league, list]) => (
          <Section key={league} id={`league-${league}`} title={league} count={list.length}>
            <TeamTable teams={list} caption={`${league} clubs`} />
          </Section>
        ))
      )}

      {allstars.length > 0 && (
        <Section id="all-stars" title="All-star teams" count={allstars.length}>
          <TeamTable teams={allstars} caption="All-star teams" />
        </Section>
      )}

      <Section id="national-teams" title="National teams" count={nationals.length}>
        {nationals.length === 0 ? (
          <div className="rounded-xl border border-dashed border-line-strong bg-panel px-6 py-12 text-center">
            <p className="font-display text-xl font-bold uppercase">No national teams yet</p>
            <p className="mt-2 text-ink-2">National sides will appear here once they are in the database.</p>
          </div>
        ) : (
          <div className="space-y-8">
            {nationalGroups.map(([group, list]) => (
              <div key={group} className="space-y-2">
                <h3 className="font-display text-lg font-semibold uppercase tracking-wide text-ink-2">{group}</h3>
                <TeamTable teams={list} caption={`${group} national teams`} />
              </div>
            ))}
          </div>
        )}
      </Section>
    </div>
  );
}
