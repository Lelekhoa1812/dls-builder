import type { Metadata } from "next";
import Link from "next/link";
import { headers } from "next/headers";
import { listPublicSquads, likedSet, COMMUNITY_PAGE_SIZE } from "@/lib/server/community";
import { fingerprintFromHeaders } from "@/lib/server/ratelimit";
import { currentUser } from "@/lib/server/auth";
import { FORMATION_NAMES } from "@/lib/dls/formations";
import { ratingBand } from "@/lib/dls/stats";
import { cn } from "@/lib/utils";
import { LikeButton } from "@/components/community/like-button";
import { Pagination } from "@/components/players/pagination";

export const metadata: Metadata = {
  title: "Community",
  description: "Squads published by the Dream League Soccer Builder community. Open one to remix it.",
};

const chip = (on: boolean) =>
  cn("rounded-lg border px-3 py-1.5 text-sm font-medium transition-colors", on ? "border-accent bg-accent-soft text-accent" : "border-line text-ink-2 hover:bg-hover");

export default async function CommunityPage({ searchParams }: PageProps<"/community">) {
  const sp = await searchParams;
  const sort = sp.sort === "new" ? "new" : "top";
  const formation = typeof sp.formation === "string" && FORMATION_NAMES.includes(sp.formation) ? sp.formation : undefined;
  const page = Math.max(1, Number.parseInt(typeof sp.page === "string" ? sp.page : "1", 10) || 1);
  const { items, total } = await listPublicSquads({ sort, formation, page });
  const user = await currentUser();
  const voter = user ? `u:${user.id}` : `g:${(await fingerprintFromHeaders(await headers())).hash}`;
  const liked = await likedSet(items.map((i) => i.id), voter);
  const href = (o: { sort?: string; formation?: string | null; page?: number }) => {
    const p = new URLSearchParams();
    const s = o.sort ?? sort;
    const f = o.formation === null ? undefined : (o.formation ?? formation);
    if (s !== "top") p.set("sort", s);
    if (f) p.set("formation", f);
    if (o.page && o.page > 1) p.set("page", String(o.page));
    const q = p.toString();
    return q ? `/community?${q}` : "/community";
  };
  const pages = Math.max(1, Math.ceil(total / COMMUNITY_PAGE_SIZE));

  return (
    <div className="mx-auto max-w-[1100px] px-4 py-6 lg:px-6">
      <header className="mb-5 max-w-[70ch]">
        <h1 className="font-display text-4xl font-bold uppercase tracking-wide">Community</h1>
        <p className="mt-2 text-ink-2">
          Full XIs published by signed-in players. Open one in the Builder to remix it. {total ? `${total} squad${total === 1 ? "" : "s"}.` : ""}
        </p>
      </header>

      <div className="mb-5 flex flex-wrap items-center gap-2">
        <Link href={href({ sort: "top", page: 1 })} className={chip(sort === "top")}>Most liked</Link>
        <Link href={href({ sort: "new", page: 1 })} className={chip(sort === "new")}>Newest</Link>
        <span className="mx-1 h-5 w-px bg-line" aria-hidden />
        <Link href={href({ formation: null, page: 1 })} className={chip(!formation)}>All formations</Link>
        {FORMATION_NAMES.map((f) => (
          <Link key={f} href={href({ formation: f, page: 1 })} className={chip(formation === f)}>{f}</Link>
        ))}
      </div>

      {items.length === 0 ? (
        <div className="rounded-xl border border-dashed border-line-strong bg-panel px-6 py-14 text-center">
          <p className="font-display text-2xl font-bold uppercase">Nothing published{formation ? ` for ${formation}` : ""} yet</p>
          <p className="mx-auto mt-2 max-w-[48ch] text-ink-2">Build a full XI, tick “publish to Community” when you save, and yours will be the first here.</p>
          <Link href="/squad-builder" className="mt-5 inline-flex h-10 items-center rounded-lg bg-accent px-4 text-sm font-semibold text-accent-ink">Open the Builder</Link>
        </div>
      ) : (
        <ul className="grid gap-3 sm:grid-cols-2">
          {items.map((s) => (
            <li key={s.id} className="flex items-stretch gap-4 rounded-xl border border-line bg-panel p-4">
              <div className="min-w-0 flex-1">
                <Link href={`/squad-builder/${s.id}`} className="block truncate font-display text-xl font-bold uppercase tracking-wide hover:text-accent">{s.name}</Link>
                <p className="mt-0.5 text-sm text-ink-3">{s.formation} · by {s.author ?? "a guest"}</p>
                <p className="mt-2 truncate text-sm text-ink-2">{s.topPlayers.join(" · ")}</p>
              </div>
              <div className="flex shrink-0 flex-col items-end justify-between gap-2">
                <span className={cn("font-display text-3xl font-bold leading-none tabular", s.avgOvr != null && `band-${ratingBand(Math.floor(s.avgOvr))}`)}>{s.avgOvr != null ? s.avgOvr.toFixed(1) : "–"}</span>
                <LikeButton id={s.id} likes={s.likes} liked={liked.has(s.id)} />
              </div>
            </li>
          ))}
        </ul>
      )}
      <div className="mt-6">
        <Pagination page={page} pages={pages} href={(p) => href({ page: p })} />
      </div>
    </div>
  );
}
