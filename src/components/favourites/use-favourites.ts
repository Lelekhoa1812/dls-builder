"use client";
import { useEffect, useSyncExternalStore } from "react";
import { loadMe } from "@/components/account/use-me";
import { FAVOURITES_MAX } from "@/lib/dls/limits";
import { fetchJson, sendJson } from "@/lib/fetch-json";

const KEY = "dls:favourites:v1";
/** Id of the account this device's list belongs to. Absent for guests. */
const OWNER = "dls:favourites:owner";
/** Changes made here that the account has not confirmed yet. */
const PENDING = "dls:favourites:pending";
const EVENT = "dls:favourites";
/** Carries a message for the person as its detail. */
export const NOTICE = "dls:favourites:notice";
const tell = (text: string) => window.dispatchEvent(new CustomEvent(NOTICE, { detail: text }));
const EMPTY: number[] = [];
let snapshot: number[] | null = null;

const store = {
  get: (k: string) => {
    try {
      return localStorage.getItem(k);
    } catch {
      return null;
    }
  },
  set: (k: string, v: string | null) => {
    try {
      if (v === null) localStorage.removeItem(k);
      else localStorage.setItem(k, v);
    } catch {}
  },
};

function read(): number[] {
  if (snapshot) return snapshot;
  try {
    const v = JSON.parse(store.get(KEY) ?? "[]");
    snapshot = Array.isArray(v) ? v.filter((n) => Number.isSafeInteger(n) && n > 0) : [];
  } catch {
    snapshot = [];
  }
  return snapshot!;
}
function write(ids: number[]) {
  snapshot = ids;
  store.set(KEY, JSON.stringify(ids));
  window.dispatchEvent(new Event(EVENT));
}
function subscribe(cb: () => void) {
  const onStorage = (e: StorageEvent) => {
    if (e.key === KEY) {
      snapshot = null;
      cb();
    }
  };
  window.addEventListener(EVENT, cb);
  window.addEventListener("storage", onStorage);
  return () => {
    window.removeEventListener(EVENT, cb);
    window.removeEventListener("storage", onStorage);
  };
}

type Change = { clear?: boolean; add: number[]; remove: number[] };
const readPending = (): Change | null => {
  try {
    const c = JSON.parse(store.get(PENDING) ?? "null") as Change | null;
    return c && Array.isArray(c.add) && Array.isArray(c.remove) ? c : null;
  } catch {
    return null;
  }
};
/** Notes a change before sending it, so one made offline, or in a tab that was closed too soon, still arrives later. */
function note(change: Partial<Change>) {
  const c = change.clear ? { clear: true, add: [], remove: [] } : (readPending() ?? { add: [], remove: [] });
  const [add, remove] = [change.add ?? [], change.remove ?? []];
  c.add = [...add, ...c.add.filter((x) => !add.includes(x) && !remove.includes(x))].slice(0, FAVOURITES_MAX);
  c.remove = [...remove, ...c.remove.filter((x) => !add.includes(x) && !remove.includes(x))].slice(0, FAVOURITES_MAX);
  store.set(PENDING, JSON.stringify(c));
  void flush();
}

/**
 * Brings this device and the account into line. A guest's list is merged into the account the first time; after that the
 * account is the truth, plus whatever is still pending here. A list that belongs to someone else is never merged.
 */
async function match() {
  let me = await loadMe();
  // Signed in from another tab: this one still thinks it is a guest.
  if (me === null && store.get(OWNER)) me = await loadMe(true);
  if (me === undefined) return;
  const owner = store.get(OWNER);
  if (me === null) {
    // For a guest the list itself is everything. If the sign-in ran out, keep what is pending for the next one.
    if (!owner) store.set(PENDING, null);
    return;
  }
  for (let tries = 0; tries < 5; tries++) {
    const mine = owner === String(me.id) || (tries > 0 && store.get(OWNER) === String(me.id));
    const guest = !owner && !mine;
    const before = store.get(PENDING);
    const change = guest ? { add: read(), remove: [] } : mine ? readPending() : null;
    const send = change && (change.clear || change.add.length || change.remove.length);
    const d = send ? await sendJson<{ ids: number[] }>("/api/favourites", "POST", change) : await fetchJson<{ ids: number[] }>("/api/favourites");
    store.set(OWNER, String(me.id));
    if (store.get(PENDING) === before) {
      store.set(PENDING, null);
      const left = guest ? change!.add.filter((id) => !d.ids.includes(id)).length : 0;
      write(d.ids);
      if (left && d.ids.length >= FAVOURITES_MAX) tell(`Your account holds ${FAVOURITES_MAX} favourites, so ${left} from this device did not fit.`);
      return;
    }
    // Something changed while that was on its way. Repeating a change is harmless, so send the lot again.
  }
}
let running: Promise<void> | null = null;
let again = false;
function flush(): Promise<void> {
  if (running) {
    again = true;
    return running;
  }
  running = match()
    .catch(() => {}) // Still pending, so the next change or page load tries again.
    .finally(() => {
      running = null;
      if (again) {
        again = false;
        void flush();
      }
    });
  return running;
}

let synced = false;
/** Once per page load. */
function sync() {
  if (synced) return;
  synced = true;
  void flush();
}
/** Call after signing in, so the list is matched without a page reload. */
export const resyncFavourites = () => void flush();
/** Call on sign-out: the list belongs to the account, not to whoever uses this device next. */
export function forgetFavourites() {
  store.set(OWNER, null);
  store.set(PENDING, null);
  write([]);
}

/** A full list says so. Nothing already on it is dropped to make room. */
const toggle = (id: number) => {
  const cur = read();
  const on = cur.includes(id);
  if (!on && cur.length >= FAVOURITES_MAX) return tell(`Favourites is full at ${FAVOURITES_MAX} players. Remove one to add another.`);
  write(on ? cur.filter((x) => x !== id) : [id, ...cur]);
  note(on ? { remove: [id] } : { add: [id] });
};
const clear = () => {
  write([]);
  note({ clear: true });
};
const restore = (ids: number[]) => {
  write(ids);
  note({ add: ids });
};

/** Favourite player ids: kept on this device, and matched with the account when signed in. */
export function useFavourites() {
  const ids = useSyncExternalStore(subscribe, read, () => EMPTY);
  useEffect(sync, []);
  return { ids, has: (id: number) => ids.includes(id), toggle, clear, restore };
}
