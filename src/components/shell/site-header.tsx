"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef } from "react";
import { cn } from "@/lib/utils";
import { CommandSearch } from "./command-search";
import { ThemeToggle } from "./theme-toggle";
import { Heart, User } from "lucide-react";

const NAV = [
  { href: "/players", label: "Players" },
  { href: "/squad-builder", label: "Builder" },
  { href: "/upgrade", label: "Upgrade" },
  { href: "/compare", label: "Compare" },
  { href: "/community", label: "Community" },
  { href: "/clubs", label: "Clubs" },
  { href: "/nations", label: "Nations" },
  { href: "/versions", label: "Versions" },
  { href: "/seasons", label: "Seasons" },
];

export function SiteHeader() {
  const path = usePathname();
  const strip = useRef<HTMLElement>(null);
  // On a phone the menu scrolls sideways: keep the current page's link in view.
  useEffect(() => {
    const nav = strip.current;
    const on = nav?.querySelector<HTMLElement>('[aria-current="page"]');
    if (nav && on) nav.scrollLeft = on.offsetLeft - (nav.clientWidth - on.offsetWidth) / 2;
  }, [path]);
  return (
    <header className="sticky top-0 z-40 border-b border-line bg-bg/85 backdrop-blur-md">
      <div className="mx-auto flex h-14 max-w-[1440px] items-center gap-2 px-4 sm:gap-4 lg:px-6">
        <Link href="/" className="flex min-h-11 min-w-11 shrink-0 items-center gap-2" aria-label="DLS Builder home">
          <svg viewBox="0 0 64 64" className="size-8" aria-hidden>
            <rect width="64" height="64" rx="14" fill="var(--accent)" />
            <g fill="none" stroke="var(--accent-ink)" strokeWidth="4" strokeLinecap="round" strokeLinejoin="round">
              <rect x="11" y="13" width="42" height="38" rx="4" />
              <path d="M11 32h42" />
              <circle cx="32" cy="32" r="8.5" />
            </g>
            <circle cx="32" cy="32" r="3.6" fill="var(--accent-ink)" />
          </svg>
          <span className="hidden font-display text-xl min-[380px]:block font-bold uppercase tracking-wide">DLS Builder</span>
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
        <div className="ml-auto flex min-w-0 flex-1 items-center justify-end sm:gap-2">
          <CommandSearch />
          <Link href="/favourites" aria-label="Favourites" className="grid size-11 shrink-0 place-items-center sm:size-9 rounded-lg text-ink-2 transition-colors hover:bg-hover hover:text-ink">
            <Heart className="size-[18px]" />
          </Link>
          <Link href="/account" aria-label="Account" className="grid size-11 shrink-0 place-items-center sm:size-9 rounded-lg text-ink-2 transition-colors hover:bg-hover hover:text-ink">
            <User className="size-[18px]" />
          </Link>
          <ThemeToggle />
        </div>
      </div>
      <nav ref={strip} className="relative flex gap-1 overflow-x-auto border-t border-line px-3 py-1.5 [mask-image:linear-gradient(90deg,#000_calc(100%-28px),transparent)] [scrollbar-width:none] xl:hidden" aria-label="Main">
        {NAV.map((n) => {
          const on = path === n.href || path.startsWith(`${n.href}/`);
          return (
            <Link
              key={n.href}
              href={n.href}
              aria-current={on ? "page" : undefined}
              className={cn("flex h-11 shrink-0 items-center rounded-md px-3 text-sm font-medium", on ? "bg-accent-soft text-accent" : "text-ink-2")}
            >
              {n.label}
            </Link>
          );
        })}
        <span aria-hidden className="w-6 shrink-0" />
      </nav>
    </header>
  );
}
