import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { currentUser, PUBLIC_NAME_SQL } from "@/lib/server/auth";
import { query } from "@/lib/server/db";
import { ModerationActions } from "@/components/admin/moderation-actions";

export const metadata: Metadata = { title: "Moderation", robots: { index: false } };

type Review = { id: number; player_id: number; player: string; author: string; score: number; body: string; status: string; reports: number };
type Squad = { id: string; name: string; formation: string; author: string | null; hidden: boolean; reports: number };

const empty = <li className="rounded-xl border border-dashed border-line-strong bg-panel p-8 text-center text-ink-2">Nothing to look at.</li>;
const tag = "rounded-md bg-sunk px-2 py-0.5 text-xs font-semibold uppercase tracking-wide text-ink-2";
const reports = (n: number) => (n > 0 ? <span className="text-xs text-danger">{n} report{n === 1 ? "" : "s"}</span> : null);

export default async function ModerationPage() {
  const user = await currentUser();
  if (!user?.isAdmin) notFound();
  const [reviews, squads] = await Promise.all([
    query<Review>(
      `select r.id::int as id, r.player_id::int as player_id, p.display_name as player, r.author, r.score, r.body, r.status,
              (select count(*)::int from review_reports x where x.review_id = r.id) as reports
       from player_reviews r join players p on p.id = r.player_id
       where r.status = 'pending' or exists (select 1 from review_reports x where x.review_id = r.id)
       order by r.created_at desc limit 100`,
    ),
    query<Squad>(
      `select s.id, s.name, s.formation, s.hidden, ${PUBLIC_NAME_SQL} as author, (select count(*)::int from squad_reports x where x.squad_id = s.id) as reports
       from squads s left join users u on u.id = s.user_id
       where exists (select 1 from squad_reports x where x.squad_id = s.id) order by reports desc, s.updated_at desc limit 100`,
    ),
  ]);
  return (
    <div className="mx-auto max-w-[900px] px-4 py-6 lg:px-6">
      <h1 className="font-display text-4xl font-bold uppercase tracking-wide">Moderation</h1>
      <p className="mt-2 max-w-[70ch] text-ink-2">Three reports hide something until you decide. Approve puts it back and clears its reports. Reviews with links or contact details wait here before anyone sees them.</p>
      <h2 className="mb-3 mt-8 font-display text-2xl font-bold uppercase tracking-wide">Squads <span className="text-ink-3">{squads.length}</span></h2>
      <ul className="space-y-3">
        {squads.length === 0 && empty}
        {squads.map((s) => (
          <li key={s.id} className="space-y-2 rounded-xl border border-line bg-panel p-4">
            <div className="flex flex-wrap items-center gap-2 text-sm">
              <Link href={`/squad-builder/${s.id}`} className="min-w-0 break-words font-semibold hover:text-accent">{s.name}</Link>
              <span className="text-ink-3">by {s.author ?? "a guest"} · {s.formation}</span>
              {s.hidden && <span className={tag}>hidden</span>}
              {reports(s.reports)}
            </div>
            <ModerationActions kind="squads" id={s.id} name={`“${s.name}”`} />
          </li>
        ))}
      </ul>
      <h2 className="mb-3 mt-8 font-display text-2xl font-bold uppercase tracking-wide">Reviews <span className="text-ink-3">{reviews.length}</span></h2>
      <ul className="space-y-3">
        {reviews.length === 0 && empty}
        {reviews.map((r) => (
          <li key={r.id} className="space-y-2 rounded-xl border border-line bg-panel p-4">
            <div className="flex flex-wrap items-center gap-2 text-sm">
              <Link href={`/players/${r.player_id}`} className="font-semibold hover:text-accent">{r.player}</Link>
              <span className="text-ink-3">by {r.author} · {r.score}/10</span>
              <span className={tag}>{r.status}</span>
              {reports(r.reports)}
            </div>
            <p className="whitespace-pre-line break-words text-[15px] text-ink-2">{r.body}</p>
            <ModerationActions kind="reviews" id={r.id} name={`the review by ${r.author}`} />
          </li>
        ))}
      </ul>
    </div>
  );
}
