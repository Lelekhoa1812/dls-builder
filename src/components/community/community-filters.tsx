"use client";
import { Search } from "lucide-react";
import { useRouter } from "next/navigation";
import { useTransition } from "react";

/** A plain GET form, so it also works before the script loads; the menu applies itself once it has. */
export function CommunityFilters({ q, sort, formation, formations }: { q: string; sort: string; formation?: string; formations: string[] }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const go = (form: HTMLFormElement) => {
    const p = new URLSearchParams();
    for (const [k, v] of new FormData(form)) if (typeof v === "string" && v.trim() && !(k === "sort" && v === "top")) p.set(k, v.trim());
    const qs = p.toString();
    start(() => router.push(qs ? `/community?${qs}` : "/community", { scroll: false }));
  };
  const box = "h-11 rounded-lg border border-line bg-panel text-[15px] outline-none hover:border-line-strong focus:border-accent";
  return (
    <form
      key={`${q}|${sort}|${formation ?? ""}`}
      action="/community"
      role="search"
      aria-busy={pending}
      onSubmit={(e) => {
        e.preventDefault();
        go(e.currentTarget);
      }}
      className="mb-5 grid grid-cols-2 items-end gap-2 sm:grid-cols-[minmax(0,1fr)_auto_auto_auto]"
    >
      <label className="col-span-2 min-w-0 text-xs font-semibold text-ink-2 sm:col-span-1">
        Search by squad, author or player
        <span className="relative mt-1 block">
          <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-ink-3" />
          <input name="q" type="search" defaultValue={q} maxLength={60} placeholder="Try Mbappé" className={`${box} w-full pl-9 pr-3 font-normal text-ink placeholder:text-ink-3`} />
        </span>
      </label>
      <label className="min-w-0 text-xs font-semibold text-ink-2">
        Formation
        <select name="formation" defaultValue={formation ?? ""} onChange={(e) => go(e.currentTarget.form!)} className={`${box} mt-1 block w-full px-3 text-ink`}>
          <option value="">All formations</option>
          {formations.map((f) => <option key={f}>{f}</option>)}
        </select>
      </label>
      <label className="min-w-0 text-xs font-semibold text-ink-2">
        Order
        <select name="sort" defaultValue={sort} onChange={(e) => go(e.currentTarget.form!)} className={`${box} mt-1 block w-full px-3 text-ink`}>
          <option value="top">Most liked</option>
          <option value="new">Newest</option>
        </select>
      </label>
      <button className="col-span-2 h-11 rounded-lg border border-line-strong px-4 text-sm font-semibold hover:bg-hover sm:col-span-1">Search</button>
    </form>
  );
}
