import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { getFacets, getTopByGroup } from "@/lib/server/players";
import { getVersionDetail, listVersions } from "@/lib/server/versions";
import { cn, nf, fmtOvr } from "@/lib/utils";
import { Rating } from "@/components/ui/rating";
import { Flag, PositionBadge } from "@/components/ui/badges";
import { PlayerPhoto } from "@/components/ui/player-photo";
import { JsonLd } from "@/components/shell/json-ld";
import { SITE_NAME, SITE_URL } from "@/lib/site";
import { HomeSearch } from "./home-search";
import { FORMATION_NAMES } from "@/lib/dls/formations";

/** Card data changes weekly. The page is served from the edge and rebuilt in the background at most once an hour. */
export const revalidate = 3600;

const dateFmt = new Intl.DateTimeFormat("en-AU", { day: "numeric", month: "long", year: "numeric", timeZone: "Australia/Sydney" });

export const metadata = { alternates: { canonical: "/" } };

export default async function Home() {
  const [facets, top, versions] = await Promise.all([getFacets(), getTopByGroup(5), listVersions()]);
  const latest = versions.find((v) => v.upgrades + v.downgrades > 0) ?? versions[0];
  const detail = latest ? await getVersionDetail(latest.key) : null;

  return (
    <div className="mx-auto max-w-[1280px] px-4 lg:px-6">
      <JsonLd data={{ "@context": "https://schema.org", "@type": "WebSite", name: SITE_NAME, url: SITE_URL, potentialAction: { "@type": "SearchAction", target: { "@type": "EntryPoint", urlTemplate: `${SITE_URL}/players?q={search_term_string}` }, "query-input": "required name=search_term_string" } }} />
      <section className="grid gap-8 border-b border-line py-10 lg:grid-cols-[1.15fr_1fr] lg:items-end lg:py-14">
        <div>
          <h1 className="max-w-[16ch] font-display text-5xl font-bold uppercase leading-[0.95] tracking-wide sm:text-6xl">
            Every DLS card, rated to the decimal
          </h1>
          <p className="mt-4 max-w-[60ch] text-lg text-ink-2">
            {nf.format(facets.total)} Dream League Soccer cards with full stats, the game&apos;s own overall formula, upgrade simulation and a squad builder on a real pitch.
            {latest && <> Current data: {latest.label}{facets.lastSync ? `, synced ${dateFmt.format(new Date(facets.lastSync))}` : ""}.</>}
          </p>
        </div>
        <div className="space-y-3">
          <HomeSearch />
          <nav className="grid grid-cols-1 gap-2 sm:grid-cols-3" aria-label="Start here">
            {[
              ["/players", "Player database", "Filter by any stat"],
              ["/squad-builder", "Builder", `${FORMATION_NAMES.length} formations`],
              ["/upgrade", "Upgrade", "Spend 100 points"],
            ].map(([href, label, sub]) => (
              <Link key={href} href={href} className="group flex items-center justify-between rounded-lg border border-line bg-panel px-3.5 py-3 transition-colors hover:border-line-strong">
                <span>
                  <span className="block font-semibold group-hover:text-accent">{label}</span>
                  <span className="text-sm text-ink-3">{sub}</span>
                </span>
                <ArrowRight className="size-4 text-ink-3 transition-transform duration-200 ease-out-expo group-hover:translate-x-0.5 group-hover:text-accent" />
              </Link>
            ))}
          </nav>
        </div>
      </section>

      <section className="py-10" aria-labelledby="best-h">
        <div className="mb-4 flex items-end justify-between">
          <h2 id="best-h" className="font-display text-3xl font-bold uppercase tracking-wide">Best in the game</h2>
          <Link href="/players" className="pointer-coarse:inline-flex pointer-coarse:min-h-11 pointer-coarse:items-center text-sm text-ink-3 hover:text-ink">Full database</Link>
        </div>
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
          {top.map((g) => (
            <div key={g.group} className="rounded-xl border border-line bg-panel">
              <div className="flex items-center justify-between border-b border-line px-4 py-2.5">
                <h3 className="font-semibold">{g.group}</h3>
                <Link href={`/players?pos=${g.pos}`} className="pointer-coarse:inline-flex pointer-coarse:min-h-11 pointer-coarse:items-center text-xs text-ink-3 hover:text-ink">See all</Link>
              </div>
              <ol>
                {g.players.map((p, i) => (
                  <li key={p.id} className="border-b border-line last:border-b-0">
                    <Link href={`/players/${p.id}`} className="flex items-center gap-3 px-3 py-2 hover:bg-hover">
                      <span className="w-4 text-sm tabular text-ink-3">{i + 1}</span>
                      <PlayerPhoto id={p.id} name={p.display_name} className="size-9 rounded-md bg-raised" />
                      <span className="min-w-0 flex-1">
                        <span className="block truncate font-semibold">{p.display_name}</span>
                        <span className="flex items-center gap-1.5 text-xs text-ink-3"><Flag code={p.flag_code} country={p.country} />{p.pos} · {fmtOvr(p.ovr_exact)}</span>
                      </span>
                      <Rating value={p.final_ovr} size="sm" />
                    </Link>
                  </li>
                ))}
              </ol>
            </div>
          ))}
        </div>
      </section>

      {detail && (detail.upgrades.length > 0 || detail.downgrades.length > 0) && (
        <section className="border-t border-line py-10" aria-labelledby="moves-h">
          <div className="mb-4 flex items-end justify-between gap-3">
            <div>
              <h2 id="moves-h" className="font-display text-3xl font-bold uppercase tracking-wide">Who moved in {detail.version.label}</h2>
              <p className="text-ink-2">{nf.format(detail.totals.upgrades)} cards went up and {nf.format(detail.totals.downgrades)} went down.</p>
            </div>
            <Link href={`/versions/${detail.version.key}`} className="pointer-coarse:inline-flex pointer-coarse:min-h-11 pointer-coarse:items-center shrink-0 text-sm text-ink-3 hover:text-ink">All changes</Link>
          </div>
          <div className="grid gap-4 md:grid-cols-2">
            {(
              [
                ["Risers", detail.upgrades.slice(0, 6)],
                ["Fallers", detail.downgrades.slice(0, 6)],
              ] as const
            ).map(([title, rows]) => (
              <div key={title} className="rounded-xl border border-line bg-panel">
                <h3 className="border-b border-line px-4 py-2.5 font-semibold">{title}</h3>
                <ul>
                  {rows.map((r) => (
                    <li key={r.id} className="border-b border-line last:border-b-0">
                      <Link href={`/players/${r.id}`} className="flex items-center gap-3 px-3 py-2 hover:bg-hover">
                        <PlayerPhoto id={r.id} name={r.name} className="size-9 rounded-md bg-raised" />
                        <span className="min-w-0 flex-1">
                          <span className="block truncate font-semibold">{r.name}</span>
                          <span className="flex items-center gap-1.5 text-xs text-ink-3"><Flag code={r.flagCode} country={r.country} />{r.teamName}</span>
                        </span>
                        <PositionBadge pos={r.pos} />
                        <span className={cn("w-10 text-right font-display text-xl font-bold tabular", r.ovrDelta > 0 ? "text-great" : "text-low")}>
                          {r.ovrDelta > 0 ? "+" : "−"}
                          {Math.abs(r.ovrDelta)}
                        </span>
                      </Link>
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
        </section>
      )}

      {detail && detail.newCards.length > 0 && (
        <section className="border-t border-line py-10" aria-labelledby="new-h">
          <div className="mb-4 flex items-end justify-between">
            <h2 id="new-h" className="font-display text-3xl font-bold uppercase tracking-wide">New cards</h2>
            <Link href={`/versions/${detail.version.key}#new-cards`} className="pointer-coarse:inline-flex pointer-coarse:min-h-11 pointer-coarse:items-center text-sm text-ink-3 hover:text-ink">All {nf.format(detail.totals.newCards)}</Link>
          </div>
          <ul className="grid grid-cols-2 gap-3 sm:grid-cols-4 lg:grid-cols-8">
            {detail.newCards.slice(0, 8).map((c) => (
              <li key={c.id}>
                <Link href={`/players/${c.id}`} className="group block rounded-xl border border-line bg-panel p-2.5 text-center hover:border-line-strong">
                  <PlayerPhoto id={c.id} name={c.name} className="mx-auto size-20 rounded-lg bg-raised" />
                  <p className="mt-2 truncate text-sm font-semibold group-hover:text-accent">{c.name}</p>
                  <div className="mt-1 flex items-center justify-center gap-1.5">
                    <PositionBadge pos={c.pos} />
                    <Rating value={c.finalOvr} size="sm" />
                  </div>
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
