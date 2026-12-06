import { CARD_TYPES, POSITION_NAMES, cardTypeLabel } from "@/lib/dls/stats";
import { cn, flagUrl } from "@/lib/utils";

const POS_TONE: Record<string, string> = {
  GK: "text-[#f2c14b] border-[#f2c14b]/35",
  CB: "text-[#5fb6ff] border-[#5fb6ff]/35", LB: "text-[#5fb6ff] border-[#5fb6ff]/35", RB: "text-[#5fb6ff] border-[#5fb6ff]/35",
  LWB: "text-[#5fb6ff] border-[#5fb6ff]/35", RWB: "text-[#5fb6ff] border-[#5fb6ff]/35",
  DM: "text-[#6ee093] border-[#6ee093]/35", CM: "text-[#6ee093] border-[#6ee093]/35", AM: "text-[#6ee093] border-[#6ee093]/35",
  LM: "text-[#6ee093] border-[#6ee093]/35", RM: "text-[#6ee093] border-[#6ee093]/35",
  LW: "text-[#ff8a7a] border-[#ff8a7a]/35", RW: "text-[#ff8a7a] border-[#ff8a7a]/35", SS: "text-[#ff8a7a] border-[#ff8a7a]/35", CF: "text-[#ff8a7a] border-[#ff8a7a]/35",
};

export function PositionBadge({ pos, className }: { pos: string; className?: string }) {
  return (
    <span
      title={POSITION_NAMES[pos] ?? pos}
      className={cn("inline-flex h-5 min-w-9 items-center justify-center rounded border px-1 font-display text-[13px] font-bold tracking-wide", POS_TONE[pos] ?? "text-ink-2 border-line-strong", className)}
    >
      {pos}
    </span>
  );
}

export function CardTypeBadge({ type, className }: { type: string; className?: string }) {
  if (type === "normal") return null;
  const tone = CARD_TYPES[type]?.tone ?? "#555";
  return (
    <span
      className={cn("inline-flex h-5 items-center rounded px-1.5 text-[11px] font-semibold uppercase tracking-wider text-white", className)}
      style={{ background: tone }}
    >
      {cardTypeLabel(type)}
    </span>
  );
}

export function Flag({ code, country, className }: { code: string | null; country?: string | null; className?: string }) {
  const src = flagUrl(code);
  if (!src) return null;
  // eslint-disable-next-line @next/next/no-img-element
  return <img src={src} alt={country ?? code ?? ""} title={country ?? undefined} loading="lazy" className={cn("inline-block h-3 w-[18px] rounded-[2px] object-cover ring-1 ring-line", className)} />;
}
