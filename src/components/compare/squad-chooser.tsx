"use client";
import { X } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { DRAFT_KEY, hasPlayers, readDraft } from "@/components/squad/draft-store";
import { encodeSquad } from "@/lib/dls/squad";

type Option = { id: string; name: string; detail: string };

/** Accepts a share link, a builder link or a bare squad code. */
export function refFromText(text: string): string | null {
  const t = text.trim();
  const saved = t.match(/squad-builder\/([a-z0-9]{6,12})(?:[/?#]|$)/)?.[1];
  if (saved) return saved;
  if (/^[a-z0-9]{6,12}$/.test(t)) return t;
  try {
    const code = new URL(t).searchParams.get("s");
    if (code) return code;
  } catch {}
  return t.includes("~") ? t : null;
}

export function SquadChooser({ side, other, current, mine, community, missing }: { side: "a" | "b"; other: string | null; current: string | null; mine: Option[]; community: Option[]; missing: boolean }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [link, setLink] = useState("");
  const [error, setError] = useState<string | null>(null);
  const go = (ref: string | null) => {
    const p = new URLSearchParams();
    const [a, b] = side === "a" ? [ref, other] : [other, ref];
    if (a) p.set("a", a);
    if (b) p.set("b", b);
    setError(null);
    start(() => router.replace(p.size ? `/compare/squads?${p}` : "/compare/squads", { scroll: false }));
  };
  if (current) {
    return (
      <button type="button" onClick={() => go(null)} disabled={pending} className="flex h-11 items-center gap-1.5 rounded-lg px-3 text-sm font-semibold text-ink-3 hover:bg-hover hover:text-ink">
        <X className="size-4" /> Change squad
      </button>
    );
  }
  const box = "h-11 w-full min-w-0 rounded-lg border border-line bg-sunk px-3 text-[15px] text-ink outline-none placeholder:text-ink-3 focus:border-accent";
  return (
    <div aria-busy={pending} className="space-y-3">
      {missing && <p role="alert" className="text-sm text-danger">That squad no longer exists. Choose another.</p>}
      <button
        type="button"
        onClick={() => {
          const d = readDraft(DRAFT_KEY);
          if (hasPlayers(d)) go(encodeSquad(d));
          else setError("Your builder draft is empty. Add some players there first.");
        }}
        className="h-11 w-full rounded-lg border border-line-strong px-3 text-sm font-semibold hover:bg-hover"
      >
        Use my builder draft
      </button>
      <label className="block text-xs font-semibold text-ink-2">
        Choose a squad
        <select value="" onChange={(e) => go(e.target.value)} className={`${box} mt-1`}>
          <option value="" disabled>{mine.length ? "Yours or from Community" : "From Community"}</option>
          {mine.length > 0 && <optgroup label="Your squads">{mine.map((o) => <option key={o.id} value={o.id}>{o.name} · {o.detail}</option>)}</optgroup>}
          <optgroup label="Community, most liked">{community.map((o) => <option key={o.id} value={o.id}>{o.name} · {o.detail}</option>)}</optgroup>
        </select>
      </label>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          const ref = refFromText(link);
          if (ref) go(ref);
          else setError("That isn't a squad link. Copy one from the Builder or a squad page.");
        }}
        className="flex items-end gap-2"
      >
        <label className="min-w-0 flex-1 text-xs font-semibold text-ink-2">
          Or paste a squad link
          <input value={link} onChange={(e) => setLink(e.target.value)} className={`${box} mt-1 font-normal`} />
        </label>
        <button className="h-11 rounded-lg border border-line-strong px-4 text-sm font-semibold hover:bg-hover">Use link</button>
      </form>
      {error && <p role="alert" className="text-sm text-danger">{error}</p>}
    </div>
  );
}
