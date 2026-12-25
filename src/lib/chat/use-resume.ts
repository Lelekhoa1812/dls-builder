"use client";
import { useEffect, useRef } from "react";
import { pendingRun } from "./resumable";

// One reconnect per chat at a time: a second would abort the first, which reads as the user pressing Stop.
const resuming = new Set<string>();
function once(chat: string, resumeStream: () => Promise<void>) {
  if (resuming.has(chat)) return false;
  resuming.add(chat);
  void resumeStream().finally(() => resuming.delete(chat));
  return true;
}

/**
 * Picks an unfinished reply back up: once after the saved chat is restored (a reload), and whenever a broken connection can
 * be retried (the page is visible again, the network is back, or shortly after it dropped).
 */
export function useResume(chat: string, { ready, status, clearError, resumeStream }: { ready: boolean; status: string; clearError: () => void; resumeStream: () => Promise<void> }) {
  const restored = useRef(false);
  const tries = useRef(0);
  useEffect(() => {
    if (!ready || restored.current) return;
    restored.current = true;
    if (status === "ready" && pendingRun(chat)) once(chat, resumeStream);
  }, [ready, chat, status, resumeStream]);

  useEffect(() => {
    if (status === "streaming") tries.current = 0;
    if (status !== "error" || !pendingRun(chat)) return;
    const retry = () => {
      if (document.visibilityState !== "visible" || !navigator.onLine || !pendingRun(chat)) return;
      if (resuming.has(chat)) return;
      tries.current += 1;
      clearError();
      once(chat, resumeStream);
    };
    // A few quick retries, then only when something changes.
    const timer = tries.current < 3 ? setTimeout(retry, 1500 * (tries.current + 1)) : undefined;
    document.addEventListener("visibilitychange", retry);
    window.addEventListener("online", retry);
    return () => {
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", retry);
      window.removeEventListener("online", retry);
    };
  }, [status, chat, clearError, resumeStream]);
}
