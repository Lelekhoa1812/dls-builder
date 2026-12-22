import Link from "next/link";
import { cn } from "@/lib/utils";

export function CompareTabs({ on }: { on: "players" | "squads" }) {
  return (
    <nav aria-label="What to compare" className="mb-5 flex w-fit gap-1 rounded-lg border border-line bg-panel p-1">
      {([["players", "/compare", "Players"], ["squads", "/compare/squads", "Squads"]] as const).map(([k, href, label]) => (
        <Link key={k} href={href} aria-current={on === k ? "page" : undefined} className={cn("flex h-11 items-center rounded-md px-4 text-sm font-semibold", on === k ? "bg-accent-soft text-accent" : "text-ink-2 hover:bg-hover hover:text-ink")}>{label}</Link>
      ))}
    </nav>
  );
}
