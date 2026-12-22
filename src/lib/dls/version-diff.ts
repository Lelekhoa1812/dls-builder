import { GK_CARD_STATS, OUTFIELD_STATS, STAT_LABELS, type StatKey, type Stats } from "./stats";

/** Smallest move worth showing, on the stored 0–1000 scale. Sources round differently, so a smaller one is usually noise. */
export const MIN_SHIFT = 5;

/** Partial or whole-number community lists. Comparing against one would report rounding and gaps as changes. */
const PARTIAL = new Set(["v112020", "v112021", "v112022", "v112023", "v122024", "v022025", "v122025"]);
/** Complete, but its overalls were estimated with a later formula, so nothing before it compares fairly. */
const RESET = new Set(["v022023"]);

/** Sorts by year, then month: "v122026" becomes "202612". */
export const versionOrder = (key: string) => key.slice(3) + key.slice(1, 3);

/** The complete snapshot a version is compared with: the nearest earlier one. Null when no fair comparison exists. */
export function baselineOf(key: string, keys: string[]): string | null {
  if (PARTIAL.has(key) || RESET.has(key)) return null;
  const at = versionOrder(key);
  const before = keys.filter((k) => !PARTIAL.has(k) && versionOrder(k) < at);
  return before.sort((a, b) => versionOrder(b).localeCompare(versionOrder(a)))[0] ?? null;
}

/** Why a version has no comparison, in words for the page. */
export const noBaselineReason = (key: string) =>
  PARTIAL.has(key)
    ? "This snapshot is a partial or whole-number list, so comparing it with another version would show rounding as changes."
    : RESET.has(key)
      ? "Overalls in this snapshot were estimated with a later formula, so they can't be compared fairly with earlier versions."
      : "This is the earliest snapshot, so there is nothing to compare it with.";

/** The eight stats printed on a card. */
export const cardStats = (pos: string): readonly StatKey[] => (pos === "GK" ? GK_CARD_STATS : OUTFIELD_STATS);

/** A stored stat. Some snapshots hold a keeper's handling only under its older name, gkp. */
export const versionStat = (stats: Stats | null | undefined, key: StatKey): number | null =>
  (key === "gkh" ? (stats?.gkh ?? stats?.gkp) : stats?.[key]) ?? null;

export type StatShift = { key: StatKey; from: number; to: number };

/** Card stats that moved between two snapshots, in card order, on the 0–1000 scale. */
export function diffStats(pos: string, from: Stats | null | undefined, to: Stats | null | undefined): StatShift[] {
  return cardStats(pos).flatMap((key) => {
    const a = versionStat(from, key);
    const b = versionStat(to, key);
    return a != null && b != null && Math.abs(b - a) >= MIN_SHIFT ? [{ key, from: a, to: b }] : [];
  });
}

/** "+18.2", "−3" or "0", on the 0–100 scale, with a true minus sign. */
export function signedShift(raw: number): string {
  const n = Math.round(raw) / 10;
  return n > 0 ? `+${n}` : n < 0 ? `−${Math.abs(n)}` : "0";
}

/** One line for the assistant: "SPE +26, TAC −3". */
export const shiftText = (shifts: StatShift[]) => shifts.map((s) => `${STAT_LABELS[s.key].short} ${signedShift(s.to - s.from)}`).join(", ");
