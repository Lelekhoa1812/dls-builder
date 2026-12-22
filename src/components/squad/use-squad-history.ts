"use client";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { SquadState } from "@/lib/dls/squad";

type Step = { squad: SquadState; label: string };
const MAX = 60;
/** Typing a name is one step, not one per letter. */
const MERGE_MS = 1500;

/**
 * The squad with undo and redo. Every change, by hand or by the assistant, goes through `change` with a label that says what
 * it was. The current squad is also readable straight away through `get`, before React has re-rendered.
 */
export function useSquadHistory(initial: () => SquadState) {
  const [squad, setSquad] = useState<SquadState>(initial);
  const [labels, setLabels] = useState<{ undo: string | null; redo: string | null }>({ undo: null, redo: null });
  const current = useRef(squad);
  const past = useRef<Step[]>([]);
  const future = useRef<Step[]>([]);
  const lastAt = useRef(0);
  const listeners = useRef(new Set<() => void>());

  const show = useCallback((next: SquadState) => {
    current.current = next;
    setSquad(next);
    setLabels({ undo: past.current.at(-1)?.label ?? null, redo: future.current.at(-1)?.label ?? null });
  }, []);
  // The chat shows its own Undo button; tell it once the new state is on screen.
  useEffect(() => {
    listeners.current.forEach((l) => l());
  }, [labels, squad]);

  return useMemo(
    () => ({
      squad,
      labels,
      actions: {
        get: () => current.current,
        change: (next: SquadState | ((s: SquadState) => SquadState), label: string, merge = false) => {
          const before = current.current;
          const after = typeof next === "function" ? next(before) : next;
          if (after === before) return;
          const now = Date.now();
          if (!(merge && past.current.at(-1)?.label === label && now - lastAt.current < MERGE_MS)) past.current = [...past.current.slice(-(MAX - 1)), { squad: before, label }];
          lastAt.current = now;
          future.current = [];
          show(after);
        },
        /** Replaces the squad without a step: restoring the draft on load is not something to undo. */
        load: (next: SquadState) => {
          past.current = [];
          future.current = [];
          show(next);
        },
        undo: () => {
          const step = past.current.pop();
          if (!step) return null;
          future.current.push({ squad: current.current, label: step.label });
          lastAt.current = 0;
          show(step.squad);
          return step.label;
        },
        redo: () => {
          const step = future.current.pop();
          if (!step) return null;
          past.current.push({ squad: current.current, label: step.label });
          lastAt.current = 0;
          show(step.squad);
          return step.label;
        },
        undoLabel: () => past.current.at(-1)?.label ?? null,
        depth: () => past.current.length,
        subscribe: (cb: () => void) => {
          listeners.current.add(cb);
          return () => void listeners.current.delete(cb);
        },
      },
    }),
    [squad, labels, show],
  );
}
