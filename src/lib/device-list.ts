"use client";
import { useSyncExternalStore } from "react";

/** A small list kept in this browser and shared by every component and tab that reads it. */
export function deviceList<T>(key: string, max: number, valid: (x: unknown) => x is T) {
  const EMPTY: T[] = [];
  let snap: T[] | null = null;
  const subs = new Set<() => void>();
  const get = (): T[] => {
    if (snap) return snap;
    try {
      const v: unknown = JSON.parse(localStorage.getItem(key) ?? "[]");
      snap = Array.isArray(v) ? v.filter(valid).slice(0, max) : [];
    } catch {
      snap = [];
    }
    return snap;
  };
  const set = (next: T[]) => {
    snap = next.slice(0, max);
    try {
      localStorage.setItem(key, JSON.stringify(snap));
    } catch {}
    subs.forEach((f) => f());
  };
  const subscribe = (cb: () => void) => {
    const onStorage = (e: StorageEvent) => {
      if (e.key !== key) return;
      snap = null;
      cb();
    };
    subs.add(cb);
    window.addEventListener("storage", onStorage);
    return () => {
      subs.delete(cb);
      window.removeEventListener("storage", onStorage);
    };
  };
  return { get, set, use: () => useSyncExternalStore(subscribe, get, () => EMPTY) };
}
