import Link from "next/link";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { cn } from "@/lib/utils";

export function Pagination({ page, pages, href }: { page: number; pages: number; href: (p: number) => string }) {
  if (pages <= 1) return null;
  const nums = new Set([1, pages, page - 1, page, page + 1, page - 2, page + 2].filter((n) => n >= 1 && n <= pages));
  const list = [...nums].sort((a, b) => a - b);
  const cls = "grid h-9 min-w-9 pointer-coarse:h-11 pointer-coarse:min-w-11 place-items-center rounded-lg border px-2 text-sm font-semibold tabular transition-colors";
  return (
    <nav className="flex flex-wrap items-center justify-center gap-1.5" aria-label="Pagination">
      {page > 1 ? (
        <Link href={href(page - 1)} className={cn(cls, "border-line text-ink-2 hover:border-line-strong")} aria-label="Previous page"><ChevronLeft className="size-4" /></Link>
      ) : null}
      {list.map((n, i) => (
        <span key={n} className="flex items-center gap-1.5">
          {i > 0 && n - list[i - 1] > 1 && <span className="text-ink-3">…</span>}
          <Link href={href(n)} aria-current={n === page ? "page" : undefined} className={cn(cls, n === page ? "border-accent bg-accent text-accent-ink" : "border-line text-ink-2 hover:border-line-strong")}>
            {n}
          </Link>
        </span>
      ))}
      {page < pages ? (
        <Link href={href(page + 1)} className={cn(cls, "border-line text-ink-2 hover:border-line-strong")} aria-label="Next page"><ChevronRight className="size-4" /></Link>
      ) : null}
    </nav>
  );
}
