"use client";
import { Sparkles } from "lucide-react";
import dynamic from "next/dynamic";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { assistant } from "./assistant-store";

// The chat (AI SDK, markdown, tool cards) is only downloaded when it is first needed.
const Panel = dynamic(() => import("./ai-chat").then((m) => m.AiChatPanel), { ssr: false });

/**
 * The squad assistant, held above the pages so that leaving the builder or closing the chat never ends its work. Away from
 * the builder its changes go to the saved draft, which the builder shows on return.
 */
export function AssistantHost() {
  const onBuilder = usePathname() === "/squad-builder";
  const { controller, busy } = useSyncExternalStore(assistant.subscribe, assistant.get, assistant.getServer);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);
  const [everOpened, setEverOpened] = useState(false);
  // A reply cut off by a reload is picked up without waiting for the panel to be opened.
  const unfinished = useSyncExternalStore(assistant.subscribe, assistant.unfinished, () => false);
  // Once needed for a reply picked up after a reload, the panel stays: its builder steps may still be running.
  const [resumed, setResumed] = useState(false);
  if (unfinished && !resumed) setResumed(true);
  useEffect(() => {
    if (!open && everOpened) triggerRef.current?.focus({ preventScroll: true });
  }, [open, everOpened]);
  if (!controller) return null;
  const elsewhere = !onBuilder && !open && busy;
  return (
    <>
      {!open && (onBuilder || elsewhere) && (
        <button
          ref={triggerRef}
          type="button"
          onClick={() => {
            setOpen(true);
            setEverOpened(true);
          }}
          aria-label={busy ? "Open the squad assistant, it is working" : "Open the squad assistant"}
          aria-haspopup="dialog"
          className={`fixed right-5 z-[55] grid size-14 place-items-center rounded-full bg-accent text-accent-ink shadow-[0_8px_28px_rgba(0,0,0,0.45)] ring-1 ring-black/10 transition-transform hover:scale-105 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent max-lg:right-4 max-lg:size-11 max-lg:rounded-lg ${onBuilder ? "bottom-5 max-lg:bottom-[max(12px,env(safe-area-inset-bottom))]" : "bottom-24"}`}
        >
          <Sparkles className="size-6" />
          {busy && <span aria-hidden className="absolute -right-1 -top-1 size-3.5 animate-pulse rounded-full border-2 border-panel bg-great" />}
          <span className="sr-only">Ask the AI assistant</span>
        </button>
      )}
      {(everOpened || resumed) && <Panel controller={controller} isOpen={open} onClose={() => setOpen(false)} />}
    </>
  );
}
