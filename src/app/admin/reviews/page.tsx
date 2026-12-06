import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { currentUser } from "@/lib/server/auth";
import { query } from "@/lib/server/db";
import { ReviewActions } from "@/components/admin/review-actions";

export const metadata: Metadata = { title: "Review moderation", robots: { index: false } };

type Row = { id: number; player_id: number; player: string; author: string; score: number; body: string; status: string; reports: number; created_at: string };

export default async function ModerationPage() {
  const user = await currentUser();
  if (!user?.isAdmin) notFound();
  const rows = await query<Row>(
    `select r.id::int as id, r.player_id::int as player_id, p.display_name as player, r.author, r.score, r.body, r.status, r.created_at,
            (select count(*)::int from review_reports x where x.review_id = r.id) as reports
     from player_reviews r join players p on p.id = r.player_id
     where r.status <> 'visible' or exists (select 1 from review_reports x where x.review_id = r.id)
     order by r.created_at desc limit 100`,
  );
  return (
    <div className="mx-auto max-w-[900px] px-4 py-6 lg:px-6">
      <h1 className="font-display text-4xl font-bold uppercase tracking-wide">Review moderation</h1>
      <p className="mt-2 text-ink-2">Held (links or contact details), auto-hidden (3+ reports) and reported reviews. {rows.length} to look at.</p>
      <ul className="mt-5 space-y-3">
        {rows.length === 0 && <li className="rounded-xl border border-dashed border-line-strong bg-panel p-8 text-center text-ink-2">Queue is empty.</li>}
        {rows.map((r) => (
          <li key={r.id} className="space-y-2 rounded-xl border border-line bg-panel p-4">
            <div className="flex flex-wrap items-center gap-2 text-sm">
              <Link href={`/players/${r.player_id}`} className="font-semibold hover:text-accent">{r.player}</Link>
              <span className="text-ink-3">by {r.author} · {r.score}/10</span>
              <span className="rounded-md bg-sunk px-2 py-0.5 text-xs font-semibold uppercase tracking-wide text-ink-2">{r.status}</span>
              {r.reports > 0 && <span className="text-xs text-danger">{r.reports} report{r.reports === 1 ? "" : "s"}</span>}
            </div>
            <p className="whitespace-pre-line text-[15px] text-ink-2">{r.body}</p>
            <ReviewActions id={r.id} />
          </li>
        ))}
      </ul>
    </div>
  );
}
