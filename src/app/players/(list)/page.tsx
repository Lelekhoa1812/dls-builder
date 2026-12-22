import type { Metadata } from "next";
import { Suspense } from "react";
import { parseFilters } from "@/lib/dls/filters";
import { getFacets, searchPlayers } from "@/lib/server/players";
import { FilterPanel } from "@/components/players/filter-panel";
import { ResultsToolbar } from "@/components/players/results-toolbar";
import { PlayersTable } from "@/components/players/players-table";
import { PlayerCard } from "@/components/players/player-card";
import { PlayersList } from "@/components/players/players-list";
import { Pagination } from "@/components/players/pagination";
import { PersistPlayerFilters } from "@/components/players/persist-filters";

export const metadata: Metadata = {
  alternates: { canonical: "/players" },
  title: "Player database",
  description: "Every Dream League Soccer card with filters for position, overall, card type, club, nation, height, foot and individual stats.",
};

export default async function PlayersPage({ searchParams }: PageProps<"/players">) {
  const sp = await searchParams;
  const view = sp.view === "grid" ? "grid" : "table";
  const filters = parseFilters({ ...sp, limit: view === "grid" ? "48" : "50" });
  const [data, facets] = await Promise.all([searchPlayers(filters), getFacets()]);
  const pages = Math.max(1, Math.ceil(data.total / data.limit));
  const sort = filters.sort ?? "ovr";
  const dir = filters.dir ?? (sort === "name" || sort === "age" ? "asc" : "desc");

  const withParams = (patch: Record<string, string | null>) => {
    const u = new URLSearchParams();
    for (const [k, v] of Object.entries(sp)) if (typeof v === "string") u.set(k, v);
    for (const [k, v] of Object.entries(patch)) {
      if (v == null) u.delete(k);
      else u.set(k, v);
    }
    const qs = u.toString();
    return qs ? `/players?${qs}` : "/players";
  };

  return (
    <div className="mx-auto max-w-[1440px] px-4 py-6 lg:px-6">
      <Suspense>
        <PersistPlayerFilters />
      </Suspense>
      <header className="mb-5 flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="font-display text-4xl font-bold uppercase tracking-wide">Player database</h1>
          <p className="mt-1 text-ink-2">Every card in the game, rated to one decimal. Filters live in the URL, so any search can be shared.</p>
        </div>
      </header>
      <div className="flex items-start gap-5">
        <Suspense>
          <div className="hidden lg:block">
            <FilterPanel facets={facets} />
          </div>
        </Suspense>
        <div className="min-w-0 flex-1 space-y-4">
          <Suspense>
            <ResultsToolbar total={data.total} filters={<div className="lg:hidden"><FilterPanel facets={facets} /></div>} />
          </Suspense>
          {data.items.length === 0 ? (
            <div className="rounded-xl border border-dashed border-line-strong bg-panel px-6 py-16 text-center">
              <p className="font-display text-2xl font-bold uppercase">No players match these filters</p>
              <p className="mt-2 text-ink-2">Loosen a stat minimum or widen the overall range. Removed cards are hidden unless you include them.</p>
            </div>
          ) : view === "grid" ? (
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-4 2xl:grid-cols-6">
              {data.items.map((p) => (
                <PlayerCard key={p.id} p={p} />
              ))}
            </div>
          ) : (
            <>
              <div className="md:hidden">
                <PlayersList items={data.items} />
              </div>
              <div className="hidden md:block">
                <PlayersTable items={data.items} sort={sort} dir={dir} sortHref={(k, d) => withParams({ sort: k === "ovr" ? null : k, dir: d, page: null })} />
              </div>
            </>
          )}
          <Pagination page={data.page} pages={pages} href={(n) => withParams({ page: n === 1 ? null : String(n) })} />
        </div>
      </div>
    </div>
  );
}
