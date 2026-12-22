"use client";
import { Check, Link2, Minus, Plus, RotateCcw } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { DEV_COEFFICIENTS, DEV_POINTS_TOTAL, STAT_LABELS, ratingBand, upgradeableStats, type StatKey, type Stats } from "@/lib/dls/stats";
import { buildOvr, canDevelop, decodeBuild, efficiencyOrder, encodeBuild, fillStats, pointsSpent, potentialOvr, setStat, toDisplay } from "@/lib/dls/upgrade";
import { cn, floorOvr } from "@/lib/utils";

const FIT: StatKey[] = ["spe", "acc", "sta", "str"];
const TECH: StatKey[] = ["con", "pas", "sho", "tac"];

export function UpgradeLab({ pos, stats, cardType, initial, fromUrl }: { pos: string; stats: Stats; cardType: string; initial?: string | null; /** Reads ?build= in the browser, so the page around it can be cached. */ fromUrl?: boolean }) {
  const gk = pos === "GK";
  const keys = useMemo(() => upgradeableStats(pos), [pos]);
  const base = useMemo(() => toDisplay(stats, keys), [stats, keys]);
  const locked = !canDevelop(cardType);
  const [cur, setCur] = useState(() => (initial && !locked ? decodeBuild(initial, keys, base) : null) ?? base);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    const build = fromUrl && !locked ? new URLSearchParams(window.location.search).get("build") : null;
    const shared = build ? decodeBuild(build, keys, base) : null;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- the address is only known in the browser
    if (shared) setCur(shared);
  }, [fromUrl, locked, keys, base]);

  const spent = pointsSpent(base, cur);
  const left = Math.max(0, DEV_POINTS_TOTAL - spent);
  const baseOvr = floorOvr(buildOvr(pos, stats, base));
  const nowOvr = floorOvr(buildOvr(pos, stats, cur));
  const potential = useMemo(() => floorOvr(potentialOvr(pos, stats, keys)), [pos, stats, keys]);
  const pct = Math.min(100, (spent / DEV_POINTS_TOTAL) * 100);

  const bump = (k: StatKey, d: number) => setCur((c) => setStat(base, c, k, (c[k] ?? 0) + d));
  const share = async () => {
    const u = new URL(window.location.href);
    u.searchParams.set("build", encodeBuild(cur, keys));
    u.hash = "upgrade";
    try {
      await navigator.clipboard.writeText(u.toString());
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {}
  };

  return (
    <div className="rounded-xl border border-line bg-panel">
      <div className="flex flex-wrap items-center gap-x-8 gap-y-3 border-b border-line p-4">
        <div>
          <p className="text-xs font-semibold uppercase tracking-wider text-ink-3">Overall</p>
          <p className="flex items-baseline gap-2 font-display tabular">
            <span className={cn("text-4xl font-bold", `band-${ratingBand(Math.floor(nowOvr))}`)}>{nowOvr.toFixed(1)}</span>
            {nowOvr - baseOvr > 0.05 && <span className="text-lg font-semibold text-great">+{(nowOvr - baseOvr).toFixed(1)}</span>}
          </p>
        </div>
        <div className="min-w-52 flex-1">
          <div className="mb-1.5 flex justify-between text-sm">
            <span className="font-semibold">Development {pct.toFixed(0)}%</span>
            <span className="tabular text-ink-2">{left.toFixed(1)} of {DEV_POINTS_TOTAL} points left</span>
          </div>
          <div className="h-2 overflow-hidden rounded-full bg-line" role="meter" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(pct)} aria-label="Development used">
            <div className="h-full rounded-full bg-accent transition-[width] duration-200 ease-out-expo" style={{ width: `${pct}%` }} />
          </div>
          <p className="mt-1.5 text-xs text-ink-3">
            Fully developed ceiling: <span className="font-semibold tabular text-ink-2">{locked ? baseOvr.toFixed(1) : potential.toFixed(1)}</span>. Every point buys roughly 0.1 OVR whichever stat it goes into, so build for how you play.
          </p>
        </div>
      </div>

      {locked ? (
        <p className="p-4 text-sm text-ink-2">Special cards arrive fully developed, so there is nothing left to train on this one.</p>
      ) : (
        <>
          <div className="flex flex-wrap gap-2 border-b border-line px-4 py-3">
            {!gk && (
              <>
                <button onClick={() => setCur((c) => fillStats(base, c, FIT))} className="h-8 rounded-md border border-line px-3 text-[13px] font-semibold text-ink-2 hover:border-line-strong hover:text-ink">Max fitness</button>
                <button onClick={() => setCur((c) => fillStats(base, c, TECH))} className="h-8 rounded-md border border-line px-3 text-[13px] font-semibold text-ink-2 hover:border-line-strong hover:text-ink">Max technical</button>
              </>
            )}
            <button onClick={() => setCur(fillStats(base, base, efficiencyOrder(keys, gk)))} className="h-8 rounded-md border border-line px-3 text-[13px] font-semibold text-ink-2 hover:border-line-strong hover:text-ink">Max overall</button>
            <button onClick={() => setCur(base)} className="flex h-8 items-center gap-1.5 rounded-md px-3 text-[13px] font-semibold text-ink-3 hover:text-ink"><RotateCcw className="size-3.5" /> Reset</button>
            <button onClick={share} className="ml-auto flex h-8 items-center gap-1.5 rounded-md bg-accent px-3 text-[13px] font-semibold text-accent-ink">
              {copied ? <Check className="size-3.5" /> : <Link2 className="size-3.5" />} {copied ? "Link copied" : "Copy build link"}
            </button>
          </div>
          <ul className="divide-y divide-line">
            {keys.map((k) => {
              const b = base[k] ?? 0;
              const v = cur[k] ?? 0;
              const cost = (v - b) * DEV_COEFFICIENTS[k];
              return (
                <li key={k} className="grid grid-cols-[3.5rem_1fr_auto] items-center gap-3 px-4 py-2.5 sm:grid-cols-[3.5rem_4.5rem_1fr_auto]">
                  <span>
                    <span className="block text-sm font-bold">{STAT_LABELS[k].short}</span>
                    <span className="block text-[11px] text-ink-3">×{DEV_COEFFICIENTS[k]}</span>
                  </span>
                  <span className="hidden font-display tabular sm:block">
                    <span className={cn("text-2xl font-semibold", `band-${ratingBand(v)}`)}>{v.toFixed(1)}</span>
                    {v > b && <span className="ml-1 text-xs font-semibold text-great">+{(v - b).toFixed(1)}</span>}
                  </span>
                  <span className="flex min-w-0 flex-col gap-1">
                    <input
                      type="range"
                      min={b}
                      max={100}
                      step={0.1}
                      value={v}
                      onChange={(e) => setCur((c) => setStat(base, c, k, Number(e.target.value)))}
                      aria-label={`${STAT_LABELS[k].long}, base ${b}`}
                      className="w-full accent-[var(--accent)]"
                    />
                    <span className="flex justify-between text-[11px] tabular text-ink-3">
                      <span>base {b.toFixed(1)}</span>
                      <span className="sm:hidden font-semibold text-ink">{v.toFixed(1)}</span>
                      <span>{cost > 0 ? `${cost.toFixed(1)} pts` : "–"}</span>
                    </span>
                  </span>
                  <span className="flex gap-1">
                    <button onClick={() => bump(k, -1)} disabled={v <= b} aria-label={`Lower ${STAT_LABELS[k].long}`} className="grid size-8 place-items-center rounded-md border border-line text-ink-2 hover:border-line-strong disabled:opacity-35">
                      <Minus className="size-3.5" />
                    </button>
                    <button onClick={() => bump(k, 1)} disabled={v >= 100 || left < DEV_COEFFICIENTS[k] * 0.1} aria-label={`Raise ${STAT_LABELS[k].long}`} className="grid size-8 place-items-center rounded-md border border-line text-ink-2 hover:border-line-strong disabled:opacity-35">
                      <Plus className="size-3.5" />
                    </button>
                  </span>
                </li>
              );
            })}
          </ul>
        </>
      )}
    </div>
  );
}
