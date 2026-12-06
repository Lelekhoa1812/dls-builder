"use client";
import { useCallback, useSyncExternalStore } from "react";

const KEY = "dls:favourites:v1";
const EVENT = "dls:favourites";
const EMPTY: number[] = [];
let snapshot: number[] | null = null;

function read(): number[] {
  if (snapshot) return snapshot;
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? "[]");
    snapshot = Array.isArray(v) ? v.filter((n) => Number.isInteger(n)) : [];
  } catch {
    snapshot = [];
  }
  return snapshot;
}
function write(ids: number[]) {
  snapshot = ids;
  try {
    localStorage.setItem(KEY, JSON.stringify(ids));
  } catch {}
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

/** Favourite player ids, kept on this device and synced across tabs. */
export function useFavourites() {
  const ids = useSyncExternalStore(subscribe, read, () => EMPTY);
  const toggle = useCallback((id: number) => {
    const cur = read();
    write(cur.includes(id) ? cur.filter((x) => x !== id) : [id, ...cur].slice(0, 200));
  }, []);
  const clear = useCallback(() => write([]), []);
  return { ids, has: (id: number) => ids.includes(id), toggle, clear };
}
