import type { Metadata } from "next";
import Link from "next/link";
import { listVersions, type VersionSummary } from "@/lib/server/versions";
import { nf } from "@/lib/utils";

/** Card data changes weekly. The page is served from the edge and rebuilt in the background at most once an hour. */
export const revalidate = 3600;

export const metadata: Metadata = {
  alternates: { canonical: "/versions" },
  title: "Game versions",
  description: "Every recorded Dream League Soccer roster version, newest first, with card counts and the overall changes between them.",
};

const gameName = (g: string) => g.replace(/^dls(\d+)$/i, "DLS $1");
const dateFmt = new Intl.DateTimeFormat("en-AU", { day: "numeric", month: "long", year: "numeric", timeZone: "Australia/Sydney" });

function Stat({ label, value, tone }: { label: string; value: number; tone?: string }) {
  return (
    <div>
      <dt className="text-sm text-ink-3">{label}</dt>
      <dd className={`font-display text-2xl font-bold tabular ${tone ?? "text-ink"}`}>{nf.format(value)}</dd>
    </div>
  );
}

function VersionEntry({ v }: { v: VersionSummary }) {
  const hasChanges = v.upgrades + v.downgrades > 0;
  return (
    <article className="border-t border-line py-8 first:border-t-0 first:pt-0">
      <h2 className="font-display text-3xl font-bold uppercase tracking-wide">
        <Link href={`/versions/${v.key}`} className="hover:text-accent">
          {v.label}
        </Link>
      </h2>
      <p className="mt-1 text-sm text-ink-3">
        {gameName(v.game)}
        {v.gameBuild ? ` · build ${v.gameBuild}` : ""}
        {v.capturedAt ? ` · captured ${dateFmt.format(new Date(v.capturedAt))}` : " · capture date not recorded"}
      </p>
      {v.note ? <p className="mt-3 max-w-[68ch] leading-relaxed text-ink-2">{v.note}</p> : null}
      <dl className="mt-5 grid grid-cols-2 gap-x-6 gap-y-4 sm:grid-cols-4">
        <Stat label="Players" value={v.players} />
        <Stat label="New cards" value={v.newCards} />
        <Stat label="Upgrades" value={v.upgrades} tone="text-great" />
        <Stat label="Downgrades" value={v.downgrades} tone="text-low" />
      </dl>
      <p className="mt-4 text-sm">
        {hasChanges ? (
          <Link href={`/versions/${v.key}`} className="font-semibold text-accent underline-offset-4 hover:underline">
            See the biggest changes
          </Link>
        ) : (
          <span className="text-ink-3">No overall changes recorded for this version.</span>
        )}
      </p>
    </article>
  );
}

export default async function VersionsPage() {
  const versions = await listVersions();
  return (
    <div className="mx-auto max-w-[1440px] px-4 py-6 lg:px-6">
      <header className="mb-8 max-w-[68ch]">
        <h1 className="font-display text-4xl font-bold uppercase tracking-wide">Game versions</h1>
        <p className="mt-2 leading-relaxed text-ink-2">
          A record of each roster snapshot, newest first. Counts are the cards in that snapshot, including any removed since. Open a version to see its biggest overall
          upgrades and downgrades and the cards it added.
        </p>
      </header>
      {versions.length === 0 ? (
        <p className="rounded-xl border border-dashed border-line-strong bg-panel px-6 py-16 text-center text-ink-2">
          No versions have been recorded yet.
        </p>
      ) : (
        <div className="max-w-[760px]">
          {versions.map((v) => (
            <VersionEntry key={v.key} v={v} />
          ))}
        </div>
      )}
    </div>
  );
}
