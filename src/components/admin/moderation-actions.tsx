"use client";
import { useState } from "react";
import { errorText, sendJson } from "@/lib/fetch-json";

type Action = "approve" | "hide" | "delete";
const DONE: Record<Action, string> = { approve: "Approved", hide: "Hidden", delete: "Deleted" };

export function ModerationActions({ kind, id, name }: { kind: "reviews" | "squads"; id: number | string; name: string }) {
  const [state, setState] = useState<{ done?: string; error?: string; busy?: boolean }>({});
  const act = async (action: Action) => {
    if (action === "delete" && !confirm(`Delete ${name}? This can't be undone.`)) return;
    setState({ busy: true });
    try {
      if (kind === "squads" && action === "delete") await sendJson(`/api/squads/${id}`, "DELETE");
      else await sendJson(`/api/admin/${kind}/${id}`, "POST", { action });
      setState({ done: DONE[action] });
    } catch (e) {
      setState({ error: errorText(e) });
    }
  };
  if (state.done) return <span role="status" className="flex h-11 items-center text-sm text-ink-3">{state.done}</span>;
  const btn = "h-11 rounded-lg border border-line px-3 text-sm font-semibold hover:bg-hover disabled:opacity-60";
  return (
    <div className="flex flex-wrap items-center gap-2">
      <button disabled={state.busy} onClick={() => act("approve")} className={btn}>Approve</button>
      <button disabled={state.busy} onClick={() => act("hide")} className={btn}>Hide</button>
      <button disabled={state.busy} onClick={() => act("delete")} className={`${btn} text-danger`}>Delete</button>
      {state.error && <span role="alert" className="text-sm text-danger">{state.error}</span>}
    </div>
  );
}
