import { cn } from "@/lib/utils";

/** A wide table that scrolls sideways. It takes focus, so the arrow keys can scroll it without a mouse. */
export function ScrollTable({ label, className, children }: { label: string; className?: string; children: React.ReactNode }) {
  return (
    <div role="region" aria-label={label} tabIndex={0} className={cn("overflow-x-auto", className)}>
      {children}
    </div>
  );
}
