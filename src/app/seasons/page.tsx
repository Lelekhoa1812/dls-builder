import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import { classify, DAY_MS, listClassicTours, listDrafts, listEvents, listSeasons, phaseOf, type Phase, type PlayerChip, type Timed } from "@/lib/server/seasons";
import { cn } from "@/lib/utils";
import { Rating } from "@/components/ui/rating";
import { PlayerPhoto } from "@/components/ui/player-photo";
import { ScrollTable } from "@/components/ui/scroll-table";

/** Rebuilt every ten minutes, so "live now" is never far behind the clock. */
export const revalidate = 600;

export const metadata: Metadata = {
  alternates: { canonical: "/seasons" },
  title: "Seasons & events",
  description: "Season passes, events, drafts and classic tours for Dream League Soccer, with what is live now and when each one starts and ends.",
};

const dateFmt = new Intl.DateTimeFormat("en-AU", { day: "numeric", month: "short", year: "numeric", timeZone: "Australia/Sydney" });
const fmt = (ms: number) => dateFmt.format(new Date(ms));
const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

function PhaseBadge({ phase }: { phase: Phase }) {
  const label = { live: "Live", upcoming: "Upcoming", ended: "Ended" }[phase];
  return (
    <span
      className={cn(
        "inline-flex h-5 items-center whitespace-nowrap rounded px-1.5 text-[11px] font-semibold uppercase tracking-wider",
        phase === "live" && "bg-accent text-accent-ink",
        phase === "upcoming" && "border border-line-strong text-ink-2",
        phase === "ended" && "text-ink-3",
      )}
    >
      {label}
    </span>
  );
}

function Section({ id, title, children, note }: { id: string; title: string; children: React.ReactNode; note?: string }) {
  return (
    <section aria-labelledby={id} className="scroll-mt-20">
      <h2 id={id} className="mb-3 mt-10 font-display text-2xl font-bold uppercase tracking-wide">
        {title}
      </h2>
      {children}
      {note ? <p className="mt-3 max-w-[72ch] text-sm text-ink-3">{note}</p> : null}
    </section>
  );
}

function Empty({ children }: { children: React.ReactNode }) {
  return <p className="rounded-xl border border-dashed border-line-strong bg-panel px-6 py-10 text-center text-ink-2">{children}</p>;
}

function PlayerChipLink({ p }: { p: PlayerChip }) {
  return (
    <li>
      <Link
        href={`/players/${p.id}`}
        className="flex items-center gap-2 rounded-lg border border-line bg-raised py-1 pl-1 pr-2.5 pointer-coarse:min-h-11 hover:border-line-strong hover:bg-hover"
      >
        <PlayerPhoto id={p.id} name={p.display_name} className="size-8 shrink-0 rounded-md bg-raised" />
        <Rating value={p.final_ovr} size="sm" />
        <span className="max-w-[10rem] truncate text-sm font-medium">{p.display_name}</span>
      </Link>
    </li>
  );
}

function DateRange({ t }: { t: Timed }) {
  return (
    <span className="tabular text-ink-2">
      {fmt(t.startsAt)}
      {t.endsAt !== null ? ` to ${fmt(t.endsAt)}` : " (no end recorded)"}
    </span>
  );
}

export default async function SeasonsPage() {
  const [seasons, events, drafts, tours] = await Promise.all([listSeasons(), listEvents(), listDrafts(), listClassicTours()]);

  const seasonRows = classify(seasons);
  const eventRows = classify(events);
  const draftRows = classify(drafts);
  const tourRows = classify(tours);

  const live = [
    ...seasonRows.filter((s) => s.phase === "live").map((s) => ({ key: `season-${s.id}`, kind: "Season pass", name: s.name, startsAt: s.startsAt, endsAt: s.endsAt })),
    ...eventRows.filter((e) => e.phase === "live").map((e) => ({ key: `event-${e.id}`, kind: "Event", name: e.name, startsAt: e.startsAt, endsAt: e.endsAt })),
    ...draftRows.filter((d) => d.phase === "live").map((d) => ({ key: `draft-${d.id}`, kind: "Draft", name: d.name, startsAt: d.startsAt, endsAt: d.endsAt })),
    ...tourRows.filter((t) => t.phase === "live").map((t) => ({ key: `tour-${t.id}`, kind: "Classic tour", name: t.name, startsAt: t.startsAt, endsAt: t.endsAt })),
  ].sort((a, b) => (a.endsAt ?? Number.MAX_SAFE_INTEGER) - (b.endsAt ?? Number.MAX_SAFE_INTEGER));

  return (
    <div className="mx-auto max-w-[1280px] px-4 py-6 lg:px-6">
      <header className="mb-2 max-w-[68ch]">
        <h1 className="font-display text-4xl font-bold uppercase tracking-wide">Seasons &amp; events</h1>
        <p className="mt-2 leading-relaxed text-ink-2">
          Season passes, events, drafts and classic tours. Dates are shown in Australian Eastern time. Newest first within each section.
        </p>
      </header>

      <Section id="live-now" title="Live now">
        {live.length === 0 ? (
          <Empty>Nothing is running right now.</Empty>
        ) : (
          <ul className="divide-y divide-line overflow-hidden rounded-xl border border-line bg-panel">
            {live.map((item) => (
              <li key={item.key} className="flex flex-wrap items-center gap-x-4 gap-y-1 px-4 py-3">
                <PhaseBadge phase="live" />
                <span className="font-display text-lg font-bold uppercase tracking-wide">{item.name}</span>
                <span className="text-sm text-ink-3">{item.kind}</span>
                <span className="text-sm sm:ml-auto">
                  <DateRange t={item} />
                </span>
              </li>
            ))}
          </ul>
        )}
      </Section>

      <Section
        id="season-passes"
        title="Season passes"
        note="The source records no end date for season passes. Duration runs from a pass's start to the next pass's start, and the newest pass stays live until a later one is added."
      >
        {seasonRows.length === 0 ? (
          <Empty>No season passes have been recorded yet.</Empty>
        ) : (
          <ScrollTable label="Season passes table" className="rounded-xl border border-line bg-panel">
            <table className="w-full min-w-[640px] text-sm">
              <thead className="text-[12px] uppercase tracking-wider text-ink-3">
                <tr className="border-b border-line">
                  <th scope="col" className="px-4 py-2 text-left font-semibold">Pass</th>
                  <th scope="col" className="px-3 py-2 text-left font-semibold">Start date</th>
                  <th scope="col" className="px-3 py-2 text-right font-semibold">Tiers</th>
                  <th scope="col" className="px-3 py-2 text-right font-semibold">Duration</th>
                  <th scope="col" className="px-4 py-2 text-left font-semibold">Status</th>
                </tr>
              </thead>
              <tbody>
                {seasonRows.map((s) => (
                  <tr key={s.id} className="border-b border-line last:border-b-0">
                    <th scope="row" className="px-4 py-2.5 text-left font-medium">
                      <span className="flex items-center gap-3">
                        <span
                          className="flex size-9 shrink-0 items-center justify-center overflow-hidden rounded-md ring-1 ring-line"
                          style={{ background: s.colorTop && s.colorBottom ? `linear-gradient(160deg, ${s.colorTop}, ${s.colorBottom})` : "var(--raised)" }}
                        >
                          {s.logoUrl ? (
                            <Image src={s.logoUrl} width={40} height={40} alt="" loading="lazy" className="size-full object-contain p-0.5" />
                          ) : null}
                        </span>
                        {s.name}
                      </span>
                    </th>
                    <td className="px-3 py-2.5 tabular text-ink-2">{fmt(s.startsAt)}</td>
                    <td className="px-3 py-2.5 text-right tabular">{s.tiers}</td>
                    <td className="px-3 py-2.5 text-right tabular text-ink-2">
                      {s.endsAt !== null ? plural(Math.round((s.endsAt - s.startsAt) / DAY_MS), "day", "days") : "Not recorded"}
                    </td>
                    <td className="px-4 py-2.5">
                      <PhaseBadge phase={phaseOf(s)} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </ScrollTable>
        )}
      </Section>

      <Section id="events" title="Events">
        {eventRows.length === 0 ? (
          <Empty>No events have been recorded yet.</Empty>
        ) : (
          <ScrollTable label="Events table" className="rounded-xl border border-line bg-panel">
            <table className="w-full min-w-[560px] text-sm">
              <thead className="text-[12px] uppercase tracking-wider text-ink-3">
                <tr className="border-b border-line">
                  <th scope="col" className="px-4 py-2 text-left font-semibold">Event</th>
                  <th scope="col" className="px-3 py-2 text-left font-semibold">Starts</th>
                  <th scope="col" className="px-3 py-2 text-left font-semibold">Ends</th>
                  <th scope="col" className="px-4 py-2 text-left font-semibold">Status</th>
                </tr>
              </thead>
              <tbody>
                {eventRows.map((e) => (
                  <tr key={e.id} className="border-b border-line last:border-b-0">
                    <th scope="row" className="px-4 py-2.5 text-left font-medium">
                      <span className="flex items-center gap-3">
                        {e.logoUrl ? (
                          <Image src={e.logoUrl} width={36} height={36} alt="" loading="lazy" className="size-9 shrink-0 rounded-md bg-raised object-contain p-0.5 ring-1 ring-line" />
                        ) : null}
                        <span>
                          {e.name}
                          {e.typeName ? <span className="block text-xs font-normal text-ink-3">{e.typeName}</span> : null}
                        </span>
                      </span>
                    </th>
                    <td className="px-3 py-2.5 tabular text-ink-2">{fmt(e.startsAt)}</td>
                    <td className="px-3 py-2.5 tabular text-ink-2">{e.endsAt !== null ? fmt(e.endsAt) : "–"}</td>
                    <td className="px-4 py-2.5">
                      <PhaseBadge phase={phaseOf(e)} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </ScrollTable>
        )}
      </Section>

      <Section id="drafts" title="Drafts">
        {draftRows.length === 0 ? (
          <Empty>No drafts have been recorded yet.</Empty>
        ) : (
          <ul className="divide-y divide-line overflow-hidden rounded-xl border border-line bg-panel">
            {draftRows.map((d) => (
              <li key={d.id} className="flex flex-col gap-3 px-4 py-4 lg:flex-row lg:items-center lg:gap-6">
                <div className="min-w-0 lg:w-[300px] lg:shrink-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <PhaseBadge phase={d.phase} />
                    <span className="font-display text-lg font-bold uppercase tracking-wide">{d.name}</span>
                  </div>
                  {d.typeName ? <p className="text-sm text-ink-2">{d.typeName}</p> : null}
                  <p className="text-sm text-ink-3">
                    <DateRange t={d} />
                    {d.entry ? ` · Entry ${d.entry}` : ""}
                  </p>
                </div>
                {d.stars.length > 0 ? (
                  <ul className="flex flex-wrap gap-2" aria-label={`Star players in ${d.name}`}>
                    {d.stars.map((p) => (
                      <PlayerChipLink key={p.id} p={p} />
                    ))}
                  </ul>
                ) : null}
              </li>
            ))}
          </ul>
        )}
      </Section>

      <Section id="classic-tours" title="Classic tours">
        {tourRows.length === 0 ? (
          <Empty>No classic tours have been recorded yet.</Empty>
        ) : (
          <ul className="divide-y divide-line overflow-hidden rounded-xl border border-line bg-panel">
            {tourRows.map((t) => (
              <li key={t.id} className="flex flex-col gap-3 px-4 py-4 lg:flex-row lg:items-center lg:gap-6">
                <div className="min-w-0 lg:w-[300px] lg:shrink-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <PhaseBadge phase={t.phase} />
                    <span className="font-display text-lg font-bold uppercase tracking-wide">{t.name}</span>
                  </div>
                  <p className="text-sm text-ink-3">
                    <DateRange t={t} />
                    {` · ${plural(t.tierCount, "tier", "tiers")}`}
                  </p>
                </div>
                {t.players.length > 0 ? (
                  <ul className="flex flex-wrap gap-2" aria-label={`Featured players in ${t.name}`}>
                    {t.players.map((p) => (
                      <PlayerChipLink key={p.id} p={p} />
                    ))}
                  </ul>
                ) : null}
              </li>
            ))}
          </ul>
        )}
      </Section>
    </div>
  );
}
