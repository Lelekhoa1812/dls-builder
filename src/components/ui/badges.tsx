import { CARD_TYPES, POSITION_NAMES, cardTypeLabel } from "@/lib/dls/stats";
import { cn, flagUrl } from "@/lib/utils";

// Position colours come from the theme, so they stay readable on both the dark and the light ground.
const TONES = {
  gk: "text-pos-gk border-pos-gk/40",
  def: "text-pos-def border-pos-def/40",
  mid: "text-pos-mid border-pos-mid/40",
  att: "text-pos-att border-pos-att/40",
};
const POS_TONE: Record<string, string> = {
  GK: TONES.gk,
  CB: TONES.def, LB: TONES.def, RB: TONES.def, LWB: TONES.def, RWB: TONES.def,
  DM: TONES.mid, CM: TONES.mid, AM: TONES.mid, LM: TONES.mid, RM: TONES.mid,
  LW: TONES.att, RW: TONES.att, SS: TONES.att, CF: TONES.att,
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

/** `decorative` is for a flag beside its country's name, so a screen reader does not say the name twice. */
export function Flag({ code, country, className, decorative }: { code: string | null; country?: string | null; className?: string; decorative?: boolean }) {
  const src = flagUrl(code);
  if (!src) return null;
  // eslint-disable-next-line @next/next/no-img-element
  return <img src={src} width={18} height={12} alt={decorative ? "" : (country ?? code ?? "")} title={country ?? undefined} loading="lazy" className={cn("inline-block h-3 w-[18px] rounded-[2px] object-cover ring-1 ring-line", className)} />;
}
