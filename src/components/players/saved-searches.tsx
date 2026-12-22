"use client";
import { Bookmark, X } from "lucide-react";
import { useRouter, useSearchParams } from "next/navigation";
import { useRef, useState } from "react";
import { deviceList } from "@/lib/device-list";
import { rememberPlayerQuery } from "./persist-filters";

type Saved = { name: string; qs: string };
const MAX = 20;
const saved = deviceList<Saved>("dls:saved-searches:v1", MAX, (x): x is Saved => typeof (x as Saved | null)?.name === "string" && typeof (x as Saved).qs === "string");

export function SavedSearches() {
  const items = saved.use();
  const params = useSearchParams();
  const router = useRouter();
  const dialog = useRef<HTMLDialogElement>(null);
  const [name, setName] = useState("");
  // The page number and layout are not part of the search itself.
  const current = new URLSearchParams(params.toString());
  current.delete("page");
  current.delete("view");
  const qs = current.toString();
  const already = items.find((s) => s.qs === qs);
  const replaces = items.some((s) => s.name.toLowerCase() === name.trim().toLowerCase());

  return (
    <>
      <button type="button" onClick={() => dialog.current?.showModal()} className="flex h-11 items-center gap-2 rounded-lg border border-line bg-panel px-3 text-sm font-semibold hover:border-line-strong">
        <Bookmark className="size-4" /> Saved
      </button>
      <dialog ref={dialog} aria-labelledby="saved-title" onClick={(e) => e.target === dialog.current && dialog.current?.close()} className="m-auto w-[min(460px,calc(100vw-32px))] rounded-2xl border border-line-strong bg-panel p-0 text-ink shadow-card backdrop:bg-black/60">
        <div className="p-5">
          <div className="flex items-start justify-between gap-3">
            <h2 id="saved-title" className="font-display text-2xl font-bold uppercase tracking-wide">Saved searches</h2>
            <button type="button" onClick={() => dialog.current?.close()} aria-label="Close" className="-mr-2 -mt-2 grid size-11 place-items-center rounded-lg text-ink-3 hover:bg-hover hover:text-ink"><X className="size-5" /></button>
          </div>
          {items.length === 0 ? (
            <p className="mt-2 text-sm text-ink-2">Set some filters, then save them here to use again. They stay on this device.</p>
          ) : (
            <ul className="mt-2 max-h-[40vh] overflow-y-auto">
              {items.map((s) => (
                <li key={s.name} className="flex items-center gap-1">
                  <button
                    type="button"
                    aria-current={s.qs === qs ? "true" : undefined}
                    onClick={() => {
                      rememberPlayerQuery(s.qs);
                      dialog.current?.close();
                      router.push(`/players?${s.qs}`);
                    }}
                    className="h-11 min-w-0 flex-1 truncate rounded-lg px-3 text-left font-semibold hover:bg-hover aria-[current]:text-accent"
                  >
                    {s.name}
                  </button>
                  <button type="button" onClick={() => saved.set(items.filter((x) => x !== s))} aria-label={`Remove ${s.name}`} className="grid size-11 shrink-0 place-items-center rounded-lg text-ink-3 hover:bg-hover hover:text-ink"><X className="size-4" /></button>
                </li>
              ))}
            </ul>
          )}
          <div className="mt-4 border-t border-line pt-4">
            {!qs ? (
              <p className="text-sm text-ink-3">No filters are set at the moment.</p>
            ) : already ? (
              <p className="text-sm text-ink-3">The current filters are saved as “{already.name}”.</p>
            ) : (
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  const n = name.trim();
                  if (!n) return;
                  saved.set([{ name: n, qs }, ...items.filter((x) => x.name.toLowerCase() !== n.toLowerCase())]);
                  setName("");
                }}
                className="flex items-end gap-2"
              >
                <label className="min-w-0 flex-1 text-sm text-ink-2">
                  Name for the current filters
                  <input required maxLength={40} value={name} onChange={(e) => setName(e.target.value)} placeholder="Fast left backs" className="mt-1 h-11 w-full rounded-lg border border-line bg-sunk px-3 text-ink outline-none placeholder:text-ink-3 focus:border-accent" />
                </label>
                <button className="h-11 rounded-lg bg-accent px-4 font-semibold text-accent-ink">{replaces ? "Replace" : "Save"}</button>
              </form>
            )}
            {items.length >= MAX && !already && qs && <p className="mt-2 text-xs text-ink-3">You have {MAX} saved searches. Saving another removes the oldest.</p>}
          </div>
        </div>
      </dialog>
    </>
  );
}
