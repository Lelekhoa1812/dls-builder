import { FORMATIONS } from "@/lib/dls/formations";
import { BENCH_SIZE, type SquadState } from "@/lib/dls/squad";

// Unsaved lineups: one draft for the builder, and one per saved squad so editing one never overwrites another.
export const DRAFT_KEY = "dls:squad-draft:v1";
/** Drafts that were on the pitch when a link brought in another squad, newest first. */
export const SHELF_KEY = "dls:squad-draft:shelved";
/** The squad the last link opened, to tell "just looking" from real edits. */
export const OPENED_KEY = "dls:squad-draft:opened";
export const draftKeyFor = (savedId?: string) => (savedId ? `${DRAFT_KEY}:${savedId}` : DRAFT_KEY);
const recordKey = (key: string) => `${key}:record`;

export const hasPlayers = (s: SquadState | null | undefined): s is SquadState => !!s && (s.slots.some(Boolean) || s.bench.length > 0);
const ids = (s: SquadState) => JSON.stringify([s.formation, s.slots.map((p) => p?.id ?? 0), s.bench.map((p) => p.id)]);
export const sameLineup = (a: SquadState, b: SquadState) => ids(a) === ids(b);

function valid(v: unknown): SquadState | null {
  const d = v as SquadState | null;
  if (!d || !Object.hasOwn(FORMATIONS, d.formation) || !Array.isArray(d.slots) || d.slots.length !== 11 || !Array.isArray(d.bench)) return null;
  return { name: String(d.name ?? "My XI").slice(0, 48), formation: d.formation, slots: d.slots, bench: d.bench.filter(Boolean).slice(0, BENCH_SIZE) };
}
export function readDraft(key: string): SquadState | null {
  try {
    return valid(JSON.parse(localStorage.getItem(key) ?? "null"));
  } catch {
    return null;
  }
}
export function writeDraft(key: string, s: SquadState | null) {
  try {
    if (s) localStorage.setItem(key, JSON.stringify(s));
    else localStorage.removeItem(key);
  } catch {}
}
/** The saved squad a draft belongs to, so saving again after a reload updates it instead of making another copy. */
export function readRecord(key: string): string | undefined {
  try {
    const v = localStorage.getItem(recordKey(key));
    return v && /^[a-z0-9]{6,12}$/.test(v) ? v : undefined;
  } catch {
    return undefined;
  }
}
export function writeRecord(key: string, id: string | undefined) {
  try {
    if (id) localStorage.setItem(recordKey(key), id);
    else localStorage.removeItem(recordKey(key));
  } catch {}
}

/** A put-away draft, with the saved squad it belongs to, so restoring it still updates that squad. */
export type Shelved = { squad: SquadState; record?: string };
const SHELF_MAX = 5;
export function readShelf(): Shelved[] {
  try {
    const v: unknown = JSON.parse(localStorage.getItem(SHELF_KEY) ?? "[]");
    return Array.isArray(v) ? v.flatMap((x: Shelved | null) => { const squad = valid(x?.squad); return squad ? [{ squad, record: x?.record }] : []; }).slice(0, SHELF_MAX) : [];
  } catch {
    return [];
  }
}
export function writeShelf(items: Shelved[]): Shelved[] {
  const next = items.slice(0, SHELF_MAX);
  try {
    if (next.length) localStorage.setItem(SHELF_KEY, JSON.stringify(next));
    else localStorage.removeItem(SHELF_KEY);
  } catch {}
  return next;
}
/** Adds a draft to the shelf unless there is nothing worth keeping: it is empty, already there, or exactly what a link opened. */
export function shelve(item: Shelved): Shelved[] {
  const shelf = readShelf();
  const opened = readDraft(OPENED_KEY);
  if (!hasPlayers(item.squad) || (opened && sameLineup(item.squad, opened)) || shelf.some((x) => sameLineup(x.squad, item.squad) && x.record === item.record)) return shelf;
  return writeShelf([item, ...shelf]);
}
