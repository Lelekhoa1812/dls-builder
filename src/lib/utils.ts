import { clsx, type ClassValue } from "clsx";
export const cn = (...v: ClassValue[]) => clsx(v);
type Birth = { birth_year?: number | null; birth_month?: number | null; birth_day?: number | null };
/** Age today, counting the birthday when the card records one. Cards with only a birth year get the year difference. */
export const age = (p: Birth, now = new Date()) => {
  if (!p.birth_year) return null;
  const upcoming = (p.birth_month ?? 0) * 100 + (p.birth_day ?? 0) > (now.getUTCMonth() + 1) * 100 + now.getUTCDate();
  return now.getUTCFullYear() - p.birth_year - (upcoming ? 1 : 0);
};
/** Overall to one decimal, cut rather than rounded: the game shows the whole number below, so 87.96 is an 87, never "88.0". */
export const floorOvr = (v: number) => Math.floor(v * 10 + 1e-6) / 10;
export const fmtOvr = (v: number | string | null | undefined) => (v == null ? "–" : floorOvr(Number(v)).toFixed(1));
export const photoUrl = (id: number) => `/api/photo/${id}`;
export const crestUrl = (teamId: number | null | undefined) => (teamId ? `/api/crest/${teamId}` : null);
export const flagUrl = (code: string | null | undefined) => (code ? `https://flagcdn.com/${code.toLowerCase()}.svg` : null);
export const slugify = (s: string) =>
  s.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^a-z0-9]+/g, "-").replace(/(^-|-$)/g, "");
export const nf = new Intl.NumberFormat("en-AU");
