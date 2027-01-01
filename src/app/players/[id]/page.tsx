import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeftRight, ChevronRight, Shirt } from "lucide-react";
import { getOtherCards, getPlayer, getReviews, getSimilar, getVersionHistory } from "@/lib/server/players";
import { CARD_TYPES, OUTFIELD_STATS, POSITION_NAMES, STAT_LABELS, cardTypeLabel, statValue, type StatKey } from "@/lib/dls/stats";
import { toId } from "@/lib/ids";
import { SITE_URL } from "@/lib/site";
import { JsonLd } from "@/components/shell/json-ld";
import { RecordRecent } from "@/components/players/recents";
import { age, cn, crestUrl, fmtOvr, slugify } from "@/lib/utils";
import { Rating, StatBar } from "@/components/ui/rating";
import { CardTypeBadge, Flag, PositionBadge } from "@/components/ui/badges";
import { PlayerPhoto } from "@/components/ui/player-photo";
import { PlayerCard } from "@/components/players/player-card";
import { UpgradeLab } from "@/components/player/upgrade-lab";
import { canDevelop } from "@/lib/dls/upgrade";
import { StatRadar } from "@/components/player/stat-radar";
import { Reviews } from "@/components/player/reviews";
import { OvrHistory } from "@/components/player/ovr-history";
import { FavouriteButton } from "@/components/favourites/favourite-button";
import { ScrollTable } from "@/components/ui/scroll-table";
import { shiftTone } from "@/components/versions/stat-shifts";
import { baselineOf, diffStats, signedShift, versionStat } from "@/lib/dls/version-diff";
import { versionKeys } from "@/lib/server/versions";

/** Card data changes weekly. The page is served from the edge and rebuilt in the background at most once an hour. */
export const revalidate = 3600;
/** Nothing is built up front: each page is made on its first visit, then cached. */
export const generateStaticParams = () => [];

async function load(idParam: string) {
  const id = toId(idParam);
  return id ? getPlayer(id) : null;
}

export async function generateMetadata({ params }: PageProps<"/players/[id]">): Promise<Metadata> {
  const p = await load((await params).id);
  if (!p) return { title: "Player not found" };
  return {
    alternates: { canonical: `/players/${p.id}` },
    title: `${p.display_name} ${p.final_ovr} ${p.pos} (${p.year})`,
    description: `${p.display_name}: ${p.final_ovr} rated ${POSITION_NAMES[p.pos] ?? p.pos} for ${p.team_name}. Stats, upgrade simulator, version history and reviews.`,
  };
}

const factLink = "underline decoration-line-strong underline-offset-4 hover:text-accent pointer-coarse:inline-flex pointer-coarse:min-h-11 pointer-coarse:items-center";

function Section({ id, title, children, aside }: { id?: string; title: string; children: React.ReactNode; aside?: React.ReactNode }) {
  return (
    <section id={id} className="scroll-mt-20">
      <div className="mb-3 mt-10 flex items-end justify-between gap-3">
        <h2 className="font-display text-2xl font-bold uppercase tracking-wide">{title}</h2>
        {aside}
      </div>
      {children}
    </section>
  );
}

export default async function PlayerPage({ params }: PageProps<"/players/[id]">) {
  const p = await load((await params).id);
  if (!p) notFound();
  const [versions, similar, reviews, others, keys] = await Promise.all([getVersionHistory(p.id), getSimilar(p), getReviews(p.id), getOtherCards(p), versionKeys()]);
  const gk = p.pos === "GK";
  const stats = p.stats as Record<string, number>;
  const cardKeys: StatKey[] = gk ? ["spe", "acc", "gkr", "str", "con", "pas", "gkh", "tac"] : [...OUTFIELD_STATS];
  const display = Object.fromEntries(cardKeys.map((k) => [k, statValue(stats[k])])) as Record<StatKey, number>;
  const tone = p.card_type === "normal" ? null : CARD_TYPES[p.card_type]?.tone;
  const crest = crestUrl(p.club?.id);
  const facts: [string, React.ReactNode][] = [
    ["Position", <span key="p" className="flex items-center gap-2"><PositionBadge pos={p.pos} />{POSITION_NAMES[p.pos]}{p.sec_pos ? <span className="text-ink-3"> · also {p.sec_pos.replaceAll(",", ", ")}</span> : null}</span>],
    ["Club", p.club ? <Link key="c" href={`/clubs/${p.club.slug}`} className={factLink}>{p.team_name}</Link> : p.team_name ?? "–"],
    ["Nation", <span key="n" className="flex items-center gap-2"><Flag code={p.flag_code} country={p.country} decorative />{p.country && p.has_nation_page ? <Link href={`/nations/${slugify(p.country)}`} className={factLink}>{p.country}</Link> : p.country ?? "–"}</span>],
    ["Age", age(p) ? `${age(p)}${p.birth_day && p.birth_month ? ` (born ${p.birth_day}/${p.birth_month}/${p.birth_year})` : ""}` : "–"],
    ["Height · weight", `${p.height ?? "–"} cm · ${p.weight ?? "–"} kg`],
    ["Preferred foot", p.foot ?? "–"],
    ["Card", `${cardTypeLabel(p.card_type)} · ${p.year}`],
    ["Transfer market", p.on_market ? "Can be signed" : "Not on the market"],
  ];
  const former = (p.past_teams ?? []).filter((t) => t !== p.team_name);
  if (former.length) facts.splice(2, 0, ["Also played for", former.join(", ")]);
  if (p.dynamic_level) facts.push(["Dynamic level", String(p.dynamic_level)]);
  if (p.retired) facts.push(["Status", "Removed from the current game"]);

  return (
    <div className="mx-auto max-w-[1280px] px-4 py-6 lg:px-6">
      <JsonLd data={{ "@context": "https://schema.org", "@type": "BreadcrumbList", itemListElement: [{ "@type": "ListItem", position: 1, name: "Players", item: `${SITE_URL}/players` }, { "@type": "ListItem", position: 2, name: p.display_name, item: `${SITE_URL}/players/${p.id}` }] }} />
      <RecordRecent player={{ id: p.id, name: p.display_name, pos: p.pos, ovr: p.final_ovr }} />
      <nav aria-label="Breadcrumb" className="mb-4 flex items-center gap-1 text-sm text-ink-3">
        <Link href="/players" className="pointer-coarse:inline-flex pointer-coarse:min-h-11 pointer-coarse:items-center hover:text-ink">Players</Link>
        <ChevronRight className="size-3.5" />
        <span className="text-ink-2">{p.display_name}</span>
      </nav>

      <div className="grid gap-6 lg:grid-cols-[minmax(0,420px)_1fr]">
        <div
          className="relative overflow-hidden rounded-2xl border border-line"
          style={{ background: tone ? `linear-gradient(155deg, ${tone} 0%, color-mix(in oklab, ${tone} 30%, var(--bg)) 75%)` : "linear-gradient(155deg, var(--raised), var(--bg-sunk))" }}
        >
          <PlayerPhoto id={p.id} name={p.display_name} priority className="absolute bottom-0 right-0 h-[88%] w-[72%] object-contain object-bottom" />
          <div className="relative flex min-h-[340px] flex-col p-5">
            <div className="flex items-start gap-3">
              <div>
                <p className={cn("font-display text-[88px] font-bold leading-[0.85] tabular", tone ? "text-white" : "text-ink")}>{p.final_ovr}</p>
                <p className={cn("mt-1 text-sm font-semibold tabular", tone ? "text-white/80" : "text-ink-2")}>{fmtOvr(p.ovr_exact)} exact</p>
              </div>
            </div>
            <div className="mt-3 flex flex-col items-start gap-2">
              <PositionBadge pos={p.pos} className={cn("h-7 min-w-12 text-lg", tone && "border-white/60 text-white")} />
              <Flag code={p.flag_code} country={p.country} className="h-4 w-6" />
              {crest && (
                <Image src={crest} alt={p.team_name ?? ""} width={32} height={32} className="size-8 object-contain" loading="lazy" />
              )}
            </div>
            <div className="mt-auto max-w-[60%] pt-6">
              <h1 className={cn("font-display text-4xl font-bold uppercase leading-none tracking-wide", tone && "text-white")}>{p.display_name}</h1>
              <div className="mt-2"><CardTypeBadge type={p.card_type} /></div>
            </div>
          </div>
        </div>

        <div className="flex flex-col gap-5">
          <dl className="grid grid-cols-1 gap-x-8 sm:grid-cols-2">
            {facts.map(([k, v]) => (
              <div key={k} className="flex items-center justify-between gap-3 border-b border-line py-2.5 text-[15px]">
                <dt className="text-ink-3">{k}</dt>
                <dd className="text-right font-medium">{v}</dd>
              </div>
            ))}
          </dl>
          <div className="flex flex-wrap gap-2">
            <Link href={`/squad-builder?add=${p.id}`} className="flex h-11 items-center gap-2 rounded-lg bg-accent px-4 font-semibold text-accent-ink">
              <Shirt className="size-4" /> Add to squad
            </Link>
            <Link href={`/compare?ids=${p.id}${similar[0] ? `,${similar[0].id}` : ""}`} className="flex h-11 items-center gap-2 rounded-lg border border-line-strong px-4 font-semibold hover:bg-hover">
              <ArrowLeftRight className="size-4" /> Compare
            </Link>
            <FavouriteButton id={p.id} name={p.display_name} />
            <a href="#upgrade" className="flex h-11 items-center rounded-lg border border-line px-4 font-semibold text-ink-2 hover:bg-hover hover:text-ink">Upgrade</a>
            <a href="#reviews" className="flex h-11 items-center rounded-lg border border-line px-4 font-semibold text-ink-2 hover:bg-hover hover:text-ink">Reviews{reviews.count ? ` (${reviews.count})` : ""}</a>
          </div>
        </div>
      </div>

      <Section title="Attributes">
        <div className="grid items-center gap-6 rounded-xl border border-line bg-panel p-5 md:grid-cols-[1fr_300px]">
          <div className="grid gap-x-10 gap-y-3 sm:grid-cols-2">
            {cardKeys.map((k) => (
              <StatBar key={k} label={STAT_LABELS[k].short} value={display[k]} />
            ))}
            <p className="col-span-full mt-1 text-sm text-ink-3">
              Stat total {p.total_stat ? (p.total_stat / 10).toFixed(1) : "–"}
              {gk && <> · goalkeeper overall is driven almost entirely by reactions and handling</>}
            </p>
          </div>
          <div className="flex justify-center">
            <StatRadar keys={cardKeys} series={[{ values: display, color: "var(--accent)", label: p.display_name }]} />
          </div>
        </div>
      </Section>

      <Section id="upgrade" title="Upgrade" aside={<Link href={`/upgrade?p=${p.id}`} className="pointer-coarse:inline-flex pointer-coarse:min-h-11 pointer-coarse:items-center text-sm text-ink-3 hover:text-ink">{canDevelop(p.card_type) ? "Get a coach plan" : "Open full screen"}</Link>}>
        <UpgradeLab key={p.id} pos={p.pos} stats={p.stats} cardType={p.card_type} fromUrl />
      </Section>

      {versions.length > 0 && (
        <Section title="Across game versions">
          <div className="overflow-hidden rounded-xl border border-line bg-panel">
            {versions.length > 1 && (
              <div className="border-b border-line px-4 pt-4">
                <OvrHistory versions={versions} />
              </div>
            )}
            <ScrollTable label="Version history">
              <table className="w-full min-w-[640px] text-sm">
                <thead className="text-[12px] uppercase tracking-wider text-ink-3">
                  <tr className="border-b border-line">
                    <th scope="col" className="px-4 py-2 text-left font-semibold">Version</th>
                    <th scope="col" className="px-2 py-2 font-semibold">OVR</th>
                    <th scope="col" className="px-2 py-2 font-semibold">Pos</th>
                    {cardKeys.map((k) => (
                      <th key={k} scope="col" className="px-2 py-2 font-semibold">{STAT_LABELS[k].short}</th>
                    ))}
                    <th scope="col" className="px-4 py-2 text-left font-semibold">Club</th>
                  </tr>
                </thead>
                <tbody>
                  {versions.map((v) => {
                    const from = versions.find((x) => x.version_key === baselineOf(v.version_key, keys));
                    const moved = new Map(diffStats(v.pos ?? p.pos, from?.stats, v.stats).map((s) => [s.key, s.to - s.from]));
                    return (
                    <tr key={v.version_key} className="border-b border-line last:border-b-0">
                      <td className="px-4 py-2 font-medium">{v.label}</td>
                      <td className="px-2 py-2 text-center">{v.final_ovr != null ? <Rating value={v.final_ovr} size="sm" /> : "–"}</td>
                      <td className="px-2 py-2 text-center">{v.pos ? <PositionBadge pos={v.pos} /> : "–"}</td>
                      {cardKeys.map((k) => {
                        const raw = versionStat(v.stats, k);
                        const by = moved.get(k);
                        return (
                          <td key={k} className="px-2 py-2 text-center align-top tabular text-ink-2">
                            {raw != null ? Math.round(statValue(raw)) : "–"}
                            {by != null && <span className={cn("block text-[12px] font-semibold leading-tight", shiftTone(by))}>{signedShift(by)}</span>}
                          </td>
                        );
                      })}
                      <td className="px-4 py-2 text-ink-2">{v.team_name ?? "–"}</td>
                    </tr>
                    );
                  })}
                </tbody>
              </table>
            </ScrollTable>
          </div>
          <p className="mt-2 text-sm text-ink-3">Coloured numbers show the change since the last complete snapshot. Partial snapshots aren&apos;t compared.</p>
        </Section>
      )}

      {others.length > 0 && (
        <Section title={`Other ${p.display_name} cards`}>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
            {others.map((s) => (
              <PlayerCard key={s.id} p={s} />
            ))}
          </div>
        </Section>
      )}

      {similar.length > 0 && (
        <Section title="Similar players" aside={<Link href={`/players?pos=${p.pos}&ovrMin=${p.final_ovr - 4}&ovrMax=${p.final_ovr + 2}`} className="pointer-coarse:inline-flex pointer-coarse:min-h-11 pointer-coarse:items-center text-sm text-ink-3 hover:text-ink">See more {p.pos}s</Link>}>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
            {similar.map((s) => (
              <PlayerCard key={s.id} p={s} />
            ))}
          </div>
        </Section>
      )}

      <Section id="reviews" title="Reviews">
        <Reviews playerId={p.id} initial={reviews} />
      </Section>
    </div>
  );
}
