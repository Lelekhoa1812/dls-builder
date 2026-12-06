"use client";
import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { cn } from "@/lib/utils";
import type { CommunitySquad } from "@/lib/server/community";

type Mine = CommunitySquad & { isPublic: boolean };

export function MySquads({ initial }: { initial: Mine[] }) {
  const router = useRouter();
  const [items, setItems] = useState(initial);
  const [error, setError] = useState<string | null>(null);

  const togglePublic = async (s: Mine) => {
    setError(null);
    const r = await fetch(`/api/squads/${s.id}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ isPublic: !s.isPublic }) });
    const d = await r.json().catch(() => ({}));
    if (!r.ok) return setError(d.error ?? "Couldn't update that squad");
    setItems((xs) => xs.map((x) => (x.id === s.id ? { ...x, isPublic: d.isPublic } : x)));
  };
  const remove = async (s: Mine) => {
    if (!confirm(`Delete “${s.name}”? Its share link will stop working.`)) return;
    const r = await fetch(`/api/squads/${s.id}`, { method: "DELETE" });
    if (!r.ok) return setError("Couldn't delete that squad");
    setItems((xs) => xs.filter((x) => x.id !== s.id));
  };
  const signOut = async () => {
    await fetch("/api/auth/logout", { method: "POST" });
    router.refresh();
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
                <p className="text-sm text-ink-3">{s.formation}{s.avgOvr != null ? ` · ${s.avgOvr.toFixed(1)} avg` : ""}{s.isPublic ? ` · ${s.likes} likes` : ""}</p>
              </div>
              <button onClick={() => togglePublic(s)} aria-pressed={s.isPublic} className={cn("h-8 rounded-lg border px-3 text-sm font-semibold", s.isPublic ? "border-accent bg-accent-soft text-accent" : "border-line text-ink-2 hover:bg-hover")}>
                {s.isPublic ? "Published" : "Publish"}
              </button>
              <button onClick={() => remove(s)} className="h-8 rounded-lg px-3 text-sm font-semibold text-ink-3 hover:text-danger">Delete</button>
            </li>
          ))}
        </ul>
      )}
      <button onClick={signOut} className="h-9 rounded-lg border border-line-strong px-4 text-sm font-semibold hover:bg-hover">Sign out</button>
    </div>
  );
}
