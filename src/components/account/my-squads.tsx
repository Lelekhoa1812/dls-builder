"use client";
import { useState } from "react";
import Link from "next/link";
import { cn } from "@/lib/utils";
import { errorText, sendJson } from "@/lib/fetch-json";
import type { CommunitySquad } from "@/lib/server/community";

type Mine = CommunitySquad & { isPublic: boolean; hidden: boolean };

export function MySquads({ initial }: { initial: Mine[] }) {
  const [items, setItems] = useState(initial);
  const [error, setError] = useState<string | null>(null);

  const togglePublic = async (s: Mine) => {
    setError(null);
    try {
      const d = await sendJson<{ isPublic: boolean }>(`/api/squads/${s.id}`, "PATCH", { isPublic: !s.isPublic });
      setItems((xs) => xs.map((x) => (x.id === s.id ? { ...x, isPublic: d.isPublic } : x)));
    } catch (e) {
      setError(errorText(e));
    }
  };
  const remove = async (s: Mine) => {
    if (!confirm(`Delete “${s.name}”? Its share link will stop working.`)) return;
    setError(null);
    try {
      await sendJson(`/api/squads/${s.id}`, "DELETE");
      setItems((xs) => xs.filter((x) => x.id !== s.id));
    } catch (e) {
      setError(errorText(e));
    }
  };

  return (
    <div className="space-y-4">
      {error && <p role="alert" className="text-sm text-danger">{error}</p>}
      {items.length === 0 ? (
        <div className="rounded-xl border border-dashed border-line-strong bg-panel px-6 py-10 text-center text-ink-2">
          No saved squads yet. Save one in the <Link href="/squad-builder" className="text-accent underline">Builder</Link> while signed in and it will appear here.
        </div>
      ) : (
        <ul className="space-y-2">
          {items.map((s) => (
            <li key={s.id} className="flex flex-wrap items-center gap-3 rounded-xl border border-line bg-panel p-3">
              <div className="min-w-0 flex-1">
                <Link href={`/squad-builder/${s.id}`} className="block truncate font-semibold hover:text-accent">{s.name}</Link>
                <p className="text-sm text-ink-3">{s.formation}{s.avgOvr != null ? ` · ${s.avgOvr.toFixed(1)} avg` : ""}{s.isPublic ? ` · ${s.likes} ${s.likes === 1 ? "like" : "likes"}` : ""}{s.hidden ? " · hidden from Community while a moderator checks it" : ""}</p>
              </div>
              <Link href={`/compare/squads?a=${s.id}`} className="flex h-11 items-center rounded-lg px-3 text-sm font-semibold text-ink-3 hover:text-ink">Compare</Link>
              <button onClick={() => togglePublic(s)} aria-pressed={s.isPublic} className={cn("h-11 rounded-lg border px-3 text-sm font-semibold", s.isPublic ? "border-accent bg-accent-soft text-accent" : "border-line text-ink-2 hover:bg-hover")}>
                {s.isPublic ? "Published" : "Publish"}
              </button>
              <button onClick={() => remove(s)} aria-label={`Delete ${s.name}`} className="h-11 rounded-lg px-3 text-sm font-semibold text-ink-3 hover:text-danger">Delete</button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
