"use client";
import { Sparkles } from "lucide-react";
import dynamic from "next/dynamic";
import { useEffect, useState } from "react";
import type { BuilderController } from "@/lib/chat/client-tools";

// The chat (AI SDK, markdown, tool cards) is only downloaded the first time the button is pressed.
const Panel = dynamic(() => import("./ai-chat").then((m) => m.AiChatPanel), { ssr: false });

/** The sparkle button. The chat loads on first open and then stays mounted, so closing it never loses the conversation. */
export function AiChatLauncher({ controller }: { controller: BuilderController }) {
  const [open, setOpen] = useState(false);
  const [everOpened, setEverOpened] = useState(false);
  // Lets the builder reserve the chat's column while it is open, so the picker's filters are not covered.
  useEffect(() => {
    const root = document.documentElement;
    if (open) root.dataset.assistant = "open";
    else delete root.dataset.assistant;
    return () => {
      delete root.dataset.assistant;
    };
  }, [open]);
  return (
    <>
      {!open && (
        <button
          type="button"
          onClick={() => {
            setOpen(true);
            setEverOpened(true);
          }}
          aria-label="Open the squad assistant"
          aria-haspopup="dialog"
          className="fixed bottom-5 right-5 z-[55] grid size-14 place-items-center rounded-full bg-accent text-accent-ink shadow-[0_8px_28px_rgba(0,0,0,0.45)] ring-1 ring-black/10 transition-transform hover:scale-105 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent max-lg:bottom-4 max-lg:right-4"
        >
          <Sparkles className="size-6" />
          <span className="sr-only">Ask the AI assistant</span>
        </button>
      )}
      {everOpened && (
        <div hidden={!open}>
          <Panel controller={controller} onClose={() => setOpen(false)} />
        </div>
      )}
    </>
  );
}
