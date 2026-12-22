"use client";
import { useState } from "react";
import { Heart } from "lucide-react";
import { sendJson } from "@/lib/fetch-json";
import { cn } from "@/lib/utils";

export function LikeButton({ id, likes, liked }: { id: string; likes: number; liked: boolean }) {
  const [state, setState] = useState({ likes, liked });
  const [busy, setBusy] = useState(false);
  const toggle = async () => {
    if (busy) return;
    setBusy(true);
    const prev = state;
    setState({ liked: !prev.liked, likes: prev.likes + (prev.liked ? -1 : 1) });
    try {
      const d = await sendJson<{ liked: boolean; likes: number }>(`/api/squads/${id}/vote`, "POST");
      setState({ liked: d.liked, likes: d.likes });
    } catch {
      setState(prev);
    } finally {
      setBusy(false);
    }
  };
  return (
    <button
      type="button"
      onClick={toggle}
      aria-pressed={state.liked}
      aria-label={state.liked ? "Remove your like" : "Like this squad"}
      className={cn("flex h-11 min-w-14 items-center justify-center gap-1.5 rounded-lg border px-2.5 text-sm font-semibold tabular transition-colors", state.liked ? "border-accent bg-accent-soft text-accent" : "border-line text-ink-2 hover:bg-hover")}
    >
      <Heart className={cn("size-4", state.liked && "fill-current")} />
      {state.likes}
    </button>
  );
}
