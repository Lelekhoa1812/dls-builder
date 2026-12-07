"use client";
import { Check, ChevronDown, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { FORMATIONS, FORMATION_TABS } from "@/lib/dls/formations";
import { cn } from "@/lib/utils";
import { PitchMarkings, pitchSurface } from "./pitch";

/** Dot colours match the in-game formation screen: attack red, midfield yellow, defence green, keeper blue. */
const roleTone = (role: string) =>
  role === "GK" ? "#3e63dd"
  : ["LB", "CB", "RB", "LWB", "RWB"].includes(role) ? "#30a46c"
  : ["LW", "CF", "RW", "SS"].includes(role) ? "#e5484d"
  : "#f5d90a";

const tabOf = (f: string) => Math.max(0, FORMATION_TABS.findIndex((t) => t.names.includes(f)));

/** Formation button that opens a tabbed sheet of pitch previews, laid out like the in-game formation screen. */
export function FormationPicker({ value, onChange }: { value: string; onChange: (formation: string) => void }) {
  const [open, setOpen] = useState(false);
  const [tab, setTab] = useState(0);
  const ref = useRef<HTMLDialogElement>(null);
  const tabRefs = useRef<(HTMLButtonElement | null)[]>([]);

  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open && !d.open) d.showModal();
    if (!open && d.open) d.close();
  }, [open]);

  const openSheet = () => {
    setTab(tabOf(value));
    setOpen(true);
  };
  const pick = (name: string) => {
    onChange(name);
    setOpen(false);
  };
  const moveTab = (next: number) => {
    const n = (next + FORMATION_TABS.length) % FORMATION_TABS.length;
    setTab(n);
    tabRefs.current[n]?.focus();
  };

  return (
    <>
      <button
        type="button"
        onClick={openSheet}
        aria-haspopup="dialog"
        className="flex h-10 items-center gap-2 rounded-lg border border-line bg-panel px-3 text-sm text-ink-3 transition-colors hover:border-line-strong"
      >
        Formation
        <span className="font-semibold text-ink">{value}</span>
        <ChevronDown className="size-4" aria-hidden />
      </button>

      <dialog
        ref={ref}
        onClose={() => setOpen(false)}
        onClick={(e) => e.target === e.currentTarget && setOpen(false)}
        aria-labelledby="formation-title"
        className="m-auto w-[min(760px,calc(100vw-24px))] max-w-none overflow-hidden rounded-2xl border border-line-strong bg-panel p-0 text-ink shadow-card backdrop:bg-black/65 max-lg:mb-0 max-lg:w-full max-lg:rounded-b-none"
      >
        {open && (
          <div className="flex max-h-[min(720px,88dvh)] flex-col">
            <div className="flex items-center justify-between gap-2 border-b border-line px-4 py-3">
              <h2 id="formation-title" className="font-display text-xl font-bold uppercase tracking-wide">Formation</h2>
              <button type="button" onClick={() => setOpen(false)} aria-label="Close formations" className="grid size-9 place-items-center rounded-lg text-ink-2 hover:bg-hover hover:text-ink">
                <X className="size-5" />
              </button>
            </div>

            <div
              role="tablist"
              aria-label="Formation families"
              className="flex gap-1.5 overflow-x-auto border-b border-line px-3 py-2.5 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
            >
              {FORMATION_TABS.map((t, i) => (
                <button
                  key={t.key}
                  ref={(el) => { tabRefs.current[i] = el; }}
                  type="button"
                  role="tab"
                  id={`formation-tab-${i}`}
                  aria-selected={tab === i}
                  aria-controls="formation-panel"
                  tabIndex={tab === i ? 0 : -1}
                  onClick={() => setTab(i)}
                  onKeyDown={(e) => {
                    if (e.key === "ArrowRight") moveTab(i + 1);
                    if (e.key === "ArrowLeft") moveTab(i - 1);
                  }}
                  className={cn(
                    "h-9 shrink-0 rounded-lg border px-3.5 text-sm font-bold tabular transition-colors",
                    tab === i ? "border-accent bg-accent-soft text-accent" : "border-line text-ink-2 hover:border-line-strong hover:text-ink",
                  )}
                >
                  {t.key}
                </button>
              ))}
            </div>

            <div id="formation-panel" role="tabpanel" aria-labelledby={`formation-tab-${tab}`} className="min-h-0 flex-1 overflow-y-auto p-3 sm:p-4">
              <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 sm:gap-3 md:grid-cols-4">
                {FORMATION_TABS[tab].names.map((name) => {
                  const selected = name === value;
                  return (
                    <button
                      key={name}
                      type="button"
                      onClick={() => pick(name)}
                      aria-pressed={selected}
                      aria-label={`Formation ${name}`}
                      className={cn(
                        "group overflow-hidden rounded-xl border bg-sunk text-left transition-colors",
                        selected ? "border-accent ring-2 ring-accent" : "border-line hover:border-line-strong",
                      )}
                    >
                      <div className="relative aspect-[3/4] w-full" style={pitchSurface}>
                        <PitchMarkings />
                        {FORMATIONS[name].map((s, i) => (
                          <span
                            key={i}
                            aria-hidden
                            className="absolute -translate-x-1/2 translate-y-1/2 rounded-full ring-1 ring-black/40"
                            style={{ left: `${s.x}%`, bottom: `${s.y}%`, width: "11%", aspectRatio: "1", background: roleTone(s.role) }}
                          />
                        ))}
                      </div>
                      <div className="flex items-center justify-between gap-2 px-2.5 py-2">
                        <span className="font-display text-base font-bold tracking-wide">{name}</span>
                        {selected && <Check className="size-4 text-accent" aria-hidden />}
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
        )}
      </dialog>
    </>
  );
}
