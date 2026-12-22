"use client";
import { Flag } from "lucide-react";
import { useState } from "react";
import { errorText, sendJson } from "@/lib/fetch-json";

/** Two taps: the first asks, so brushing past it on a phone never files a report. */
export function ReportButton({ id, name }: { id: string; name: string }) {
  const [state, setState] = useState<"idle" | "ask" | "busy" | "done">("idle");
  const [error, setError] = useState<string | null>(null);
  if (state === "done") return <span role="status" className="flex h-11 items-center text-sm text-ink-3">Reported</span>;
  if (state === "idle")
    return (
      <button type="button" onClick={() => setState("ask")} aria-label={`Report ${name}`} title="Report this squad" className="grid size-11 place-items-center rounded-lg text-ink-3 hover:bg-hover hover:text-ink">
        <Flag className="size-4" />
      </button>
    );
  return (
    <span className="flex items-center gap-1">
      {error && <span role="alert" className="text-sm text-danger">{error}</span>}
      <button
        type="button"
        autoFocus
        disabled={state === "busy"}
        onClick={async () => {
          setState("busy");
          setError(null);
          try {
            await sendJson(`/api/squads/${id}/report`, "POST");
            setState("done");
          } catch (e) {
            setError(errorText(e));
            setState("ask");
          }
        }}
        className="h-11 rounded-lg px-3 text-sm font-semibold text-danger hover:bg-hover disabled:opacity-60"
      >
        Report squad
      </button>
      <button type="button" onClick={() => { setState("idle"); setError(null); }} className="h-11 rounded-lg px-2 text-sm font-semibold text-ink-3 hover:text-ink">Cancel</button>
    </span>
  );
}
