"use client";
import { DndContext, PointerSensor, KeyboardSensor, useDraggable, useDroppable, useSensor, useSensors, type DragEndEvent } from "@dnd-kit/core";
import { Check, Download, GripVertical, Link2, Loader2, Plus, RotateCcw, Save, Search, SlidersHorizontal, Trash2, Trophy, X } from "lucide-react";
import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { FIT_LABEL, FORMATIONS, slotFit, type Fit } from "@/lib/dls/formations";
import { BENCH_SIZE, emptySquad, encodeSquad, squadRatings, type SquadState } from "@/lib/dls/squad";
import { POSITIONS, ratingBand } from "@/lib/dls/stats";
import type { PlayerRow } from "@/lib/dls/types";
import { cn } from "@/lib/utils";
import { lockBodyScroll } from "@/lib/body-scroll-lock";
import { Rating } from "@/components/ui/rating";
import { Flag, PositionBadge } from "@/components/ui/badges";
import { PlayerPhoto } from "@/components/ui/player-photo";
import type { Facets } from "@/lib/server/players";
import { FilterChips, FilterDialog, activeChips, type FilterParams } from "./picker-filters";
import { PitchMarkings, pitchSurface } from "./pitch";
import { FormationPicker } from "./formation-picker";
import { AiChatLauncher } from "./ai/ai-launcher";
import type { BuilderController, PickerState } from "@/lib/chat/client-tools";

type Target = { kind: "slot"; index: number } | { kind: "bench"; index: number };
// Unsaved lineups: one draft for the builder, and one per saved squad so editing one never overwrites another.
const DRAFT_KEY = "dls:squad-draft:v1";
const PICKER_KEY = "dls:picker-filters:v1";
const DESKTOP = "(min-width: 1024px)";
const PICKER_LIMIT = 30;

/** True from the `lg` breakpoint, where the picker is a sidebar panel instead of a bottom sheet. Defaults to desktop on the server. */
function useIsDesktop() {
  return useSyncExternalStore(
    (cb) => {
      const m = window.matchMedia(DESKTOP);
      m.addEventListener("change", cb);
      return () => m.removeEventListener("change", cb);
    },
    () => window.matchMedia(DESKTOP).matches,
    () => true,
  );
}

const FIT_TONE: Record<Fit, string> = {
  natural: "bg-great",
  secondary: "bg-elite",
  adapted: "bg-good",
  out: "bg-low",
};

function PitchPlayer({ p, role, selected }: { p: PlayerRow; role: string; selected: boolean }) {
  const fit = slotFit(role, p.pos, p.sec_pos);
  return (
    <span className="flex w-14 flex-col items-center sm:w-[92px]">
      <span className={cn("relative rounded-full ring-2 transition-shadow", selected ? "ring-accent" : "ring-white/70")}>
        <PlayerPhoto id={p.id} name={p.display_name} className="size-12 rounded-full bg-black/30 sm:size-14" />
        <span className={cn("absolute -right-2 -top-1 grid h-5 min-w-6 place-items-center rounded px-1 font-display text-[13px] font-bold text-[#071008] tabular", `chip-${ratingBand(p.final_ovr)}`)}>{p.final_ovr}</span>
        <span title={FIT_LABEL[fit]} className={cn("absolute -bottom-0.5 -left-0.5 size-3 rounded-full ring-2 ring-[var(--pitch-a)]", FIT_TONE[fit])} />
      </span>
      <span className="mt-1 max-w-full truncate rounded bg-black/55 px-1.5 py-px text-[11px] font-semibold text-white sm:text-xs">{p.display_name}</span>
      <span className="text-[10px] font-bold tracking-wider text-white">{role}</span>
    </span>
  );
}

function SlotNode({ id, x, y, role, player, selected, onSelect }: { id: string; x: number; y: number; role: string; player: PlayerRow | null; selected: boolean; onSelect: () => void }) {
  const { setNodeRef: dropRef, isOver } = useDroppable({ id });
  const { attributes, listeners, setNodeRef: dragRef, transform, isDragging } = useDraggable({ id, disabled: !player });
  return (
    <div ref={dropRef} className="absolute -translate-x-1/2 -translate-y-1/2" style={{ left: `${x}%`, top: `${100 - y}%`, zIndex: isDragging ? 30 : selected ? 20 : 10 }}>
      <button
        ref={dragRef}
        type="button"
        onClick={onSelect}
        {...attributes}
        {...listeners}
        aria-pressed={selected}
        aria-label={player ? `${role}: ${player.display_name}, ${player.final_ovr}. Select to replace or drag to swap.` : `Empty ${role} slot. Select to pick a player.`}
        className={cn("rounded-xl outline-offset-4", player ? "touch-none" : "touch-pan-y", isOver && "scale-105")}
        style={transform ? { transform: `translate(${transform.x}px, ${transform.y}px)` } : undefined}
      >
        {player ? (
          <PitchPlayer p={player} role={role} selected={selected} />
        ) : (
          <span className="flex w-14 flex-col items-center sm:w-[92px]">
            <span className={cn("grid size-12 place-items-center rounded-full border-2 border-dashed bg-black/20 text-white/80 transition-colors sm:size-14", selected ? "border-accent text-accent" : "border-white/50", isOver && "border-accent")}>
              <Plus className="size-5" />
            </span>
            <span className="mt-1 rounded bg-[#0b2115] px-1.5 text-[11px] font-bold tracking-wider text-white">{role}</span>
          </span>
        )}
      </button>
    </div>
  );
}

function BenchNode({ id, player, selected, onSelect, onRemove }: { id: string; player: PlayerRow | null; selected: boolean; onSelect: () => void; onRemove?: () => void }) {
  const { setNodeRef: dropRef, isOver } = useDroppable({ id });
  const { attributes, listeners, setNodeRef: dragRef, setActivatorNodeRef, transform, isDragging } = useDraggable({ id, disabled: !player });
  return (
    <li ref={dropRef} className={cn("relative min-w-0 rounded-xl border bg-raised transition-colors", selected ? "border-accent" : isOver ? "border-line-strong" : "border-line")} style={{ zIndex: isDragging ? 30 : undefined }}>
      <div ref={dragRef} style={transform ? { transform: `translate(${transform.x}px, ${transform.y}px)` } : undefined}>
        <button
          type="button"
          onClick={onSelect}
          aria-pressed={selected}
          aria-label={player ? `Substitute: ${player.display_name}, ${player.final_ovr}. Select to replace.` : "Add a substitute"}
          className={cn("flex min-h-20 w-full touch-pan-y items-center gap-2 rounded-xl p-3 text-left hover:bg-hover", player && "min-h-36 flex-col items-start")}
        >
          {player ? (
            <>
              <PlayerPhoto id={player.id} name={player.display_name} className="size-9 shrink-0 rounded-md bg-panel" />
              <span className="w-full min-w-0 flex-1">
                <span className="block break-words text-sm font-semibold leading-snug">{player.display_name}</span>
                <span className="mt-1 flex items-center gap-2 text-xs text-ink-2">{player.pos}<Rating value={player.final_ovr} size="sm" /></span>
              </span>
            </>
          ) : (
            <span className="flex min-h-12 items-center gap-2 text-sm text-ink-2"><Plus className="size-4" /> Substitute</span>
          )}
        </button>
        {player && (
          <button ref={setActivatorNodeRef} type="button" {...attributes} {...listeners} aria-label={`Drag ${player.display_name} to swap`} className="absolute right-11 top-0 grid size-11 touch-none place-items-center rounded-lg text-ink-3 hover:bg-hover hover:text-ink">
            <GripVertical className="size-4" />
          </button>
        )}
        {player && onRemove && (
          <button type="button" onClick={onRemove} aria-label={`Remove ${player.display_name} from bench`} className="absolute right-0 top-0 grid size-11 place-items-center rounded-lg text-ink-3 hover:bg-hover hover:text-danger"><X className="size-4" /></button>
        )}
      </div>
    </li>
  );
}

function RatingTile({ label, value }: { label: string; value: number | null }) {
  return (
    <div className="rounded-lg border border-line bg-raised px-2 py-2 text-center">
      <p className="text-[11px] font-semibold uppercase tracking-wider text-ink-3">{label}</p>
      <p className={cn("font-display text-2xl font-bold tabular", value != null && `band-${ratingBand(Math.floor(value))}`)}>{value != null ? value.toFixed(1) : "–"}</p>
    </div>
  );
}

export function SquadBuilder({ initial, savedId }: { initial?: SquadState | null; savedId?: string }) {
  const [squad, setSquad] = useState<SquadState>(() => initial ?? emptySquad());
  const [target, setTarget] = useState<Target | null>(null);
  const [q, setQ] = useState("");
  const [posFilter, setPosFilter] = useState<string | undefined>();
  const [busy, setBusy] = useState<null | "autofill" | "save" | "png">(null);
  const [toast, setToast] = useState<string | null>(null);
  const [shareUrl, setShareUrl] = useState<string | null>(savedId ? null : null);
  // The saved record this squad belongs to. Save overwrites it (for its owner) instead of creating another.
  const [recordId, setRecordId] = useState<string | undefined>(savedId);
  const [me, setMe] = useState<string | null>(null);
  const [publish, setPublish] = useState(false);
  const clearRef = useRef<HTMLDialogElement>(null);
  const pitchRef = useRef<HTMLDivElement>(null);
  // Saving waits until the restored draft is applied, so the empty first render can never overwrite it.
  const [draftReady, setDraftReady] = useState(false);
  const slots = FORMATIONS[squad.formation];
  // Live handles for the AI assistant: it reads and writes the squad through these, with a short undo history.
  const squadRef = useRef(squad);
  useEffect(() => {
    squadRef.current = squad;
  });
  const undoStack = useRef<{ squad: SquadState; label: string }[]>([]);
  const draftKey = savedId ? `${DRAFT_KEY}:${savedId}` : DRAFT_KEY;

  // Restore this record's unsaved lineup (if any) after mount, so refreshing or coming back keeps the changes.
  useEffect(() => {
    try {
      const raw = localStorage.getItem(draftKey);
      if (raw) {
        const d = JSON.parse(raw) as SquadState;
        // eslint-disable-next-line react-hooks/set-state-in-effect -- localStorage only exists after mount; restoring the draft must follow hydration
        if (d && d.formation in FORMATIONS && Array.isArray(d.slots) && d.slots.length === 11) setSquad(d);
      }
    } catch {}
    setDraftReady(true);
  }, [draftKey]);
  useEffect(() => {
    fetch("/api/auth/me")
      .then((r) => r.json())
      .then((d) => setMe(d.user?.username ?? null))
      .catch(() => {});
  }, []);
  useEffect(() => {
    if (!draftReady) return;
    try {
      localStorage.setItem(draftKey, JSON.stringify(squad));
    } catch {}
  }, [squad, draftKey, draftReady]);

  const flash = (msg: string) => {
    setToast(msg);
    setTimeout(() => setToast(null), 2200);
  };

  const role = target?.kind === "slot" ? slots[target.index]?.role : undefined;
  const [seenRole, setSeenRole] = useState(role);
  if (role !== seenRole) {
    setSeenRole(role);
    setPosFilter(role);
  }
  const [fp, setFp] = useState<FilterParams>({});
  // The picker's filters, read by the chat so a rewind can put them back.
  const pickerRef = useRef<PickerState>({ fp: {}, q: "", pos: undefined });
  useEffect(() => {
    pickerRef.current = { fp: fp as Record<string, string>, q, pos: posFilter };
  });
  const [pickerReady, setPickerReady] = useState(false);
  // Keep the picker's filters and typed search on this device, so leaving the builder and coming back keeps them.
  useEffect(() => {
    try {
      const raw = localStorage.getItem(PICKER_KEY);
      if (raw) {
        const d = JSON.parse(raw) as { fp?: FilterParams; q?: string };
        // eslint-disable-next-line react-hooks/set-state-in-effect -- localStorage only exists after mount; restoring the filters must follow hydration
        if (d.fp && typeof d.fp === "object") setFp(d.fp);
        if (typeof d.q === "string") setQ(d.q);
      }
    } catch {}
    setPickerReady(true);
  }, []);
  useEffect(() => {
    if (!pickerReady) return;
    try {
      localStorage.setItem(PICKER_KEY, JSON.stringify({ fp, q }));
    } catch {}
  }, [fp, q, pickerReady]);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [facets, setFacets] = useState<Facets | null>(null);
  const [list, setList] = useState<PlayerRow[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [listError, setListError] = useState<string | null>(null);
  const [retry, setRetry] = useState(0);
  const isDesktop = useIsDesktop();
  const sheetOpen = target !== null && !isDesktop;
  const sheetRef = useRef<HTMLElement>(null);
  const desktopRef = useRef(isDesktop);
  useEffect(() => {
    desktopRef.current = isDesktop;
  });
  const controller = useMemo<BuilderController>(
    () => ({
      getSquad: () => squadRef.current,
      setSquad: (next, label) => {
        undoStack.current = [...undoStack.current.slice(-9), { squad: squadRef.current, label }];
        squadRef.current = next;
        setSquad(next);
        setTarget(null);
      },
      showInPicker: ({ fp: nextFp, q: nextQ, pos, slot, keepTarget }) => {
        setFp(nextFp);
        setQ(nextQ ?? "");
        if (keepTarget) {
          // Mirrors the assistant's search: filters only, the open slot or sheet stays as it is.
          if (slot === undefined) setPosFilter(pos);
          return;
        }
        if (slot !== undefined) setTarget({ kind: "slot", index: slot });
        else {
          setPosFilter(pos);
          if (!desktopRef.current) setTarget({ kind: "bench", index: squadRef.current.bench.length });
        }
      },
      undo: () => {
        const last = undoStack.current.pop();
        if (!last) return null;
        squadRef.current = last.squad;
        setSquad(last.squad);
        setTarget(null);
        return last.label;
      },
      undoLabel: () => undoStack.current[undoStack.current.length - 1]?.label ?? null,
      undoDepth: () => undoStack.current.length,
      getPicker: () => pickerRef.current,
      setPicker: (s) => {
        pickerRef.current = s;
        setFp(s.fp as FilterParams);
        setQ(s.q);
        setPosFilter(s.pos);
      },
    }),
    [],
  );

  const fupdate = useCallback((patch: Record<string, string | string[] | number | null | undefined>) => {
    setFp((cur) => {
      const n = { ...cur };
      for (const [k, v] of Object.entries(patch)) {
        if (v == null || v === "" || (Array.isArray(v) && v.length === 0)) delete n[k];
        else n[k] = Array.isArray(v) ? v.join(",") : String(v);
      }
      return n;
    });
  }, []);
  const fieldApi = useMemo(() => ({ get: (k: string) => fp[k] ?? null, update: fupdate }), [fp, fupdate]);
  const chips = useMemo(() => activeChips(fp), [fp]);
  const resetFilters = () => setFp({});

  useEffect(() => {
    if (!filtersOpen || facets) return;
    fetch("/api/facets")
      .then((r) => r.json())
      .then(setFacets)
      .catch(() => {});
  }, [filtersOpen, facets]);

  // A typed name searches every position: the auto-selected role must not hide a winger when someone types "Kvaratskhelia".
  const searching = q.trim().length >= 2;
  const effectivePos = searching ? undefined : posFilter;

  // One request per (search text, position chip, filters). Typing is debounced; chip and filter changes are not.
  const listQuery = useMemo(() => {
    const p = new URLSearchParams({ limit: String(PICKER_LIMIT) });
    if (effectivePos) p.set("pos", effectivePos);
    if (searching) p.set("q", q.trim());
    for (const [k, v] of Object.entries(fp)) p.set(k, v);
    return p.toString();
  }, [effectivePos, searching, q, fp]);
  useEffect(() => {
    const ctrl = new AbortController();
    const t = setTimeout(() => {
      setLoading(true);
      setListError(null);
      fetch(`/api/players?${listQuery}`, { signal: ctrl.signal })
        .then((r) => {
          if (!r.ok) throw new Error(r.status === 429 ? "Too many searches. Wait a moment, then try again." : "Players couldn't be loaded. Check your connection and try again.");
          return r.json();
        })
        .then((d) => {
          if (ctrl.signal.aborted) return;
          setList(d.items ?? []);
          setTotal(d.total ?? 0);
        })
        .catch((error: unknown) => {
          if (ctrl.signal.aborted) return;
          setList([]);
          setTotal(0);
          setListError(error instanceof Error && error.message.startsWith("Too many searches.") ? error.message : "Players couldn't be loaded. Check your connection and try again.");
        })
        .finally(() => {
          if (!ctrl.signal.aborted) setLoading(false);
        });
    }, q.trim().length >= 2 ? 160 : 0);
    return () => {
      clearTimeout(t);
      ctrl.abort();
    };
  }, [listQuery, q, retry]);

  // Bottom sheet behaviour on small screens: lock page scroll, close on Escape, move focus into the sheet.
  useEffect(() => {
    if (!sheetOpen) return;
    const previousFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const unlock = lockBodyScroll();
    const sheet = sheetRef.current;
    sheet?.focus({ preventScroll: true });
    const onKey = (e: KeyboardEvent) => {
      if (document.querySelector("dialog[open]")) return;
      if (e.key === "Escape") { e.preventDefault(); setTarget(null); }
      if (e.key !== "Tab" || !sheet) return;
      const controls = [...sheet.querySelectorAll<HTMLElement>('button:not(:disabled), a[href], input:not(:disabled), [tabindex="0"]')].filter((el) => el.getClientRects().length > 0);
      const first = controls[0];
      const last = controls[controls.length - 1];
      if (e.shiftKey && (document.activeElement === first || document.activeElement === sheet)) { e.preventDefault(); last?.focus(); }
      else if (!e.shiftKey && (document.activeElement === last || document.activeElement === sheet)) { e.preventDefault(); first?.focus(); }
    };
    const onFocus = (e: FocusEvent) => {
      if (!document.querySelector("dialog[open]") && e.target instanceof Node && !sheet?.contains(e.target)) sheet?.focus({ preventScroll: true });
    };
    window.addEventListener("keydown", onKey);
    window.addEventListener("focusin", onFocus);
    return () => {
      unlock();
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("focusin", onFocus);
      if (previousFocus?.isConnected) previousFocus.focus({ preventScroll: true });
    };
  }, [sheetOpen]);
  const inSquad = useMemo(() => new Set([...squad.slots.filter(Boolean).map((p) => p!.id), ...squad.bench.map((p) => p.id)]), [squad]);
  const ratings = useMemo(() => squadRatings(squad), [squad]);
  // With a slot selected, cards that fit that slot come first (natural, secondary, adapted, then out of position).
  // OVR order from the API is kept within each group, so a name search still shows the best card first.
  const ranked = useMemo(() => {
    if (!role) return list;
    const rank: Record<Fit, number> = { natural: 0, secondary: 1, adapted: 2, out: 3 };
    return list.map((p) => ({ p, r: rank[slotFit(role, p.pos, p.sec_pos)] })).sort((a, b) => a.r - b.r).map((x) => x.p);
  }, [list, role]);

  const assign = (p: PlayerRow) => {
    setSquad((s) => {
      const next: SquadState = { ...s, slots: s.slots.map((x) => (x?.id === p.id ? null : x)), bench: s.bench.filter((x) => x.id !== p.id) };
      let t = target;
      if (!t) {
        const free = next.slots.findIndex((x, i) => !x && slotFit(FORMATIONS[s.formation][i].role, p.pos, p.sec_pos) !== "out");
        const anyFree = next.slots.findIndex((x) => !x);
        t = free >= 0 ? { kind: "slot", index: free } : anyFree >= 0 ? { kind: "slot", index: anyFree } : { kind: "bench", index: next.bench.length };
      }
      if (t.kind === "slot") next.slots[t.index] = p;
      else if (next.bench.length < BENCH_SIZE || t.index < next.bench.length) {
        const b = [...next.bench];
        if (t.index < b.length) b[t.index] = p;
        else b.push(p);
        next.bench = b;
      }
      return next;
    });
    // Desktop: advance to the next empty slot so building an XI is a quick run of clicks.
    // Mobile: close the sheet so the player lands on the pitch where the user can see it.
    setTarget((t) => {
      if (!t || t.kind !== "slot" || !isDesktop) return null;
      const nextEmpty = squad.slots.findIndex((x, i) => !x && i !== t.index);
      return nextEmpty >= 0 ? { kind: "slot", index: nextEmpty } : null;
    });
    setQ("");
  };

  const removeAt = (t: Target) =>
    setSquad((s) => (t.kind === "slot" ? { ...s, slots: s.slots.map((x, i) => (i === t.index ? null : x)) } : { ...s, bench: s.bench.filter((_, i) => i !== t.index) }));

  const parse = (id: string): Target => {
    const [kind, i] = id.split(":");
    return { kind: kind as Target["kind"], index: Number(i) };
  };
  const onDragEnd = (e: DragEndEvent) => {
    if (!e.over || e.over.id === e.active.id) return;
    const a = parse(String(e.active.id));
    const b = parse(String(e.over.id));
    setSquad((s) => {
      const slotsN = [...s.slots];
      const bench = [...s.bench];
      const get = (t: Target) => (t.kind === "slot" ? slotsN[t.index] : bench[t.index] ?? null);
      const set = (t: Target, p: PlayerRow | null) => {
        if (t.kind === "slot") slotsN[t.index] = p;
        else if (p) bench[t.index] = p;
        else bench.splice(t.index, 1, undefined as unknown as PlayerRow);
      };
      const pa = get(a);
      const pb = get(b);
      set(b, pa);
      set(a, pb);
      return { ...s, slots: slotsN, bench: bench.filter(Boolean).slice(0, BENCH_SIZE) };
    });
  };
  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 6 } }), useSensor(KeyboardSensor));

  const autofill = useCallback(async () => {
    setBusy("autofill");
    try {
      const r = await fetch(`/api/squads/autofill?formation=${encodeURIComponent(squad.formation)}`);
      const d = await r.json();
      if (!r.ok) throw new Error(d.error);
      setSquad((s) => ({ ...s, slots: d.slots, bench: d.bench.slice(0, BENCH_SIZE) }));
      flash("Filled with the highest-rated standard cards for each role");
    } catch {
      flash("Couldn't auto-fill right now. Try again.");
    } finally {
      setBusy(null);
    }
  }, [squad.formation]);

  /** Clipboard can hang indefinitely in some browsers/tabs; never let it block the UI. */
  const copyLink = async (text: string): Promise<boolean> => {
    try {
      return await Promise.race([
        navigator.clipboard.writeText(text).then(() => true, () => false),
        new Promise<boolean>((resolve) => setTimeout(() => resolve(false), 1500)),
      ]);
    } catch {
      return false;
    }
  };
  const save = async () => {
    setBusy("save");
    try {
      const r = await fetch("/api/squads", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: squad.name || "My XI", formation: squad.formation, slots: squad.slots.map((p) => p?.id ?? null), bench: squad.bench.map((p) => p.id), avgOvr: ratings.overall, isPublic: publish, replaceId: recordId }),
      });
      const d = await r.json();
      if (!r.ok) throw new Error(d.error);
      const url = `${window.location.origin}/squad-builder/${d.id}`;
      setRecordId(d.id);
      setShareUrl(url);
      setBusy(null);
      const copied = await copyLink(url);
      const base = d.updated ? "Saved changes to your squad" : publish ? "Saved and published to Community" : "Saved";
      flash(copied ? `${base}. Share link copied to your clipboard.` : `${base}. Couldn't copy automatically; use the share link below.`);
    } catch (e) {
      flash((e as Error).message || "Couldn't save the squad.");
    } finally {
      setBusy(null);
    }
  };
  const copyQuickLink = async () => {
    const url = `${window.location.origin}/squad-builder?s=${encodeSquad(squad)}`;
    const copied = await copyLink(url);
    flash(copied ? "Link copied. It rebuilds this exact XI." : "Couldn't copy automatically. Try again.");
  };
  const exportPng = async () => {
    if (!pitchRef.current) return;
    setBusy("png");
    try {
      const { toPng } = await import("html-to-image");
      const dataUrl = await toPng(pitchRef.current, { pixelRatio: 2, cacheBust: false });
      const a = document.createElement("a");
      a.href = dataUrl;
      a.download = `${(squad.name || "squad").replace(/[^\w-]+/g, "-")}-${squad.formation}.png`;
      a.click();
    } catch {
      flash("Export failed. A player photo may still be loading; try again.");
    } finally {
      setBusy(null);
    }
  };

  const selectedPlayer = target ? (target.kind === "slot" ? squad.slots[target.index] : squad.bench[target.index]) : null;

  return (
    <DndContext id="squad-dnd" sensors={sensors} onDragEnd={onDragEnd}>
      <div className="squad-grid grid grid-cols-[minmax(0,1fr)] gap-5 lg:grid-cols-[minmax(0,1fr)_360px] xl:grid-cols-[minmax(0,1fr)_400px]">
        <div className="min-w-0 space-y-4">
          <div className="flex flex-wrap items-end gap-2">
            <label className="min-w-0 flex-1 basis-48">
              <span className="mb-1 block text-xs font-semibold text-ink-2">Squad name</span>
              <input
              value={squad.name}
              onChange={(e) => setSquad((s) => ({ ...s, name: e.target.value.slice(0, 48) }))}
              aria-label="Squad name"
              className="h-11 w-full min-w-0 rounded-lg border border-line bg-panel px-3 font-display text-xl font-bold uppercase tracking-wide outline-none focus:border-accent"
              />
            </label>
            <FormationPicker
              value={squad.formation}
              onChange={(f) => {
                setSquad((s) => ({ ...s, formation: f }));
                setTarget(null);
              }}
            />
            <button onClick={autofill} disabled={busy !== null} className="flex h-11 items-center gap-2 rounded-lg border border-line-strong px-3 text-sm font-semibold hover:bg-hover disabled:opacity-60">
              {busy === "autofill" ? <Loader2 className="size-4 animate-spin" /> : <Trophy className="size-4" />} Best XI
            </button>
            <button disabled={busy !== null || (ratings.filled === 0 && squad.bench.length === 0)} onClick={() => clearRef.current?.showModal()} className="flex h-11 items-center gap-2 rounded-lg px-3 text-sm font-semibold text-ink-2 hover:text-ink disabled:opacity-50">
              <RotateCcw className="size-4" /> Clear
            </button>
          </div>

          <div className="mx-auto w-full" style={{ maxWidth: "min(680px, max(320px, calc((100dvh - 190px) * 0.708)))" }}>
            <div ref={pitchRef} className="relative overflow-hidden rounded-2xl border border-line shadow-card" style={pitchSurface}>
              <div className="relative aspect-[68/96] w-full">
                <PitchMarkings />
                {slots.map((s, i) => (
                  <SlotNode
                    key={`${squad.formation}-${i}`}
                    id={`slot:${i}`}
                    x={s.x}
                    y={s.y}
                    role={s.role}
                    player={squad.slots[i]}
                    selected={target?.kind === "slot" && target.index === i}
                    onSelect={() => setTarget((t) => (t?.kind === "slot" && t.index === i ? null : { kind: "slot", index: i }))}
                  />
                ))}
                <div className="absolute left-3 top-3 max-w-[70%] rounded-lg bg-black/55 px-2.5 py-1.5 text-white">
                  <p className="truncate font-display text-lg font-bold uppercase leading-tight">{squad.name || "My XI"}</p>
                  <p className="text-xs text-white/75">
                    {squad.formation} · {ratings.overall != null ? `${ratings.overall.toFixed(1)} avg` : "pick your XI"}
                  </p>
                </div>
              </div>
            </div>
            <p className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-ink-3">
              {(Object.keys(FIT_TONE) as Fit[]).map((f) => (
                <span key={f} className="flex items-center gap-1.5"><span className={cn("size-2.5 rounded-full", FIT_TONE[f])} />{FIT_LABEL[f]}</span>
              ))}
              <span>Drag players to swap. <span className="lg:hidden">Tap a slot to pick a player.</span><span className="max-lg:hidden">Select a slot, then pick from the list.</span></span>
            </p>
          </div>

          <section aria-labelledby="bench-h">
            <h2 id="bench-h" className="mb-2 font-display text-lg font-bold uppercase tracking-wide">Bench <span className="text-ink-3">{squad.bench.length}/{BENCH_SIZE}</span></h2>
            <ul className="grid grid-cols-2 gap-3 sm:grid-cols-4 lg:grid-cols-2 xl:grid-cols-4">
              {Array.from({ length: BENCH_SIZE }, (_, i) => (
                <BenchNode
                  key={i}
                  id={`bench:${i}`}
                  player={squad.bench[i] ?? null}
                  selected={target?.kind === "bench" && target.index === i}
                  onSelect={() => setTarget({ kind: "bench", index: Math.min(i, squad.bench.length) })}
                  onRemove={() => removeAt({ kind: "bench", index: i })}
                />
              ))}
            </ul>
          </section>
        </div>

        <aside className="min-w-0 space-y-4">
          <section className="rounded-xl border border-line bg-panel p-4" aria-labelledby="ratings-h">
            <h2 id="ratings-h" className="sr-only">Squad ratings</h2>
            <div className="grid grid-cols-5 gap-1.5">
              <RatingTile label="OVR" value={ratings.overall} />
              <RatingTile label="ATT" value={ratings.att} />
              <RatingTile label="MID" value={ratings.mid} />
              <RatingTile label="DEF" value={ratings.def} />
              <RatingTile label="GK" value={ratings.gk} />
            </div>
            <dl className="mt-3 grid grid-cols-3 gap-2 text-center text-sm">
              <div><dt className="text-ink-3">Avg age</dt><dd className="font-semibold tabular">{ratings.age?.toFixed(1) ?? "–"}</dd></div>
              <div><dt className="text-ink-3">Avg height</dt><dd className="font-semibold tabular">{ratings.height ? `${ratings.height.toFixed(0)} cm` : "–"}</dd></div>
              <div><dt className="text-ink-3">Avg pace</dt><dd className="font-semibold tabular">{ratings.pace?.toFixed(1) ?? "–"}</dd></div>
            </dl>
            {ratings.fit.out > 0 && (
              <p className="mt-3 rounded-lg bg-low/10 px-3 py-2 text-sm text-low">
                {ratings.fit.out} {ratings.fit.out === 1 ? "player is" : "players are"} out of position and will play below their rating.
              </p>
            )}
          </section>

          <section className="space-y-2 rounded-xl border border-line bg-panel p-4" aria-labelledby="share-h">
            <h2 id="share-h" className="font-display text-lg font-bold uppercase tracking-wide">Save &amp; share</h2>
            <div className="grid grid-cols-[2fr_1fr_1fr] gap-2">
              <button onClick={save} disabled={busy !== null || ratings.filled === 0} className="flex h-11 items-center justify-center gap-1.5 rounded-lg bg-accent text-sm font-semibold text-accent-ink disabled:opacity-50">
                {busy === "save" ? <Loader2 className="size-4 animate-spin" /> : <Save className="size-4" />} Save squad
              </button>
              <button onClick={copyQuickLink} disabled={ratings.filled === 0} className="flex h-11 items-center justify-center gap-1.5 rounded-lg border border-line-strong text-sm font-semibold hover:bg-hover disabled:opacity-50">
                <Link2 className="size-4" /> Link
              </button>
              <button onClick={exportPng} disabled={busy !== null || ratings.filled === 0} className="flex h-11 items-center justify-center gap-1.5 rounded-lg border border-line-strong text-sm font-semibold hover:bg-hover disabled:opacity-50">
                {busy === "png" ? <Loader2 className="size-4 animate-spin" /> : <Download className="size-4" />} PNG
              </button>
            </div>
            {shareUrl && (
              <p className="break-all rounded-lg bg-raised px-3 py-2 text-sm">
                <a href={shareUrl} className="text-accent underline">{shareUrl}</a>
              </p>
            )}
            {me ? (
              <label className="flex items-start gap-2 text-sm text-ink-2">
                <input type="checkbox" checked={publish} onChange={(e) => setPublish(e.target.checked)} className="mt-0.5 size-4 accent-[var(--accent)]" />
                <span>Also publish to Community as <b className="text-ink">{me}</b> (needs all 11 slots filled)</span>
              </label>
            ) : (
              <p className="text-xs text-ink-3"><a href="/account" className="text-accent underline">Sign in</a> to keep squads in your account and publish them to Community. It is optional.</p>
            )}
            <p className="text-xs text-ink-3">Your draft is kept on this device automatically. Saving creates a permanent link anyone can open and remix.</p>
          </section>

          {sheetOpen && <button type="button" aria-label="Close player picker" onClick={() => setTarget(null)} className="fixed inset-0 z-[60] bg-black/65 lg:hidden" />}
          <section
            ref={sheetRef}
            tabIndex={-1}
            role={sheetOpen ? "dialog" : undefined}
            aria-modal={sheetOpen || undefined}
            aria-labelledby="pick-h"
            className={cn(
              "flex flex-col border border-line bg-panel outline-none",
              "fixed inset-x-0 bottom-0 z-[61] h-[86dvh] pb-[env(safe-area-inset-bottom)] rounded-t-2xl shadow-[0_-16px_48px_rgba(0,0,0,0.55)]",
              target === null && "max-lg:hidden",
              "lg:static lg:z-auto lg:h-auto lg:rounded-xl lg:shadow-none",
            )}
          >
            <div className="shrink-0 border-b border-line p-4 pb-3 max-lg:pt-2">
              <span aria-hidden className="mx-auto mb-2 block h-1 w-9 rounded-full bg-line-strong lg:hidden" />
              <div className="mb-2 flex items-center justify-between gap-2">
                <h2 id="pick-h" className="font-display text-lg font-bold uppercase tracking-wide">
                  {target ? (target.kind === "slot" ? `Pick a ${slots[target.index].role}` : "Pick a substitute") : "Add players"}
                </h2>
                {target && (
                  <button onClick={() => setTarget(null)} className="h-11 rounded-md px-3 text-sm font-semibold text-ink-2 hover:bg-hover hover:text-ink">Done</button>
                )}
              </div>
              {selectedPlayer && target && (
                <div className="mb-3 flex items-center gap-2 rounded-lg bg-raised p-2">
                  <PlayerPhoto id={selectedPlayer.id} name={selectedPlayer.display_name} className="size-9 rounded-md" />
                  <span className="min-w-0 flex-1">
                    <Link href={`/players/${selectedPlayer.id}`} className="block truncate font-semibold hover:text-accent">{selectedPlayer.display_name}</Link>
                    <span className="text-xs text-ink-3">{target.kind === "slot" ? FIT_LABEL[slotFit(slots[target.index].role, selectedPlayer.pos, selectedPlayer.sec_pos)] : "On the bench"}</span>
                  </span>
                  <button onClick={() => removeAt(target)} className="flex h-11 items-center gap-1 rounded-md px-2 text-sm text-ink-3 hover:bg-hover hover:text-danger">
                    <Trash2 className="size-4" /> Remove
                  </button>
                </div>
              )}
              <label htmlFor="squad-player-search" className="mb-1 block text-xs font-semibold text-ink-2">Search players</label>
              <div className="flex gap-2">
                <div className="relative min-w-0 flex-1">
                  <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-ink-3" />
                  <input id="squad-player-search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search any player" aria-label="Search players to add" className="h-11 w-full rounded-lg border border-line bg-sunk pl-9 pr-3 text-base outline-none placeholder:text-ink-3 focus:border-accent" />
                </div>
                <button
                  type="button"
                  onClick={() => setFiltersOpen(true)}
                  aria-haspopup="dialog"
                  className={cn("flex h-11 shrink-0 items-center gap-1.5 rounded-lg border px-3 text-sm font-semibold hover:border-line-strong", chips.length ? "border-accent text-accent" : "border-line text-ink-2")}
                >
                  <SlidersHorizontal className="size-4" /> Filters
                  {chips.length > 0 && <span className="rounded bg-accent px-1.5 text-xs text-accent-ink">{chips.length}</span>}
                </button>
              </div>
              <div className="mt-2 flex gap-1 overflow-x-auto pb-1 [scrollbar-width:thin]">
                <button aria-pressed={!effectivePos} onClick={() => setPosFilter(undefined)} className={cn("h-11 shrink-0 rounded-md px-3 text-xs font-semibold", !effectivePos ? "bg-accent-soft text-accent" : "text-ink-3 hover:text-ink")}>All</button>
                {POSITIONS.map((p) => (
                  <button key={p} aria-pressed={effectivePos === p} onClick={() => setPosFilter(p)} className={cn("h-11 shrink-0 rounded-md px-3 text-xs font-semibold", effectivePos === p ? "bg-accent-soft text-accent" : "text-ink-3 hover:text-ink")}>{p}</button>
                ))}
              </div>
              <FilterChips chips={chips} onRemove={(c) => fupdate(c.patch)} onReset={resetFilters} />
              <p role="status" className="mt-2 text-xs text-ink-2">{loading ? "Searching players…" : listError ? "Search unavailable" : `${list.length} of ${total.toLocaleString("en-AU")} players`}</p>
            </div>
            <ul className="min-h-0 flex-1 overflow-y-auto overscroll-contain p-2 [scrollbar-gutter:stable] lg:max-h-[440px] lg:flex-none lg:overscroll-auto" aria-busy={loading}>
              {list.length === 0 && (
                <li className="px-3 py-6 text-center text-sm text-ink-3">
                  {loading ? (
                    "Searching…"
                  ) : listError ? (
                    <span role="alert">{listError}<button type="button" onClick={() => setRetry((n) => n + 1)} className="mt-2 block min-h-11 w-full rounded-lg border border-line-strong font-semibold text-accent hover:bg-hover">Try again</button></span>
                  ) : (
                    <>
                      No {effectivePos ?? ""} players match{searching ? ` “${q.trim()}”` : " these filters"}.
                      {chips.length > 0 && (
                        <button type="button" onClick={resetFilters} className="mt-2 block w-full font-semibold text-accent hover:underline">Reset filters</button>
                      )}
                    </>
                  )}
                </li>
              )}
              {ranked.map((p) => {
                const fit = role ? slotFit(role, p.pos, p.sec_pos) : null;
                const taken = inSquad.has(p.id);
                return (
                  <li key={p.id}>
                    <button disabled={loading} onClick={() => assign(p)} className="flex w-full items-center gap-2.5 rounded-lg px-2 py-2 text-left hover:bg-hover disabled:opacity-50 lg:py-1.5">
                      <PlayerPhoto id={p.id} name={p.display_name} className="size-10 rounded-md bg-raised lg:size-9" />
                      <span className="min-w-0 flex-1">
                        <span className="flex items-center gap-1.5">
                          <span className="truncate font-semibold">{p.display_name}</span>
                          {taken && <Check className="size-3.5 shrink-0 text-accent" aria-label="Already in squad" />}
                        </span>
                        <span className="flex items-center gap-1.5 text-xs text-ink-3"><Flag code={p.flag_code} country={p.country} /><span className="truncate">{p.team_name}</span></span>
                      </span>
                      {fit && fit !== "natural" && <span title={FIT_LABEL[fit]} className={cn("size-2 rounded-full", FIT_TONE[fit])} />}
                      {fit === "out" && <span className="shrink-0 text-[11px] font-semibold text-danger">Out of pos</span>}
                      <PositionBadge pos={p.pos} />
                      <Rating value={p.final_ovr} size="sm" />
                    </button>
                  </li>
                );
              })}
              {list.length > 0 && total > list.length && (
                <li className="px-3 py-3 text-center text-xs text-ink-3">Top {list.length} of {total.toLocaleString("en-AU")}. Search or add filters to narrow down.</li>
              )}
            </ul>
          </section>
        </aside>
      </div>
      <div role="region" aria-label="Squad actions" className="fixed inset-x-0 bottom-0 z-50 flex items-center gap-3 border-t border-line-strong bg-panel px-4 py-3 pr-20 pb-[max(12px,env(safe-area-inset-bottom))] lg:hidden">
        <div className="min-w-0 flex-1">
          <p className="text-sm font-semibold tabular">{ratings.filled}/11 starters{ratings.overall != null && ` · ${ratings.overall.toFixed(1)} OVR`}</p>
          <p className="text-xs text-ink-2">{ratings.filled ? "Draft kept on this device" : "Add a starter to save"}</p>
        </div>
        <button type="button" aria-label="Save squad" onClick={save} disabled={busy !== null || ratings.filled === 0} className="flex h-11 shrink-0 items-center justify-center gap-2 rounded-lg bg-accent px-3 text-sm font-semibold text-accent-ink disabled:opacity-50">
          {busy === "save" ? <Loader2 className="size-4 animate-spin" /> : <Save className="size-4" />} Save
        </button>
      </div>
      <AiChatLauncher controller={controller} />
      <dialog ref={clearRef} aria-labelledby="clear-title" className="m-auto w-[min(420px,calc(100vw-32px))] rounded-2xl border border-line-strong bg-panel p-5 text-ink shadow-card backdrop:bg-black/65">
        <h2 id="clear-title" className="font-display text-2xl font-bold uppercase">Clear this squad?</h2>
        <p className="mt-2 text-sm text-ink-2">This removes all starters and substitutes from your draft. Saved squad links will still work.</p>
        <div className="mt-5 flex justify-end gap-2">
          <button type="button" onClick={() => clearRef.current?.close()} className="h-11 rounded-lg border border-line-strong px-4 font-semibold hover:bg-hover">Keep squad</button>
          <button type="button" onClick={() => { setSquad((s) => ({ ...emptySquad(s.formation), name: s.name })); setTarget(null); setRecordId(undefined); setShareUrl(null); clearRef.current?.close(); }} className="h-11 rounded-lg bg-danger px-4 font-semibold text-[#090d0b]">Clear squad</button>
        </div>
      </dialog>
      <FilterDialog open={filtersOpen} onClose={() => setFiltersOpen(false)} facets={facets} fieldApi={fieldApi} count={chips.length} total={total} loading={loading} onReset={resetFilters} />
      {toast && (
        <div role="status" className="fixed bottom-24 left-1/2 z-[90] lg:bottom-5 -translate-x-1/2 w-max max-w-[calc(100vw-32px)] rounded-lg border border-line-strong bg-panel px-4 py-2.5 text-sm font-medium shadow-card">
          {toast}
        </div>
      )}
    </DndContext>
  );
}
