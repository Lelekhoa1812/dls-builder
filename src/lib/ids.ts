/** A database id from untrusted text: a positive safe integer, or null. Larger numbers overflow bigint and would fail in SQL. */
export function toId(v: unknown): number | null {
  const n = typeof v === "number" ? v : typeof v === "string" && /^\d{1,16}$/.test(v.trim()) ? Number(v) : NaN;
  return Number.isSafeInteger(n) && n > 0 ? n : null;
}
/** "1,2,x,3" → [1,2,3], de-duplicated and capped. */
export const toIds = (csv: string | null | undefined, max: number) =>
  [...new Set((csv ?? "").split(",").map(toId).filter((n): n is number => n !== null))].slice(0, max);
/** Postgres text cannot hold a NUL byte; drop it (and other control characters) from anything a person typed. */
export const cleanText = (s: string) => s.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, "");
export const SQUAD_ID = /^[a-z0-9]{6,12}$/;
