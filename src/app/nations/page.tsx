import type { Metadata } from "next";
import Link from "next/link";
import { getNations } from "@/lib/server/teams";
import { ratingBand } from "@/lib/dls/stats";
import { cn, slugify } from "@/lib/utils";
import { Flag } from "@/components/ui/badges";
import { Rating } from "@/components/ui/rating";
import { ScrollTable } from "@/components/ui/scroll-table";

/** Card data changes weekly. The page is served from the edge and rebuilt in the background at most once an hour. */
export const revalidate = 3600;

export const metadata: Metadata = {
  alternates: { canonical: "/nations" },
  title: "Nations",
  description: "Every nation in the Dream League Soccer database, ranked by the average overall of its best 11 players.",
};

function Score({ value }: { value: number | null }) {
  if (value == null) return <span className="text-ink-3">–</span>;
  return <span className={cn("font-display text-[17px] font-semibold tabular", `band-${ratingBand(value)}`)}>{value.toFixed(1)}</span>;
}

export default async function NationsPage() {
  const nations = (await getNations()).slice().sort((a, b) => (b.top11 ?? -1) - (a.top11 ?? -1) || a.country.localeCompare(b.country));

  return (
    <div className="mx-auto max-w-[1440px] space-y-6 px-4 py-6 lg:px-6">
      <header>
        <h1 className="font-display text-4xl font-bold uppercase tracking-wide">Nations</h1>
        <p className="mt-1 text-ink-2">
          Nations ranked by the average overall of their best 11 players. Select a nation to see its full player list by position.
        </p>
      </header>

      {nations.length === 0 ? (
        <div className="rounded-xl border border-dashed border-line-strong bg-panel px-6 py-16 text-center">
          <p className="font-display text-2xl font-bold uppercase">No nations yet</p>
          <p className="mt-2 text-ink-2">No players with a listed nationality are in the database yet.</p>
        </div>
      ) : (
        <ScrollTable label="Nations" className="rounded-xl border border-line bg-panel">
          <table className="w-full min-w-[520px] border-collapse text-sm">
            <caption className="sr-only">Nations ranked by average overall of the best 11 players</caption>
            <thead className="text-[12px] uppercase tracking-wider text-ink-3">
              <tr className="border-b border-line">
                <th scope="col" className="w-12 py-2 pl-3 pr-2 text-right font-semibold">
                  #
                </th>
                <th scope="col" className="py-2 pl-3 pr-2 text-left font-semibold">
                  Nation
                </th>
                <th scope="col" className="px-2 py-2 text-right font-semibold" title="Visible players in the database">
                  Players
                </th>
                <th scope="col" className="px-2 py-2 text-center font-semibold" title="Highest overall in the nation">
                  Best OVR
                </th>
                <th scope="col" className="px-2 pr-3 py-2 text-center font-semibold" title="Average overall of the best 11 players">
                  Top 11 avg
                </th>
              </tr>
            </thead>
            <tbody>
              {nations.map((n, i) => (
                <tr key={n.country} className="border-b border-line last:border-b-0 hover:bg-hover">
                  <td className="py-2 pl-3 pr-2 text-right tabular text-ink-3">{i + 1}</td>
                  <td className="py-2 pl-3 pr-2">
                    <Link href={`/nations/${slugify(n.country)}`} className="flex items-center gap-3 hover:text-accent pointer-coarse:min-h-11">
                      <Flag code={n.flag_code} country={n.country} decorative />
                      <span className="font-semibold">{n.country}</span>
                    </Link>
                  </td>
                  <td className="px-2 py-2 text-right tabular text-ink-2">{n.players}</td>
                  <td className="px-2 py-2 text-center">{n.best == null ? <span className="text-ink-3">–</span> : <Rating value={n.best} size="sm" />}</td>
                  <td className="px-2 pr-3 py-2 text-center">
                    <Score value={n.top11} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </ScrollTable>
      )}
    </div>
  );
}
