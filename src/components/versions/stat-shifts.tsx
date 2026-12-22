import { STAT_LABELS, statValue } from "@/lib/dls/stats";
import { signedShift, type StatShift } from "@/lib/dls/version-diff";
import { cn } from "@/lib/utils";

export const shiftTone = (n: number) => (n > 0 ? "text-great" : n < 0 ? "text-low" : "text-ink-2");

/** The stats that moved on one card: short name, the value now, and how far it moved. */
export function StatShifts({ shifts, className }: { shifts: StatShift[]; className?: string }) {
  if (!shifts.length) return <p className={cn("text-sm text-ink-3", className)}>No stat moved by 0.5 or more</p>;
  return (
    <ul className={cn("grid grid-cols-[repeat(auto-fill,minmax(7rem,1fr))] gap-x-3 gap-y-1 text-sm", className)}>
      {shifts.map((s) => (
        <li key={s.key} className="flex items-baseline gap-1.5 tabular">
          <abbr title={STAT_LABELS[s.key].long} className="font-semibold text-ink-3 no-underline">{STAT_LABELS[s.key].short}</abbr>
          <span>{Math.round(statValue(s.to))}</span>
          <span className={cn("font-semibold", shiftTone(s.to - s.from))}>{signedShift(s.to - s.from)}</span>
        </li>
      ))}
    </ul>
  );
}
