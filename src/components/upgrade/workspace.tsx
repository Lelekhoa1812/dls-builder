"use client";
import { Undo2 } from "lucide-react";
import { useRouter, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useMemo, useState, type ReactNode } from "react";
import { UpgradeLab } from "@/components/player/upgrade-lab";
import { adviceFor, cleanGoal, comparePaths, findRole, decodeTargets, encodeTargets, planUpgrade, rolesFor, type Goal } from "@/lib/dls/coach";
import { upgradeableStats, type Stats } from "@/lib/dls/stats";
import { canDevelop, encodeBuild, toDisplay, type Build } from "@/lib/dls/upgrade";
import { cn } from "@/lib/utils";
import { CoachChat, type CoachPlanOutput } from "./coach-chat";
import { CoachPlanner, type Pinned } from "./planner";

export type LabPlayer = { id: number; name: string; pos: string; cardType: string; stats: Stats };
type Saved = { goal: Goal; now: Build | null };
type Tab = "plan" | "sliders" | "coach";

const key = (id: number) => `dls:upgrade:v1:${id}`;
const readSaved = (id: number): Saved | null => {
  try {
    const v = JSON.parse(localStorage.getItem(key(id)) ?? "null");
    return v && typeof v === "object" ? (v as Saved) : null;
  } catch {
    return null;
  }
};
/** Every card with saved progress, so the coach plans another card from what the user really has, not from its base. */
const allSaved = (): Record<string, Saved> => {
  const out: Record<string, Saved> = {};
  try {
    for (let i = 0; i < localStorage.length && Object.keys(out).length < 30; i++) {
      const m = localStorage.key(i)?.match(/^dls:upgrade:v1:(\d+)$/);
      const v = m && readSaved(Number(m[1]));
      if (m && v) out[m[1]] = v;
    }
  } catch {}
  return out;
};
const LINK_KEYS = ["role", "path", "t", "ovr", "now", "build"];
const writeSaved = (id: number, v: Saved) => {
  try {
    localStorage.setItem(key(id), JSON.stringify(v));
  } catch {}
};

/** A shared plan link: ?role=&path=&t=spe:90&now=720.700…  Anything odd in it is dropped. */
function fromLink(params: URLSearchParams, p: LabPlayer): Saved | null {
  const [role, path, t, ovr, now] = ["role", "path", "t", "ovr", "now"].map((k) => params.get(k));
  if (!role && !path && !t && !now) return null;
  const keys = upgradeableStats(p.pos);
  const values = now?.split(".").map(Number);
  return {
    goal: cleanGoal(p.pos, { role: role ?? undefined, path: (path ?? undefined) as Goal["path"], targets: decodeTargets(t), targetOvr: Number(ovr) || null }),
    now: values?.length === keys.length && values.every(Number.isFinite) ? Object.fromEntries(keys.map((k, i) => [k, values[i] / 10])) : null,
  };
}

export function UpgradeWorkspace({ player, header }: { player: LabPlayer | null; header: ReactNode }) {
  const router = useRouter();
  const params = useSearchParams();
  const developable = !!player && canDevelop(player.cardType);
  const [state, setState] = useState<(Saved & { id: number }) | null>(null);
  // What a coach plan or a shared link replaced, newest last, so either can be undone on the card it changed.
  const [history, setHistory] = useState<(Saved & { id: number; note?: string })[]>([]);
  const [sliderBuild, setSliderBuild] = useState<{ id: number; build: string } | null>(null);
  const [pinned, setPinned] = useState<(Pinned & { id: number }) | null>(null);
  const [tab, setTab] = useState<Tab>(params.get("build") ? "sliders" : "plan");
  const [copied, setCopied] = useState(false);

  const keys = useMemo(() => (player ? upgradeableStats(player.pos) : []), [player]);
  const id = player?.id ?? null;

  useEffect(() => {
    if (!player) return;
    const url = new URL(window.location.href);
    const link = fromLink(url.searchParams, player);
    const saved = readSaved(player.id);
    // A link without stats keeps the ones this device already has for the card.
    const v = link ? { goal: link.goal, now: link.now ?? saved?.now ?? null } : saved;
    const next = { goal: cleanGoal(player.pos, v?.goal), now: v?.now ?? null };
    const build = url.searchParams.get("build");
    /* eslint-disable react-hooks/set-state-in-effect -- the link and localStorage only exist in the browser */
    setState({ id: player.id, ...next });
    if (build) setSliderBuild({ id: player.id, build });
    if (link) {
      if (saved) setHistory((h) => [...h.slice(-19), { id: player.id, ...saved }]);
      writeSaved(player.id, next);
    }
    /* eslint-enable react-hooks/set-state-in-effect */
    // A link is read once: a reload must not put it back over the user's later changes.
    if (LINK_KEYS.some((k) => url.searchParams.has(k))) {
      for (const k of LINK_KEYS) url.searchParams.delete(k);
      window.history.replaceState(null, "", url);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- reload only when the card changes
  }, [id]);

  const current = state && state.id === id ? state : null;
  const plan = useMemo(() => (player && developable && current ? planUpgrade(player.pos, player.stats, current.goal, current.now) : null), [player, developable, current]);

  const versus = useMemo(() => (player && plan && current ? comparePaths(player.pos, player.stats, current.goal, current.now) : null), [player, plan, current]);

  const advice = useMemo(() => (player && plan && current ? adviceFor(player.pos, player.stats, current.goal, current.now) : null), [player, plan, current]);

  const update = useCallback((next: Partial<Saved>) => {
    setSliderBuild(null);
    setState((s) => {
      if (!s) return s;
      const v = { ...s, ...next };
      writeSaved(v.id, { goal: v.goal, now: v.now });
      return v;
    });
  }, []);

  // A tick is one tap away from a mistake, so it can be undone like any other replacement.
  const reached = (now: Build, stat: string) => {
    if (current) setHistory((h) => [...h.slice(-19), { id: current.id, goal: current.goal, now: current.now, note: `${stat} marked as reached.` }]);
    update({ now });
  };

  // A plan from the chat drives the page. It only moves to another card if the user is still where they asked from.
  const onCoachPlan = useCallback(
    (out: CoachPlanOutput, askedFrom: number | null) => {
      const next = { goal: out.goal, now: out.now };
      const before = out.playerId === id && current ? { goal: current.goal, now: current.now } : readSaved(out.playerId);
      if (before) setHistory((h) => [...h.slice(-19), { id: out.playerId, ...before }]);
      writeSaved(out.playerId, next);
      setSliderBuild(null);
      if (out.playerId === id) {
        setState({ id: out.playerId, ...next });
        setTab((t) => (t === "sliders" ? "plan" : t));
      } else if (askedFrom === id) router.push(`/upgrade?p=${out.playerId}`, { scroll: false });
    },
    [id, current, router],
  );

  const canUndo = history.length > 0 && history[history.length - 1].id === id;
  const undo = () => {
    const last = history[history.length - 1];
    if (!last || last.id !== id) return;
    setHistory((h) => h.slice(0, -1));
    update({ goal: last.goal, now: last.now });
  };

  const share = async () => {
    if (!player || !plan || !current) return;
    const u = new URL(window.location.origin + "/upgrade");
    u.searchParams.set("p", String(player.id));
    u.searchParams.set("role", plan.role.id);
    u.searchParams.set("path", plan.path);
    if (Object.keys(current.goal.targets).length) u.searchParams.set("t", encodeTargets(current.goal.targets));
    if (current.goal.targetOvr) u.searchParams.set("ovr", String(current.goal.targetOvr));
    const base = toDisplay(player.stats, keys);
    if (keys.some((k) => plan.now[k] !== base[k])) u.searchParams.set("now", encodeBuild(plan.now, keys));
    try {
      await navigator.clipboard.writeText(u.toString());
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {}
  };

  const tabs: { id: Tab; label: string; className?: string }[] = [
    { id: "plan", label: "Coach plan" },
    { id: "sliders", label: "Sliders" },
    { id: "coach", label: "Ask the coach", className: "lg:hidden" },
  ];

  return (
    <div className="mt-6 grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_380px]">
      <div className="min-w-0 space-y-4">
        {header}
        {developable && <div role="group" aria-label="Upgrade view" className="flex gap-1 rounded-xl border border-line bg-panel p-1">
          {tabs.map((t) => (
            <button
              key={t.id}
              type="button"
              aria-pressed={tab === t.id}
              onClick={() => setTab(t.id)}
              className={cn("min-h-10 flex-1 rounded-lg px-2 text-sm font-semibold", tab === t.id ? "bg-accent-soft text-accent" : "text-ink-2 hover:bg-hover", t.className)}
            >
              {t.label}
            </button>
          ))}
        </div>}
        {canUndo && tab !== "coach" && (
          <p role="status" className="flex items-center justify-between gap-3 rounded-lg border border-accent/40 bg-accent-soft py-1 pl-3 pr-1 text-sm">
            {history[history.length - 1].note ?? "Your plan was replaced."}
            <button type="button" onClick={undo} className="flex min-h-10 items-center gap-1.5 rounded-md px-3 font-semibold hover:bg-hover">
              <Undo2 className="size-4" /> Undo
            </button>
          </p>
        )}

        {/* On wide screens the chat has its own column, so the "coach" tab there falls back to the plan. */}
        <div className={cn(tab === "coach" && "hidden lg:block")}>
          {player && !developable ? (
            <p className="rounded-xl border border-line bg-panel p-4 text-sm text-ink-2">
              Special cards arrive fully developed, so there is nothing left to train on this one. Search for a standard card above, or ask the coach to find one.
            </p>
          ) : !player ? (
            <div className="rounded-xl border border-dashed border-line-strong bg-panel p-6">
              <p className="font-display text-2xl font-bold uppercase">Pick a player to start</p>
              <p className="mt-2 max-w-[60ch] text-ink-2">
                Search above for a standard card. You&apos;ll get a plan for the playing style you want, which coaches to use, and room to enter the upgrades you&apos;ve already made. Or just tell the coach.
              </p>
            </div>
          ) : plan && current ? (
            <>
            {/* Both stay mounted, so switching tabs keeps whatever was moved on the sliders. */}
            <div className={cn(tab !== "sliders" && "hidden")}>
              <UpgradeLab
                key={`${player.id}:${sliderBuild?.id === player.id ? sliderBuild.build : encodeBuild(plan.build, keys)}`}
                pos={player.pos}
                stats={player.stats}
                cardType={player.cardType}
                initial={sliderBuild?.id === player.id ? sliderBuild.build : encodeBuild(plan.build, keys)}
              />
            </div>
            <div className={cn(tab === "sliders" && "hidden")}>
            <CoachPlanner
              key={player.id}
              pos={player.pos}
              keys={keys}
              goal={current.goal}
              plan={plan}
              versus={versus}
              pinned={pinned?.id === player.id ? pinned : null}
              onGoal={(goal) => update({ goal })}
              onNow={(now) => update({ now })}
              onReached={reached}
              onPin={(p) => setPinned(p ? { ...p, id: player.id } : null)}
              onShare={share}
              copied={copied}
              onSliders={() => setTab("sliders")}
            />
            </div>
            </>
          ) : (
            <p className="rounded-xl border border-line bg-panel p-4 text-sm text-ink-3">Loading your plan…</p>
          )}
        </div>
      </div>

      <aside className={cn("min-w-0 lg:sticky lg:top-20 lg:block", developable && tab !== "coach" && "hidden")}>
        <CoachChat context={{ playerId: id, goal: current?.goal ?? null, now: plan?.now ?? null }} readSaved={allSaved} playerName={developable ? player?.name : undefined} styles={developable && player ? rolesFor(player.pos).map((r) => r.label) : []} advice={advice} onStyle={(label) => {
          const role = player && findRole(player.pos, label);
          if (role && current) update({ goal: { ...current.goal, role: role.id } });
        }} onPlan={onCoachPlan} onShowPlan={() => setTab("plan")} />
      </aside>
    </div>
  );
}
