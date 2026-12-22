"use client";
import { Search, CornerDownLeft } from "lucide-react";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import type { PlayerRow } from "@/lib/dls/types";
import { Rating } from "@/components/ui/rating";
import { PositionBadge, Flag } from "@/components/ui/badges";
import { PlayerPhoto } from "@/components/ui/player-photo";
import { useRecents } from "@/components/players/recents";
import { errorText, fetchJson } from "@/lib/fetch-json";
import { cn } from "@/lib/utils";

export function usePlayerSearch(query: string, pos?: string) {
  const [results, setResults] = useState<PlayerRow[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    const q = query.trim();
    if (q.length < 2) return;
    const ctrl = new AbortController();
    const t = setTimeout(() => {
      setLoading(true);
      fetchJson<{ items: PlayerRow[] }>(`/api/search?q=${encodeURIComponent(q)}${pos ? `&pos=${pos}` : ""}`, { signal: ctrl.signal })
        .then((d) => {
          setResults(d.items);
          setError(null);
        })
        .catch((e: unknown) => {
          if (!ctrl.signal.aborted) setError(errorText(e));
        })
        .finally(() => {
          // A newer search may already be running: only the latest one may say it has finished.
          if (!ctrl.signal.aborted) setLoading(false);
        });
    }, 140);
    return () => {
      clearTimeout(t);
      ctrl.abort();
    };
  }, [query, pos]);
  const active = query.trim().length >= 2;
  return { results: active ? results : [], loading: active && loading, error: active ? error : null };
}

export function CommandSearch() {
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState("");
  const [active, setActive] = useState(0);
  const dialog = useRef<HTMLDialogElement>(null);
  const router = useRouter();
  const { results, loading, error } = usePlayerSearch(q);

  const show = useCallback(() => {
    setOpen(true);
    dialog.current?.showModal();
  }, []);
  const hide = useCallback(() => {
    setOpen(false);
    dialog.current?.close();
    setQ("");
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        if (open) hide();
        else show();
      }
      if (e.key === "/" && !open && !(e.target as HTMLElement)?.closest("input,textarea,[contenteditable]")) {
        e.preventDefault();
        show();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, show, hide]);

  const recents = useRecents();
  const go = (p: { id: number }) => {
    hide();
    router.push(`/players/${p.id}`);
  };

  return (
    <>
      <button
        type="button"
        onClick={show}
        className="flex size-11 shrink-0 items-center justify-center gap-2 rounded-lg border border-line bg-sunk sm:h-9 sm:w-full sm:max-w-72 sm:shrink sm:px-3 text-sm text-ink-3 transition-colors hover:border-line-strong hover:text-ink-2"
      >
        <Search className="size-4" />
        <span className="sr-only sm:not-sr-only sm:flex-1 sm:text-left">Search players</span>
        <kbd className="hidden rounded border border-line px-1.5 text-[11px] font-medium sm:inline">⌘K</kbd>
      </button>
      <dialog
        ref={dialog}
        onClose={() => setOpen(false)}
        onClick={(e) => e.target === dialog.current && hide()}
        className="m-0 mx-auto mt-[12vh] w-[min(640px,calc(100vw-32px))] max-w-none rounded-2xl border border-line-strong bg-panel p-0 text-ink shadow-card backdrop:bg-black/60"
      >
        <div className="flex items-center gap-3 border-b border-line px-4 focus-within:border-accent">
          <Search className="size-5 text-ink-3" />
          <input
            autoFocus
            value={q}
            onChange={(e) => {
              setQ(e.target.value);
              setActive(0);
            }}
            onKeyDown={(e) => {
              if (e.key === "ArrowDown") {
                e.preventDefault();
                setActive((a) => Math.min(a + 1, results.length - 1));
              } else if (e.key === "ArrowUp") {
                e.preventDefault();
                setActive((a) => Math.max(a - 1, 0));
              } else if (e.key === "Enter" && results[active]) go(results[active]);
            }}
            placeholder="Player, club or nation…"
            aria-label="Search players"
            className="h-14 min-w-0 flex-1 bg-transparent text-base outline-none placeholder:text-ink-3 focus-visible:caret-accent"
          />
          {loading && <span className="size-4 animate-spin rounded-full border-2 border-line-strong border-t-accent" />}
        </div>
        <ul role="listbox" className="max-h-[50vh] overflow-y-auto p-2">
          {q.trim().length < 2 ? (
            <>
              {recents.length > 0 && <li role="presentation" className="px-2 pb-1 pt-2 text-sm font-semibold text-ink-2">Recently viewed</li>}
              {recents.map((p) => (
                <li key={p.id} role="option" aria-selected={false}>
                  <button type="button" onClick={() => go(p)} className="flex min-h-11 w-full items-center gap-3 rounded-lg px-2 py-1.5 text-left hover:bg-hover">
                    <PlayerPhoto id={p.id} name="" className="size-9 rounded-md bg-raised" />
                    <span className="min-w-0 flex-1 truncate font-semibold">{p.name}</span>
                    <PositionBadge pos={p.pos} />
                    <Rating value={p.ovr} size="sm" />
                  </button>
                </li>
              ))}
              <li role="presentation" className="px-3 py-5 text-center text-sm text-ink-3">Type at least two letters. Accents are optional: “odegaard” finds Ødegaard.</li>
            </>
          ) : error ? (
            <li role="alert" className="px-3 py-6 text-center text-sm text-danger">{error}</li>
          ) : results.length === 0 && !loading ? (
            <li className="px-3 py-6 text-center text-sm text-ink-3">No players match “{q}”.</li>
          ) : (
            results.map((p, i) => (
              <li key={p.id} role="option" aria-selected={i === active}>
                <button
                  type="button"
                  onMouseEnter={() => setActive(i)}
                  onClick={() => go(p)}
                  className={cn("flex w-full items-center gap-3 rounded-lg px-2 py-1.5 text-left", i === active && "bg-hover")}
                >
                  <PlayerPhoto id={p.id} name={p.display_name} className="size-9 rounded-md bg-raised" />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate font-semibold">{p.display_name}</span>
                    <span className="flex items-center gap-1.5 text-xs text-ink-3">
                      <Flag code={p.flag_code} country={p.country} /> {p.team_name} · {p.year}
                    </span>
                  </span>
                  <PositionBadge pos={p.pos} />
                  <Rating value={p.final_ovr} size="sm" />
                  {i === active && <CornerDownLeft className="size-4 text-ink-3" />}
                </button>
              </li>
            ))
          )}
        </ul>
      </dialog>
    </>
  );
}
