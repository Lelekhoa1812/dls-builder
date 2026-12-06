"use client";
import { useState } from "react";

export function ReviewActions({ id }: { id: number }) {
  const [done, setDone] = useState<string | null>(null);
  const act = async (action: "approve" | "hide" | "delete") => {
    const r = await fetch(`/api/admin/reviews/${id}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action }) });
    setDone(r.ok ? `${action}d` : "failed");
  };
  if (done) return <span className="text-sm text-ink-3">{done}</span>;
  const btn = "h-8 rounded-lg border border-line px-3 text-sm font-semibold hover:bg-hover";
  return (
    <div className="flex gap-2">
      <button onClick={() => act("approve")} className={btn}>Approve</button>
      <button onClick={() => act("hide")} className={btn}>Hide</button>
      <button onClick={() => act("delete")} className={`${btn} text-danger`}>Delete</button>
    </div>
  );
}
