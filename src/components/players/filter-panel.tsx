"use client";
import { RotateCcw, SlidersHorizontal, X, Search } from "lucide-react";
import { useState } from "react";
import { POSITION_GROUPS, cardTypeLabel, STAT_LABELS } from "@/lib/dls/stats";
import type { Facets } from "@/lib/server/players";
import { cn, nf } from "@/lib/utils";
import { useQueryUpdate } from "./use-query-update";

const STAT_FILTERS = ["spe", "acc", "sta", "str", "con", "pas", "sho", "tac", "gkr", "gkh"] as const;

function Section({ title, children, aside }: { title: string; children: React.ReactNode; aside?: React.ReactNode }) {
  return (
    <section className="border-b border-line px-4 py-4 last:border-b-0">
      <div className="mb-2.5 flex items-center justify-between">
        <h3 className="text-[13px] font-semibold uppercase tracking-wider text-ink-3">{title}</h3>
        {aside}
      </div>
      {children}
    </section>
  );
}

function RangeInputs({ label, min, max, lo, hi, onCommit }: { label: string; min: number; max: number; lo?: string | null; hi?: string | null; onCommit: (lo: string, hi: string) => void }) {
  const [a, setA] = useState(lo ?? "");
  const [b, setB] = useState(hi ?? "");
  const commit = () => onCommit(a, b);
  const cls = "h-9 w-full rounded-lg border border-line bg-sunk px-2.5 pointer-coarse:h-11 text-sm tabular outline-none transition-colors placeholder:text-ink-3 hover:border-line-strong focus:border-accent";
  return (
    <div className="flex items-center gap-2" role="group" aria-label={label}>
      <input inputMode="numeric" aria-label={`${label} minimum`} placeholder={String(min)} value={a} onChange={(e) => setA(e.target.value.replace(/\D/g, ""))} onBlur={commit} onKeyDown={(e) => e.key === "Enter" && commit()} className={cls} />
      <span className="text-ink-3">–</span>
      <input inputMode="numeric" aria-label={`${label} maximum`} placeholder={String(max)} value={b} onChange={(e) => setB(e.target.value.replace(/\D/g, ""))} onBlur={commit} onKeyDown={(e) => e.key === "Enter" && commit()} className={cls} />
    </div>
  );
}

function Toggle({ on, onClick, children, title }: { on: boolean; onClick: () => void; children: React.ReactNode; title?: string }) {
  return (
    <button
      type="button"
      aria-pressed={on}
      title={title}
      onClick={onClick}
      className={cn(
        "h-8 rounded-md border px-2.5 pointer-coarse:h-11 pointer-coarse:min-w-11 text-[13px] font-semibold transition-colors",
        on ? "border-accent bg-accent-soft text-accent" : "border-line text-ink-2 hover:border-line-strong hover:text-ink",
      )}
    >
      {children}
    </button>
  );
}

/** Hundreds of clubs: show the biggest, and let typing find the rest. */
const LIST_MAX = 40;

function SearchableList({ items, selected, onToggle, placeholder, renderLabel }: { items: { value: string; n: number }[]; selected: string[]; onToggle: (v: string) => void; placeholder: string; renderLabel?: (v: string) => React.ReactNode }) {
  const [q, setQ] = useState("");
  const list = items.filter((i) => i.value.toLowerCase().includes(q.toLowerCase()));
  const ordered = [...list.filter((i) => selected.includes(i.value)), ...list.filter((i) => !selected.includes(i.value))];
  return (
    <div>
      <div className="relative mb-2">
        <Search className="pointer-events-none absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2 text-ink-3" />
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder={placeholder} aria-label={placeholder} className="h-9 w-full rounded-lg border border-line bg-sunk pl-8 pointer-coarse:h-11 pr-2 text-sm outline-none placeholder:text-ink-3 focus:border-accent" />
      </div>
      <ul className="max-h-48 overflow-y-auto pr-1">
        {ordered.slice(0, Math.max(LIST_MAX, selected.length)).map((i) => {
          const on = selected.includes(i.value);
          return (
            <li key={i.value}>
              <label className="flex cursor-pointer items-center gap-2 rounded-md px-1.5 py-1 text-sm hover:bg-hover pointer-coarse:min-h-11">
                <input type="checkbox" checked={on} onChange={() => onToggle(i.value)} className="size-3.5 accent-[var(--accent)]" />
                <span className="flex-1 truncate">{renderLabel ? renderLabel(i.value) : i.value}</span>
                <span className="text-xs tabular text-ink-3">{nf.format(i.n)}</span>
              </label>
            </li>
          );
        })}
        {ordered.length > LIST_MAX && <li className="px-1.5 py-2 text-xs text-ink-3">{nf.format(ordered.length - LIST_MAX)} more. Type to find them.</li>}
        {ordered.length === 0 && <li className="px-1.5 py-2 text-sm text-ink-3">No match.</li>}
      </ul>
    </div>
  );
}

const POS_MODES = [
  { key: "canPlay", label: "Can play", hint: "Primary or secondary position is one of these." },
  { key: "secPos", label: "2nd pos", hint: "Only the card's second listed position." },
  { key: "adaptable", label: "Can adapt", hint: "A close neighbour position they can be retrained into (not their primary or secondary)." },
] as const;

/** Match players by their second position, by where they can play (primary or second), or where they can adapt. */
function PositionMatch({ list, update }: { list: (k: string) => string[]; update: (patch: Record<string, string[] | null>) => void }) {
  const [mode, setMode] = useState<(typeof POS_MODES)[number]["key"]>(() => POS_MODES.find((m) => list(m.key).length)?.key ?? "canPlay");
  const cur = POS_MODES.find((m) => m.key === mode)!;
  const sel = list(mode);
  const any = POS_MODES.some((m) => list(m.key).length);
  return (
    <Section title="Position match" aside={any ? <button className="text-xs text-ink-3 hover:text-ink" onClick={() => update({ canPlay: null, secPos: null, adaptable: null })}>Clear</button> : null}>
      <div role="tablist" aria-label="Position match type" className="mb-2 flex gap-1 rounded-lg bg-sunk p-0.5">
        {POS_MODES.map((m) => (
          <button
            key={m.key}
            type="button"
            role="tab"
            aria-selected={mode === m.key}
            onClick={() => setMode(m.key)}
            className={cn("flex h-7 flex-1 items-center justify-center gap-1 rounded-md text-xs font-semibold transition-colors", mode === m.key ? "bg-panel text-ink shadow-sm" : "text-ink-3 hover:text-ink")}
          >
            {m.label}
            {list(m.key).length > 0 && <span className="rounded bg-accent px-1 text-[10px] text-accent-ink">{list(m.key).length}</span>}
          </button>
        ))}
      </div>
      <p className="mb-2 text-xs text-ink-3">{cur.hint}</p>
      <div className="space-y-2">
        {Object.entries(POSITION_GROUPS).map(([group, poss]) => (
          <div key={group} className="flex flex-wrap gap-1.5">
            {poss.map((p) => (
              <Toggle key={p} on={sel.includes(p)} onClick={() => update({ [mode]: sel.includes(p) ? sel.filter((x) => x !== p) : [...sel, p] })}>
                {p}
              </Toggle>
            ))}
          </div>
        ))}
      </div>
    </Section>
  );
}

export type FieldApi = {
  get: (k: string) => string | null;
  update: (patch: Record<string, string | string[] | number | null | undefined>) => void;
};

/** The filter controls, independent of where state lives (URL on /players, local state in the Builder). */
export function FilterFields({ facets, get, update, omit = [] }: { facets: Facets; omit?: string[] } & FieldApi) {
  const params = { get };
  const list = (k: string) => (get(k) ?? "").split(",").filter(Boolean);
  const toggleIn = (k: string, v: string, also: Record<string, null> = {}) => {
    const cur = list(k);
    update({ [k]: cur.includes(v) ? cur.filter((x) => x !== v) : [...cur, v], ...also });
  };

  return (
    <>
      {!omit.includes("pos") && (
      <Section title="Position" aside={list("pos").length ? <button className="text-xs text-ink-3 hover:text-ink" onClick={() => update({ pos: null })}>Clear</button> : null}>
        <div className="space-y-2">
          {Object.entries(POSITION_GROUPS).map(([group, poss]) => (
            <div key={group} className="flex flex-wrap gap-1.5">
              {poss.map((p) => (
                <Toggle key={p} on={list("pos").includes(p)} onClick={() => toggleIn("pos", p)}>
                  {p}
                </Toggle>
              ))}
            </div>
          ))}
        </div>
      </Section>
      )}
      <PositionMatch list={list} update={update as never} />
      <Section title="Overall">
        <RangeInputs key={`ovr-${params.get("ovrMin")}-${params.get("ovrMax")}`} label="Overall" min={40} max={100} lo={params.get("ovrMin")} hi={params.get("ovrMax")} onCommit={(a, b) => update({ ovrMin: a, ovrMax: b })} />
        <div className="mt-2 flex flex-wrap gap-1.5">
          {[
            ["90+", 90],
            ["85+", 85],
            ["80+", 80],
            ["75+", 75],
          ].map(([l, v]) => (
            <Toggle key={l} on={params.get("ovrMin") === String(v) && !params.get("ovrMax")} onClick={() => update({ ovrMin: v, ovrMax: null })}>
              {l}
            </Toggle>
          ))}
        </div>
      </Section>
      <Section title="Card">
        <div className="mb-2 flex gap-1.5">
          <Toggle on={params.get("special") === "1"} onClick={() => update({ special: params.get("special") === "1" ? null : "1", card: null })}>Special only</Toggle>
          <Toggle on={params.get("special") === "0"} onClick={() => update({ special: params.get("special") === "0" ? null : "0", card: null })}>Standard only</Toggle>
        </div>
        <div className="flex flex-wrap gap-1.5">
          {facets.cardTypes.filter((c) => c.value !== "normal").map((c) => (
            <Toggle key={c.value} on={list("card").includes(c.value)} onClick={() => toggleIn("card", c.value, { special: null })} title={`${c.n} cards`}>
              {cardTypeLabel(c.value)}
            </Toggle>
          ))}
        </div>
      </Section>
      <Section title="Club or team">
        <label className="mb-2 flex min-h-11 cursor-pointer items-center gap-2.5 text-sm">
          <input type="checkbox" checked={params.get("exPlayers") === "1"} onChange={(e) => update({ exPlayers: e.target.checked ? "1" : null })} className="size-4 accent-[var(--accent)]" />
          <span>
            Including ex-players
            <span className="block text-xs text-ink-3">Anyone who has played for the club, legends and special cards too.</span>
          </span>
        </label>
        <SearchableList items={facets.teams} selected={list("team")} onToggle={(v) => toggleIn("team", v)} placeholder="Find a club or team" />
      </Section>
      <Section title="Nation">
        <SearchableList items={facets.countries} selected={list("country")} onToggle={(v) => toggleIn("country", v)} placeholder="Find a nation" />
      </Section>
      <Section title="Physical">
        <div className="space-y-3">
          <div>
            <p className="mb-1.5 text-xs text-ink-3">Height (cm)</p>
            <RangeInputs key={`h-${params.get("heightMin")}-${params.get("heightMax")}`} label="Height" min={150} max={210} lo={params.get("heightMin")} hi={params.get("heightMax")} onCommit={(a, b) => update({ heightMin: a, heightMax: b })} />
          </div>
          <div>
            <p className="mb-1.5 text-xs text-ink-3">Age</p>
            <RangeInputs key={`a-${params.get("ageMin")}-${params.get("ageMax")}`} label="Age" min={16} max={45} lo={params.get("ageMin")} hi={params.get("ageMax")} onCommit={(a, b) => update({ ageMin: a, ageMax: b })} />
          </div>
          <div className="flex flex-wrap gap-1.5">
            {["Left", "Right", "Both"].map((f) => (
              <Toggle key={f} on={params.get("foot") === f} onClick={() => update({ foot: params.get("foot") === f ? null : f })}>
                {f} foot
              </Toggle>
            ))}
          </div>
        </div>
      </Section>
      <Section title="Minimum stats">
        <div className="grid grid-cols-2 gap-x-3 gap-y-2">
          {STAT_FILTERS.map((s) => (
            <label key={s} className="flex items-center justify-between gap-2 text-sm">
              <span className="font-semibold text-ink-2" title={STAT_LABELS[s].long}>{STAT_LABELS[s].short}</span>
              <input
                inputMode="numeric"
                defaultValue={params.get(`min_${s}`) ?? ""}
                key={params.get(`min_${s}`) ?? ""}
                placeholder="0"
                aria-label={`Minimum ${STAT_LABELS[s].long}`}
                onBlur={(e) => update({ [`min_${s}`]: e.target.value.replace(/\D/g, "") || null })}
                onKeyDown={(e) => e.key === "Enter" && (e.target as HTMLInputElement).blur()}
                className="h-8 w-16 rounded-md pointer-coarse:h-11 border border-line bg-sunk px-2 text-right tabular outline-none focus:border-accent"
              />
            </label>
          ))}
        </div>
      </Section>
      <Section title="Availability">
        <div className="flex flex-wrap gap-1.5">
          <Toggle on={params.get("market") === "1"} onClick={() => update({ market: params.get("market") === "1" ? null : "1" })} title="Can be signed from the transfer market">On transfer market</Toggle>
          <Toggle on={params.get("market") === "0"} onClick={() => update({ market: params.get("market") === "0" ? null : "0" })} title="No longer on the transfer market">Off transfer market</Toggle>
          <Toggle on={params.get("retired") === "1"} onClick={() => update({ retired: params.get("retired") === "1" ? null : "1" })} title="Include cards removed from the current game">Include removed cards</Toggle>
        </div>
      </Section>
    </>
  );
}

export function FilterPanel({ facets }: { facets: Facets }) {
  const { params, update } = useQueryUpdate();
  const [open, setOpen] = useState(false);
  const activeCount = [...params.keys()].filter((k) => !["sort", "dir", "page", "view", "q"].includes(k)).length;
  const reset = () => update(Object.fromEntries([...params.keys()].filter((k) => !["sort", "dir", "view"].includes(k)).map((k) => [k, null])));
  const body = <FilterFields facets={facets} get={(k) => params.get(k)} update={update} />;

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="flex h-11 items-center gap-2 rounded-lg border border-line px-3 text-sm font-semibold text-ink-2 hover:border-line-strong lg:hidden"
      >
        <SlidersHorizontal className="size-4" /> Filters {activeCount ? <span className="rounded bg-accent px-1.5 text-xs text-accent-ink">{activeCount}</span> : null}
      </button>
      <aside className="sticky top-[72px] hidden max-h-[calc(100dvh-88px)] w-[288px] shrink-0 overflow-y-auto rounded-xl border border-line bg-panel lg:block">
        <div className="flex items-center justify-between border-b border-line px-4 py-3">
          <h2 className="font-display text-lg font-bold uppercase tracking-wide">Filters</h2>
          {activeCount > 0 && (
            <button type="button" onClick={reset} className="flex items-center gap-1 text-sm text-ink-3 hover:text-ink">
              <RotateCcw className="size-3.5" /> Reset
            </button>
          )}
        </div>
        {body}
      </aside>
      {open && (
        <div className="fixed inset-0 z-50 lg:hidden" role="dialog" aria-modal="true" aria-label="Filters">
          <button className="absolute inset-0 bg-black/60" aria-label="Close filters" onClick={() => setOpen(false)} />
          <div className="absolute inset-y-0 right-0 flex w-[min(360px,92vw)] flex-col bg-panel shadow-card">
            <div className="flex items-center justify-between border-b border-line px-4 py-3">
              <h2 className="font-display text-lg font-bold uppercase tracking-wide">Filters</h2>
              <button onClick={() => setOpen(false)} aria-label="Close filters" className="grid size-9 place-items-center rounded-lg hover:bg-hover">
                <X className="size-5" />
              </button>
            </div>
            <div className="flex-1 overflow-y-auto">{body}</div>
            <div className="flex gap-2 border-t border-line p-3">
              {activeCount > 0 && <button type="button" onClick={reset} className="h-11 rounded-lg border border-line-strong px-4 font-semibold">Reset</button>}
              <button onClick={() => setOpen(false)} className="h-11 flex-1 rounded-lg bg-accent font-semibold text-accent-ink">Show results</button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
