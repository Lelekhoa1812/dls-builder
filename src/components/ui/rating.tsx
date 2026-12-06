import { ratingBand } from "@/lib/dls/stats";
import { cn } from "@/lib/utils";

/** Overall rating chip. Colour = the game's own rating band. */
export function Rating({ value, exact, size = "md", className }: { value: number; exact?: number | string | null; size?: "sm" | "md" | "lg" | "xl"; className?: string }) {
  const band = ratingBand(value);
  const sizes = {
    sm: "h-6 min-w-7 text-[13px] px-1",
    md: "h-8 min-w-9 text-base px-1.5",
    lg: "h-11 min-w-12 text-2xl px-2",
    xl: "h-16 min-w-16 text-[40px] px-2.5",
  } as const;
  return (
    <span
      className={cn(
        "inline-flex items-center justify-center rounded-md font-display font-bold leading-none tabular text-[#071008]",
        `bg-band-${band}`,
        sizes[size],
        className,
      )}
      title={exact != null ? `Exact overall ${Number(exact).toFixed(3)}` : undefined}
    >
      {value}
    </span>
  );
}

/** A 0–100 stat as number + thin bar. */
export function StatBar({ label, value, delta, compact }: { label: string; value: number; delta?: number; compact?: boolean }) {
  const band = ratingBand(value);
  return (
    <div className={cn("grid items-center gap-x-2", compact ? "grid-cols-[2.5rem_2.75rem_1fr]" : "grid-cols-[3rem_3.25rem_1fr]")}>
      <span className="text-[12px] font-semibold tracking-wide text-ink-3">{label}</span>
      <span className={cn("font-display text-lg font-semibold tabular leading-none", `band-${band}`)}>
        {value % 1 === 0 ? value : value.toFixed(1)}
        {delta ? (
          <sup className={cn("ml-0.5 text-[10px] font-sans", delta > 0 ? "text-great" : "text-low")}>
            {delta > 0 ? "+" : ""}
            {delta.toFixed(1)}
          </sup>
        ) : null}
      </span>
      <span className="relative h-1.5 overflow-hidden rounded-full bg-line">
        <span className={cn("absolute inset-y-0 left-0 rounded-full", `bg-band-${band}`)} style={{ width: `${Math.min(100, value)}%` }} />
      </span>
    </div>
  );
}
