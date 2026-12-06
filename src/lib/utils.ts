import { clsx, type ClassValue } from "clsx";
export const cn = (...v: ClassValue[]) => clsx(v);
export const age = (birthYear: number | null | undefined) => (birthYear ? new Date().getFullYear() - birthYear : null);
export const fmtOvr = (v: number | string | null | undefined) => (v == null ? "–" : Number(v).toFixed(1));
export const photoUrl = (id: number) => `/api/photo/${id}`;
export const crestUrl = (teamId: number | null | undefined) => (teamId ? `/api/crest/${teamId}` : null);
export const flagUrl = (code: string | null | undefined) => (code ? `https://flagcdn.com/${code.toLowerCase()}.svg` : null);
export const slugify = (s: string) =>
  s.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^a-z0-9]+/g, "-").replace(/(^-|-$)/g, "");
export const nf = new Intl.NumberFormat("en-AU");
