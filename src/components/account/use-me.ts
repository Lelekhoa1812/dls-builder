"use client";
import { useEffect, useSyncExternalStore } from "react";
import { fetchJson } from "@/lib/fetch-json";

export type Me = { id: number; name: string; isAdmin: boolean };

// One shared answer for the whole page, so ten components asking "who is signed in?" make one request.
let me: Me | null | undefined;
let loading: Promise<Me | null | undefined> | null = null;
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());

/** null means "a guest"; undefined means the question could not be answered, which is not the same thing. */
export function loadMe(force = false): Promise<Me | null | undefined> {
  if (!force && me !== undefined) return Promise.resolve(me);
  if (!force && loading) return loading;
  const p = fetchJson<{ user: Me | null }>("/api/auth/me")
    .then((d) => {
      me = d.user;
      return me;
    })
    .catch(() => me)
    .finally(() => {
      if (loading === p) loading = null;
      emit();
    });
  loading = p;
  return p;
}
/** After signing in, signing out or renaming. */
export const refreshMe = () => loadMe(true);

const subscribe = (cb: () => void) => {
  listeners.add(cb);
  return () => listeners.delete(cb);
};
/** The signed-in user: undefined while unknown, null for a guest. */
export function useMe(): Me | null | undefined {
  const v = useSyncExternalStore(subscribe, () => me, () => undefined);
  useEffect(() => {
    void loadMe();
  }, []);
  return v;
}
