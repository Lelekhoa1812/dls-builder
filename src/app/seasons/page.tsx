import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import { classify, DAY_MS, listClassicTours, listDrafts, listEvents, listSeasons, phaseOf, type Timed, type TourPoints, type TourTier } from "@/lib/server/seasons";
import { cn, nf } from "@/lib/utils";
import { MedalRewards, PhaseBadge, PlayerChipLink } from "@/components/seasons/parts";
import { ScrollTable } from "@/components/ui/scroll-table";

/** Rebuilt every ten minutes, so "live now" is never far behind the clock. */
export const revalidate = 600;

export const metadata: Metadata = {
  alternates: { canonical: "/seasons" },
  title: "Seasons & events",
  description: "Season passes, events, drafts and classic tours for Dream League Soccer, with their rewards, entry rules, and what is live now.",
};

const dateFmt = new Intl.DateTimeFormat("en-AU", { day: "numeric", month: "short", year: "numeric", timeZone: "Australia/Sydney" });
const fmt = (ms: number) => dateFmt.format(new Date(ms));
const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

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

function DateRange({ t }: { t: Timed }) {
  return (
    <span className="tabular text-ink-2">
      {fmt(t.startsAt)}
      {t.endsAt !== null ? ` to ${fmt(t.endsAt)}` : " (no end recorded)"}
    </span>
  );
}

function TourLadder({ title, ladder, matchPoints }: { title: string; ladder: TourTier[]; matchPoints: TourPoints[] }) {
  const modes = [...new Set(matchPoints.flatMap((m) => Object.keys(m.values)))];
  return (
    <details className="mt-3 rounded-xl border border-line bg-panel px-4 py-3">
      <summary className="cursor-pointer rounded font-semibold pointer-coarse:py-2 hover:text-accent">{title}</summary>
      <div className="mt-4 grid grid-cols-1 gap-8 text-sm lg:grid-cols-[minmax(0,1fr)_minmax(0,24rem)]">
        <div>
          <h3 className="mb-2 font-semibold">Reward at each points total</h3>
          <ol className="gap-x-8 sm:columns-2">
            {ladder.map((x) => (
              <li key={x.tier} className="flex break-inside-avoid gap-3 border-b border-line py-1.5">
                <span className="w-16 shrink-0 text-right tabular text-ink-3">{nf.format(x.points)}</span>
                <span className={cn(/legendary|player/i.test(x.reward) ? "font-semibold" : "text-ink-2")}>{x.reward}</span>
              </li>
            ))}
          </ol>
        </div>
        {matchPoints.length > 0 ? (
          <div>
            <h3 className="mb-2 font-semibold">Points for each match</h3>
            <ScrollTable label={`${title}: points for each match`}>
              <table className="w-full">
                <thead className="text-[12px] uppercase tracking-wider text-ink-3">
                  <tr className="border-b border-line">
                    <th scope="col" className="py-1.5 pr-3 text-left font-semibold">Result</th>
                    {modes.map((m) => <th key={m} scope="col" className="px-2 py-1.5 text-right font-semibold">{m}</th>)}
                  </tr>
                </thead>
                <tbody>
                  {matchPoints.map((m) => (
                    <tr key={m.action} className="border-b border-line last:border-b-0">
                      <th scope="row" className="py-1.5 pr-3 text-left font-medium">{m.action}</th>
                      {modes.map((k) => <td key={k} className="px-2 py-1.5 text-right tabular text-ink-2">{m.values[k] ?? "–"}</td>)}
                    </tr>
                  ))}
                </tbody>
              </table>
            </ScrollTable>
          </div>
        ) : null}
      </div>
    </details>
  );
}

export default async function SeasonsPage() {
  const [seasons, events, drafts, tours] = await Promise.all([listSeasons(), listEvents(), listDrafts(), listClassicTours()]);

  const seasonRows = classify(seasons);
  const eventRows = classify(events);
  const draftRows = classify(drafts);
  const tourRows = classify(tours);

  // Every tour so far shares one ladder, so it is shown once. A tour that differs gets its own.
  const tourLadders = [...Map.groupBy(tours.filter((x) => x.ladder.length > 0), (x) => JSON.stringify([x.ladder, x.matchPoints])).values()].map((group) => ({ ladder: group[0].ladder, matchPoints: group[0].matchPoints, names: group.map((x) => x.name) }));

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
        note="Open a pass to see its rewards. The source records no end date for season passes. Duration runs from a pass's start to the next pass's start, and the newest pass stays live until a later one is added."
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
                        <Link href={`/seasons/${s.id}`} className="underline decoration-line-strong underline-offset-4 pointer-coarse:inline-flex pointer-coarse:min-h-11 pointer-coarse:items-center hover:text-accent">
                          {s.name}
                          <span className="sr-only"> rewards, from {fmt(s.startsAt)}</span>
                        </Link>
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
          <ul className="divide-y divide-line overflow-hidden rounded-xl border border-line bg-panel">
            {eventRows.map((e) => {
              const facts = [e.format, e.fee && `Entry ${e.fee}`, e.attempts && plural(e.attempts, "attempt", "attempts"), e.lives && plural(e.lives, "life", "lives"), ...e.rules].filter(Boolean);
              return (
                <li key={e.id} className="grid gap-3 px-4 py-4 lg:grid-cols-[minmax(0,22rem)_minmax(0,1fr)] lg:gap-6">
                  <div className="flex gap-3">
                    {e.logoUrl ? <Image src={e.logoUrl} width={36} height={36} alt="" loading="lazy" className="size-9 shrink-0 rounded-md bg-raised object-contain p-0.5 ring-1 ring-line" /> : null}
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <PhaseBadge phase={e.phase} />
                        <span className="font-display text-lg font-bold uppercase tracking-wide">{e.typeName ?? e.name}</span>
                      </div>
                      <p className="text-sm">
                        <DateRange t={e} />
                      </p>
                      {facts.length > 0 ? <p className="mt-1 text-sm text-ink-3">{facts.join(" · ")}</p> : null}
                    </div>
                  </div>
                  <MedalRewards payout={e} phase={e.phase} name={`${e.typeName ?? e.name}, ${fmt(e.startsAt)}`} />
                </li>
              );
            })}
          </ul>
        )}
      </Section>

      <Section id="drafts" title="Drafts">
        {draftRows.length === 0 ? (
          <Empty>No drafts have been recorded yet.</Empty>
        ) : (
          <ul className="divide-y divide-line overflow-hidden rounded-xl border border-line bg-panel">
            {draftRows.map((d) => (
              <li key={d.id} className="flex flex-col gap-3 px-4 py-4 lg:flex-row lg:gap-6">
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
                <div className="min-w-0 flex-1 space-y-3">
                  {d.stars.length > 0 ? (
                    <ul className="flex flex-wrap gap-2" aria-label={`Star players in ${d.name}`}>
                      {d.stars.map((p) => (
                        <PlayerChipLink key={p.id} p={p} />
                      ))}
                    </ul>
                  ) : null}
                  <MedalRewards payout={d} phase={d.phase} name={`${d.name} draft, ${fmt(d.startsAt)}`} />
                </div>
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
        {tourLadders.map(({ ladder, matchPoints, names }) => (
          <TourLadder key={names[0]} ladder={ladder} matchPoints={matchPoints} title={tourLadders.length === 1 ? "Rewards, the same in every tour" : `Rewards in ${names.join(", ")}`} />
        ))}
      </Section>
    </div>
  );
}
