"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { cn } from "@/lib/utils";
import { CommandSearch } from "./command-search";
import { ThemeToggle } from "./theme-toggle";
import { Heart } from "lucide-react";

const NAV = [
  { href: "/players", label: "Players" },
  { href: "/squad-builder", label: "Squad builder" },
  { href: "/upgrade", label: "Upgrade lab" },
  { href: "/compare", label: "Compare" },
  { href: "/clubs", label: "Clubs" },
  { href: "/nations", label: "Nations" },
  { href: "/versions", label: "Versions" },
  { href: "/seasons", label: "Seasons" },
];

export function SiteHeader() {
  const path = usePathname();
  return (
    <header className="sticky top-0 z-40 border-b border-line bg-bg/85 backdrop-blur-md">
      <div className="mx-auto flex h-14 max-w-[1440px] items-center gap-4 px-4 lg:px-6">
        <Link href="/" className="flex shrink-0 items-center gap-2" aria-label="DLS Builder home">
          <svg viewBox="0 0 32 32" className="size-7" aria-hidden>
            <rect width="32" height="32" rx="7" fill="var(--accent)" />
            <path d="M6 22.5h20M16 9.5v13M10 22.5a6 6 0 0 1 12 0" stroke="var(--accent-ink)" strokeWidth="2.2" fill="none" strokeLinecap="round" />
          </svg>
          <span className="font-display text-xl font-bold uppercase tracking-wide">DLS Builder</span>
        </Link>
        <nav className="hidden items-center gap-0.5 xl:flex" aria-label="Main">
          {NAV.map((n) => {
            const on = path === n.href || path.startsWith(`${n.href}/`);
            return (
              <Link
                key={n.href}
                href={n.href}
                aria-current={on ? "page" : undefined}
                className={cn(
                  "whitespace-nowrap rounded-lg px-3 py-1.5 text-[15px] font-medium transition-colors",
                  on ? "bg-accent-soft text-accent" : "text-ink-2 hover:bg-hover hover:text-ink",
                )}
              >
                {n.label}
              </Link>
            );
          })}
        </nav>
        <div className="ml-auto flex flex-1 items-center justify-end gap-2">
          <CommandSearch />
          <Link href="/favourites" aria-label="Favourites" className="grid size-9 place-items-center rounded-lg text-ink-2 transition-colors hover:bg-hover hover:text-ink">
            <Heart className="size-[18px]" />
          </Link>
          <ThemeToggle />
        </div>
      </div>
      <nav className="flex gap-1 overflow-x-auto border-t border-line px-3 py-1.5 [scrollbar-width:none] xl:hidden" aria-label="Main">
        {NAV.map((n) => {
          const on = path === n.href || path.startsWith(`${n.href}/`);
          return (
            <Link
              key={n.href}
              href={n.href}
              className={cn("shrink-0 rounded-md px-3 py-1 text-sm font-medium", on ? "bg-accent-soft text-accent" : "text-ink-2")}
            >
              {n.label}
            </Link>
          );
        })}
      </nav>
    </header>
  );
}
