import type { Metadata } from "next";
import Link from "next/link";
import { headers } from "next/headers";
import { listPublicSquads, likedSet, COMMUNITY_PAGE_SIZE } from "@/lib/server/community";
import { fingerprintFromHeaders } from "@/lib/server/ratelimit";
import { currentUser } from "@/lib/server/auth";
import { FORMATION_NAMES } from "@/lib/dls/formations";
import { ratingBand } from "@/lib/dls/stats";
import { cn } from "@/lib/utils";
import { CommunityFilters } from "@/components/community/community-filters";
import { ReportButton } from "@/components/community/report-button";
import { cleanText } from "@/lib/ids";
import { LikeButton } from "@/components/community/like-button";
import { Pagination } from "@/components/players/pagination";

export const metadata: Metadata = {
  alternates: { canonical: "/community" },
  title: "Community",
  description: "Squads published by the Dream League Soccer Builder community. Open one to remix it.",
};

export default async function CommunityPage({ searchParams }: PageProps<"/community">) {
  const sp = await searchParams;
  const sort = sp.sort === "new" ? "new" : "top";
  const formation = typeof sp.formation === "string" && FORMATION_NAMES.includes(sp.formation) ? sp.formation : undefined;
  const q = typeof sp.q === "string" ? cleanText(sp.q).trim().slice(0, 60) : "";
  const page = Math.min(500, Math.max(1, Number.parseInt(typeof sp.page === "string" ? sp.page : "1", 10) || 1));
  const { items, total } = await listPublicSquads({ sort, formation, q, page });
  const user = await currentUser();
  const voter = user ? `u:${user.id}` : `g:${(await fingerprintFromHeaders(await headers())).hash}`;
  const liked = await likedSet(items.map((i) => i.id), voter);
  const href = (n: number) => {
    const p = new URLSearchParams();
    if (q) p.set("q", q);
    if (sort !== "top") p.set("sort", sort);
    if (formation) p.set("formation", formation);
    if (n > 1) p.set("page", String(n));
    const qs = p.toString();
    return qs ? `/community?${qs}` : "/community";
  };
  const filtered = !!(q || formation);
  const pages = Math.max(1, Math.ceil(total / COMMUNITY_PAGE_SIZE));

  return (
    <div className="mx-auto max-w-[1100px] px-4 py-6 lg:px-6">
      <header className="mb-5 max-w-[70ch]">
        <h1 className="font-display text-4xl font-bold uppercase tracking-wide">Community</h1>
        <p className="mt-2 text-ink-2">
          Full XIs published by signed-in players. Open one in the Builder to remix it. {total ? `${total} squad${total === 1 ? "" : "s"}.` : ""}
        </p>
      </header>

      <CommunityFilters q={q} sort={sort} formation={formation} formations={FORMATION_NAMES} />

      {items.length === 0 ? (
        <div className="rounded-xl border border-dashed border-line-strong bg-panel px-6 py-14 text-center">
          <p className="font-display text-2xl font-bold uppercase">{filtered ? "No squads match" : "Nothing published yet"}</p>
          <p className="mx-auto mt-2 max-w-[48ch] text-ink-2">{filtered ? "Try a shorter name, or choose all formations." : "Build a full XI, tick “publish to Community” when you save, and yours will be the first here."}</p>
          <Link href={filtered ? "/community" : "/squad-builder"} className="mt-5 inline-flex h-11 items-center rounded-lg bg-accent px-4 text-sm font-semibold text-accent-ink">{filtered ? "Show all squads" : "Open the Builder"}</Link>
        </div>
      ) : (
        <ul className="grid grid-cols-[minmax(0,1fr)] gap-3 sm:grid-cols-[repeat(2,minmax(0,1fr))]">
          {items.map((s) => (
            <li key={s.id} className="flex min-w-0 flex-col gap-3 rounded-xl border border-line bg-panel p-4 pb-2">
              <div className="flex items-start gap-4">
                <div className="min-w-0 flex-1">
                  <h2 className="truncate font-display text-xl font-bold uppercase tracking-wide"><Link href={`/squad-builder/${s.id}`} className="hover:text-accent">{s.name}</Link></h2>
                  <p className="mt-0.5 truncate text-sm text-ink-3">{s.formation} · by {s.author ?? "a guest"}</p>
                  <p className="mt-2 truncate text-sm text-ink-2">{s.topPlayers.join(" · ")}</p>
                </div>
                <span title="Average overall" className={cn("shrink-0 font-display text-3xl font-bold leading-none tabular", s.avgOvr != null && `band-${ratingBand(Math.floor(s.avgOvr))}`)}>{s.avgOvr != null ? s.avgOvr.toFixed(1) : "–"}</span>
              </div>
              <div className="flex flex-wrap items-center gap-x-1 border-t border-line pt-2">
                <LikeButton id={s.id} likes={s.likes} liked={liked.has(s.id)} />
                <Link href={`/compare/squads?a=${s.id}`} className="flex h-11 items-center rounded-lg px-3 text-sm font-semibold text-ink-2 hover:bg-hover hover:text-ink">Compare</Link>
                <span className="ml-auto"><ReportButton id={s.id} name={s.name} /></span>
              </div>
            </li>
          ))}
        </ul>
      )}
      <div className="mt-6">
        <Pagination page={page} pages={pages} href={href} />
      </div>
    </div>
  );
}
