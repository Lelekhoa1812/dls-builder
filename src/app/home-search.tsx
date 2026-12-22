"use client";
import { Search } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";

export function HomeSearch() {
  const router = useRouter();
  const [q, setQ] = useState("");
  return (
    <form
      role="search"
      onSubmit={(e) => {
        e.preventDefault();
        router.push(q.trim() ? `/players?q=${encodeURIComponent(q.trim())}` : "/players");
      }}
      className="relative"
    >
      <Search className="pointer-events-none absolute left-4 top-1/2 size-5 -translate-y-1/2 text-ink-3" />
      <input
        value={q}
        onChange={(e) => setQ(e.target.value)}
        placeholder="Search a player, club or nation"
        aria-label="Search a player, club or nation"
        className="h-14 w-full rounded-xl border border-line-strong bg-panel pl-12 pr-28 text-lg outline-none placeholder:text-ink-3 focus:border-accent"
      />
      <button className="absolute right-1.5 top-1/2 h-11 -translate-y-1/2 rounded-lg bg-accent px-4 font-semibold text-accent-ink">Search</button>
    </form>
  );
}
