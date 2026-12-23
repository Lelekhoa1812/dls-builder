"use client";
import { Check, ChevronDown, Link2, Pin, RotateCcw, X } from "lucide-react";
import { useState } from "react";
import { COACH_LABELS, COACH_STATS, rolesFor, type Coach, type Goal, type Path, type PathVerdict, type Plan } from "@/lib/dls/coach";
import { STAT_LABELS, ratingBand, type StatKey } from "@/lib/dls/stats";
import type { Build } from "@/lib/dls/upgrade";
import { cn } from "@/lib/utils";

const COACH_DOT: Record<Coach, string> = { physical: "bg-pos-def", technical: "bg-pos-mid", goalkeeping: "bg-pos-gk" };
const PATH_LABEL: Record<Path, string> = { auto: "Best mix", physical: "Physical", technical: "Technical" };

export type Pinned = { plan: Plan; label: string };

const chip = (on: boolean) =>
  cn("min-h-10 rounded-lg border px-3 text-sm font-semibold transition-colors", on ? "border-accent bg-accent-soft text-ink" : "border-line text-ink-2 hover:border-line-strong hover:text-ink");

/** A number field that lets the user type freely and commits when they leave it or press Enter. */
function StatField({ value, onCommit, label, placeholder }: { value: number | undefined; onCommit: (v: number | undefined) => void; label: string; placeholder?: string }) {
  const [draft, setDraft] = useState<string | null>(null);
  // A slip such as 939 for 93.9 must not quietly become 100.
  const invalid = !!draft && !(Number(draft) >= 0 && Number(draft) <= 100);
  const commit = () => {
    if (draft === null || invalid) return;
    const n = Number(draft);
    onCommit(draft.trim() === "" || !Number.isFinite(n) ? undefined : n);
    setDraft(null);
  };
  return (
    <input
      type="number"
      inputMode="decimal"
      step={0.1}
      min={0}
      max={100}
      value={draft ?? value ?? ""}
      placeholder={placeholder}
      aria-label={label}
      aria-invalid={invalid || undefined}
      title={invalid ? "Enter a value from 0 to 100" : undefined}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={commit}
      onKeyDown={(e) => e.key === "Enter" && commit()}
      className="h-10 w-full min-w-0 rounded-lg border border-line bg-sunk px-2 text-base tabular placeholder:text-ink-3 hover:border-line-strong focus:border-accent aria-invalid:border-fair"
    />
  );
}

/** Both single-coach routes for the same style, so the choice is made on what each would really do. */
function Versus({ verdict, path, onPick }: { verdict: PathVerdict; path: Path; onPick: (p: Path) => void }) {
  return (
    <section aria-labelledby="vs-h" className="rounded-xl border border-line bg-panel p-4">
      <h2 id="vs-h" className="font-display text-lg font-bold uppercase tracking-wide">Physical or Technical?</h2>
      <p className="mt-1 text-sm text-ink-2">
        {verdict.pick && <strong className="font-semibold text-ink">Go {COACH_LABELS[verdict.pick].name}. </strong>}
        {verdict.why}
      </p>
      <div className="mt-3 grid grid-cols-2 gap-2">
        {verdict.sides.map(({ path: p, plan, useful, spare, full }) => (
          <div key={p} className={cn("flex min-w-0 flex-col rounded-lg border p-3", verdict.pick === p ? "border-accent bg-accent-soft" : "border-line")}>
            <h3 className="flex items-center gap-1.5 text-sm font-semibold">
              <span aria-hidden className={cn("size-2 shrink-0 rounded-full", COACH_DOT[p])} />
              {COACH_LABELS[p].name}
            </h3>
            <p className={cn("mt-1 font-display text-3xl font-bold tabular", `band-${ratingBand(Math.floor(plan.ovr))}`)}>{plan.ovr.toFixed(1)}</p>
            <p className="text-xs text-ink-3">{useful} of 4 stats suit this style</p>
            <ul className="mt-2 space-y-0.5 text-xs tabular">
              {plan.steps.slice(0, 4).map((s) => (
                <li key={s.stat} className="flex justify-between gap-2">
                  <span className="truncate text-ink-2">{STAT_LABELS[s.stat].long}</span>
                  <span className="font-semibold text-great">+{s.gain.toFixed(1)}</span>
                </li>
              ))}
            </ul>
            {spare > 1 && <p className="mt-1 text-xs text-fair">{spare.toFixed(0)} points spare. {full.toFixed(1)} if spent on its other stats.</p>}
            <div className="mt-auto pt-2">
              <button type="button" aria-pressed={path === p} aria-label={`Use ${COACH_LABELS[p].name} coaches`} onClick={() => onPick(p)} className={cn(chip(path === p), "w-full")}>
                {path === p ? "In your plan" : "Use this"}
              </button>
            </div>
          </div>
        ))}
      </div>
      <p className="mt-2 text-xs text-ink-3">Mixing both coaches reaches {verdict.mixOvr.toFixed(1)}.</p>
    </section>
  );
}

export function CoachPlanner({
  pos,
  keys,
  goal,
  plan,
  versus,
  pinned,
  onGoal,
  onNow,
  onReached,
  onPin,
  onShare,
  copied,
  onSliders,
}: {
  pos: string;
  keys: StatKey[];
  goal: Goal;
  plan: Plan;
  versus: PathVerdict | null;
  pinned: Pinned | null;
  onGoal: (g: Goal) => void;
  onNow: (now: Build) => void;
  onReached: (now: Build, stat: string) => void;
  onPin: (p: Pinned | null) => void;
  onShare: () => void;
  copied: boolean;
  onSliders: () => void;
}) {
  const gk = pos === "GK";
  const trained = keys.filter((k) => plan.now[k]! > plan.base[k]! + 0.05);
  const hasTargets = Object.keys(goal.targets).length > 0 || !!goal.targetOvr;
  const [targetsOpen, setTargetsOpen] = useState(hasTargets);
  const [nowOpen, setNowOpen] = useState(trained.length > 0);
  const log = (k: StatKey, v: number | undefined) => onNow({ ...plan.now, [k]: v ?? plan.base[k] });
  const setTarget = (k: StatKey, v: number | undefined) => {
    const targets = { ...goal.targets };
    if (v === undefined) delete targets[k];
    else targets[k] = v;
    onGoal({ ...goal, targets });
  };
  const gain = plan.ovr - plan.ovrNow;

  return (
    <div className="space-y-4">
      <section aria-labelledby="goal-h" className="rounded-xl border border-line bg-panel p-4">
        <h2 id="goal-h" className="font-display text-lg font-bold uppercase tracking-wide">What should this card be?</h2>
        <div role="group" aria-label="Playing style" className="mt-3 flex flex-wrap gap-2">
          {rolesFor(pos).map((r) => (
            <button key={r.id} type="button" aria-pressed={plan.role.id === r.id} onClick={() => onGoal({ ...goal, role: r.id })} className={chip(plan.role.id === r.id)}>
              {r.label}
            </button>
          ))}
        </div>
        <p className="mt-2 text-sm text-ink-3">{plan.role.blurb}</p>

        {!gk && (
          <div className="mt-3 flex flex-wrap items-center gap-2">
            <span className="text-sm font-semibold text-ink-2" id="path-h">Coaches to use</span>
            <div role="group" aria-labelledby="path-h" className="flex flex-wrap gap-2">
              {(["auto", "physical", "technical"] as const).map((p) => (
                <button key={p} type="button" aria-pressed={plan.path === p} onClick={() => onGoal({ ...goal, path: p })} className={chip(plan.path === p)}>
                  {PATH_LABEL[p]}
                </button>
              ))}
            </div>
          </div>
        )}

        <button type="button" aria-expanded={targetsOpen} onClick={() => setTargetsOpen((v) => !v)} className="mt-2 flex min-h-11 items-center gap-1.5 text-sm font-semibold text-accent">
          <ChevronDown className={cn("size-4 transition-transform", targetsOpen && "rotate-180")} /> Targets I want to hit
        </button>
        {targetsOpen && (
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            {keys.map((k) => (
              <label key={k} className="text-xs font-semibold text-ink-3">
                {STAT_LABELS[k].long}
                <span className="mt-1 block">
                  <StatField value={goal.targets[k]} placeholder={`now ${plan.now[k]!.toFixed(1)}`} label={`Target ${STAT_LABELS[k].long}`} onCommit={(v) => setTarget(k, v)} />
                </span>
              </label>
            ))}
            <label className="text-xs font-semibold text-ink-3">
              Overall
              <span className="mt-1 block">
                <StatField value={goal.targetOvr ?? undefined} placeholder={`now ${plan.ovrNow.toFixed(1)}`} label="Target overall" onCommit={(v) => onGoal({ ...goal, targetOvr: v ?? null })} />
              </span>
            </label>
          </div>
        )}
      </section>

      {versus && <Versus verdict={versus} path={plan.path} onPick={(path) => onGoal({ ...goal, path })} />}

      <section aria-labelledby="plan-h" className="rounded-xl border border-line bg-panel">
        <div className="border-b border-line p-4">
          <h2 id="plan-h" className="sr-only">The plan</h2>
          <div className="flex flex-wrap items-end justify-between gap-3">
            <p className="flex items-baseline gap-2 font-display tabular">
              <span className="text-2xl font-semibold text-ink-3">{plan.ovrNow.toFixed(1)}</span>
              <span aria-label="to" className="text-ink-3">→</span>
              <span className={cn("text-5xl font-bold", `band-${ratingBand(Math.floor(plan.ovr))}`)}>{plan.ovr.toFixed(1)}</span>
              {gain > 0.05 && <span className="text-lg font-semibold text-great">+{gain.toFixed(1)}</span>}
            </p>
            <p className="text-sm tabular text-ink-2">{plan.left.toFixed(1)} of 100 points to spend</p>
          </div>
          {plan.coaches.length > 0 && (
            <>
              <div aria-hidden className="mt-3 flex h-2 gap-0.5 overflow-hidden rounded-full bg-line">
                {plan.coaches.map((c) => (
                  <span key={c.coach} className={COACH_DOT[c.coach]} style={{ width: `${c.share * 100}%` }} />
                ))}
              </div>
              <ul className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-sm">
                {plan.coaches.map((c) => (
                  <li key={c.coach} className="flex items-center gap-1.5">
                    <span aria-hidden className={cn("size-2 rounded-full", COACH_DOT[c.coach])} />
                    <span className="font-semibold">{COACH_LABELS[c.coach].inGame}es</span>
                    <span className="tabular text-ink-3">{Math.round(c.share * 100)}%</span>
                  </li>
                ))}
              </ul>
            </>
          )}
          {plan.targetOvrReached === false && (
            <p className="mt-2 text-sm text-fair">
              {goal.targetOvr! > plan.ovrMax
                ? `${goal.targetOvr} overall is out of reach: this card tops out at ${plan.ovrMax.toFixed(1)}.`
                : `This plan stops at ${plan.ovr.toFixed(1)}, short of ${goal.targetOvr}. Clear a target or switch to Best mix.`}
            </p>
          )}
          {plan.unmet.map((u) => (
            <p key={u.stat} className="mt-2 text-sm text-fair">{STAT_LABELS[u.stat].long} {u.wanted} does not fit; it reaches {u.reached.toFixed(1)}. {u.why}</p>
          ))}
          {plan.notes.map((n) => (
            <p key={n} className="mt-2 text-sm text-fair">{n}</p>
          ))}
        </div>

        {plan.steps.length === 0 ? (
          <p className="p-4 text-sm text-ink-2">{plan.left < 1 ? "This card has used all its development points." : "Nothing to train with these settings."}</p>
        ) : (
          <>
            <ol className="divide-y divide-line">
              {plan.steps.map((s) => (
                <li key={s.stat} className="flex items-center gap-3 px-4 py-2.5">
                  <span aria-hidden className={cn("size-2 shrink-0 rounded-full", COACH_DOT[s.coach])} />
                  <span className="min-w-0 flex-1">
                    <span className="block text-sm font-semibold">{STAT_LABELS[s.stat].long}</span>
                    <span className="block text-xs text-ink-3">{COACH_LABELS[s.coach].inGame}</span>
                  </span>
                  <span className="text-right font-display tabular">
                    <span className="text-ink-3">{s.from.toFixed(1)} → </span>
                    <span className={cn("text-xl font-bold", `band-${ratingBand(s.to)}`)}>{s.to.toFixed(1)}</span>
                    <span className="block text-xs font-semibold text-great">+{s.gain.toFixed(1)}</span>
                  </span>
                  <button type="button" onClick={() => onReached({ ...plan.now, [s.stat]: s.to }, STAT_LABELS[s.stat].long)} aria-label={`Mark ${STAT_LABELS[s.stat].long} as reached`} title="Mark as reached" className="grid size-11 shrink-0 place-items-center rounded-lg border border-line text-ink-3 hover:border-accent hover:text-accent">
                    <Check className="size-4" />
                  </button>
                </li>
              ))}
            </ol>
            <p className="border-t border-line px-4 py-2.5 text-xs text-ink-3">
              Coaches pick the stat for you, so treat these as targets. After each session, enter what you got below and the plan adjusts.
            </p>
          </>
        )}

        <div className="border-t border-line px-4 py-1.5">
          <button type="button" aria-expanded={nowOpen} onClick={() => setNowOpen((v) => !v)} className="flex min-h-11 w-full items-center gap-1.5 text-sm font-semibold text-accent">
            <ChevronDown className={cn("size-4 transition-transform", nowOpen && "rotate-180")} />
            My card in the game now
            <span className="ml-auto font-normal text-ink-3">{trained.length ? `${trained.length} ${trained.length === 1 ? "stat" : "stats"} trained` : "Already part-upgraded?"}</span>
          </button>
          {nowOpen && (
            <div className="pb-3">
              <p className="mb-2 text-xs text-ink-3">Type the stats your card shows. Untouched ones stay at the card&apos;s base.</p>
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                {keys.map((k) => (
                  <label key={k} className="text-xs font-semibold text-ink-3">
                    {STAT_LABELS[k].long} <span className="font-normal tabular">base {plan.base[k]!.toFixed(1)}</span>
                    <span className="mt-1 block">
                      <StatField value={plan.now[k]} label={`${STAT_LABELS[k].long} now`} onCommit={(v) => log(k, v)} />
                    </span>
                  </label>
                ))}
              </div>
              {trained.length > 0 && (
                <button type="button" onClick={() => onNow(plan.base)} className="mt-2 flex min-h-10 items-center gap-1.5 text-sm font-semibold text-ink-3 hover:text-ink">
                  <RotateCcw className="size-3.5" /> Back to the base card
                </button>
              )}
            </div>
          )}
        </div>

        <div className="flex flex-wrap gap-2 border-t border-line p-3">
          <button
            type="button"
            onClick={() => onPin({ plan, label: `${plan.role.label}${gk ? "" : ` · ${PATH_LABEL[plan.path]}`}` })}
            className="flex min-h-10 items-center gap-1.5 rounded-lg border border-line px-3 text-sm font-semibold text-ink-2 hover:border-line-strong hover:text-ink"
          >
            <Pin className="size-4" /> {pinned ? "Replace pinned plan" : "Pin to compare"}
          </button>
          <button type="button" onClick={onSliders} className="min-h-10 rounded-lg border border-line px-3 text-sm font-semibold text-ink-2 hover:border-line-strong hover:text-ink">
            Fine-tune with sliders
          </button>
          <button type="button" onClick={onShare} className="ml-auto flex min-h-10 items-center gap-1.5 rounded-lg bg-accent px-3 text-sm font-semibold text-accent-ink">
            {copied ? <Check className="size-4" /> : <Link2 className="size-4" />} {copied ? "Link copied" : "Share plan"}
          </button>
        </div>
      </section>

      {pinned && (
        <section aria-labelledby="cmp-h" className="rounded-xl border border-line bg-panel">
          <div className="flex items-center justify-between border-b border-line pl-4 pr-1">
            <h2 id="cmp-h" className="font-display text-lg font-bold uppercase tracking-wide">Compare</h2>
            <button type="button" onClick={() => onPin(null)} aria-label="Remove pinned plan" className="grid size-11 place-items-center rounded-md text-ink-3 hover:bg-hover hover:text-ink">
              <X className="size-4" />
            </button>
          </div>
          <table className="w-full text-sm tabular">
            <thead>
              <tr className="text-xs text-ink-3">
                <th scope="col" className="px-4 py-2 text-left font-semibold">Stat</th>
                <th scope="col" className="px-2 py-2 text-right font-semibold">{pinned.label}</th>
                <th scope="col" className="px-4 py-2 text-right font-semibold">This plan</th>
              </tr>
            </thead>
            <tbody>
              {keys.map((k) => {
                const a = pinned.plan.build[k]!;
                const b = plan.build[k]!;
                return (
                  <tr key={k} className="border-t border-line">
                    <th scope="row" className="px-4 py-1.5 text-left font-medium text-ink-2">{STAT_LABELS[k].long}</th>
                    <td className={cn("px-2 py-1.5 text-right", a > b && "font-bold text-great")}>{a.toFixed(1)}</td>
                    <td className={cn("px-4 py-1.5 text-right", b > a && "font-bold text-great")}>{b.toFixed(1)}</td>
                  </tr>
                );
              })}
              <tr className="border-t border-line-strong font-bold">
                <th scope="row" className="px-4 py-2 text-left">Overall</th>
                <td className="px-2 py-2 text-right">{pinned.plan.ovr.toFixed(1)}</td>
                <td className="px-4 py-2 text-right">{plan.ovr.toFixed(1)}</td>
              </tr>
            </tbody>
          </table>
        </section>
      )}

      {!gk && (
        <p className="px-1 text-xs text-ink-3">
          Physical: {COACH_STATS.physical.map((k) => STAT_LABELS[k].long).join(", ")}. Technical: {COACH_STATS.technical.map((k) => STAT_LABELS[k].long).join(", ")}. Coach groups come from community guides.
        </p>
      )}
    </div>
  );
}
