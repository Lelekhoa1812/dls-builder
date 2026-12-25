"use client";
import { useChat } from "@ai-sdk/react";
import { DefaultChatTransport, isToolUIPart, getToolName, lastAssistantMessageIsCompleteWithToolCalls, type UIMessage } from "ai";
import { ArrowDown, ArrowUp, SquarePen, Sparkles, Square, Undo2, X } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { addPlayerToSquad, exactApply, isClientTool, mirrorSearchToPicker, runClientTool, serialQueue, snapshotSquad, summarise, type BuilderController, type PickerFilters, type PickerState } from "@/lib/chat/client-tools";
import { CONTINUE_TEXT, RETRY_MARK, SEND_LIMIT, STATE_MARK, SUMMARY_MARK, STEER_READONLY_TEXT, hiddenUserText, isReadonlySteer, leakedToolCall, loadSquadSnapshots, safeToSteer, saveSquadSnapshots, trimSnapshots, truncateBefore, unfinishedTurn, boundHistory, modelHistory, hasStuckTool, isAsking, lastTypedIndex, loadChat, resumePoint, sanitizeStored, saveChat, slimMessages, toolCallsThisTurn } from "@/lib/chat/history";
import type { SquadState } from "@/lib/dls/squad";

/** What a rewind puts back: the squad and the picker filters as they were just before a message. */
import { loadMission, missionLine, saveMission, type Mission } from "@/lib/chat/mission";
import { cn } from "@/lib/utils";
import { lockBodyScroll } from "@/lib/body-scroll-lock";
import { cancelRun, pendingRun, resumable, settleRun } from "@/lib/chat/resumable";
import { useResume } from "@/lib/chat/use-resume";
import { assistant } from "./assistant-store";
import { MessageView } from "./message-view";
import { QuestionDock, type AskQuestion } from "./question-dock";
/** Searches whose filters the picker shows: every server tool that searches with the assistant's filters. */
/** A saved squad snapshot: the squad and the picker filters as they were before a message. */
type Snap = { squad: SquadState; picker: PickerState | null };
const MIRRORED_TOOLS = new Set(["search_players", "suggest_for_slot", "plan_lineup", "build_squad", "optimize_xi"]);

const SUGGESTIONS = [
  "Build me a balanced 4-3-3 from the best players, then tell me the weakest link",
  "Find the fastest wingers with 90+ speed",
  "Explain exactly how the team and name filters match",
  "Which formation suits my current squad best?",
];
const MAX_AUTO_TOOL_CALLS = 200;
const RAN_KEY = "dls:ai-chat-ran:v1";
const ranTools = (): Record<string, unknown> => {
  try {
    return JSON.parse(localStorage.getItem(RAN_KEY) ?? "{}") as Record<string, unknown>;
  } catch {
    return {};
  }
};
const rememberTool = (id: string, output: unknown) => {
  try {
    localStorage.setItem(RAN_KEY, JSON.stringify(Object.fromEntries([...Object.entries(ranTools()), [id, output]].slice(-12))));
  } catch {}
};
/** One stretch of assistant work. Stop and New chat cancel it, so a builder edit still loading is dropped. */
type Run = { cancelled: boolean; running: number };
const newRun = (): Run => ({ cancelled: false, running: 0 });
const STOPPED = "Stopped by the user before it was applied.";

// The request body is built at send time from this bridge, so it always carries the live squad, including on automatic follow-up rounds.
const bridge: { controller: BuilderController | null } = { controller: null };
const transport = new DefaultChatTransport({
  api: "/api/chat",
  ...resumable("squad"),
  prepareSendMessagesRequest: ({ messages }) => ({
    body: { messages: boundHistory(slimMessages(modelHistory(messages)), SEND_LIMIT), squad: bridge.controller ? snapshotSquad(bridge.controller.getSquad()) : undefined },
  }),
});

function stateBlock(c: BuilderController, mission: Mission | null) {
  const s = summarise(c.getSquad());
  return `${STATE_MARK}\nname: ${s.name} | formation: ${s.formation} | filled ${s.filled}/11 | OVR ${s.ratings.overall ?? "-"} | out of position ${s.outOfPosition}\n${s.slots.join("\n")}\nbench: ${s.bench.join("; ") || "empty"}\n${missionLine(mission)}`;
}

function errorText(e: Error) {
  try {
    const j = JSON.parse(e.message) as { error?: string };
    if (j.error) return j.error;
  } catch {}
  // Each browser words a dropped connection differently.
  if (/failed to fetch|load failed|networkerror|network error|connection was lost/i.test(e.message)) return "The connection dropped. Check you're online, then try again.";
  return e.message && e.message.length < 200 ? e.message : "Something went wrong. Please try again.";
}

export function AiChatPanel({ controller, isOpen, onClose }: { controller: BuilderController; isOpen: boolean; onClose: () => void }) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  // Native modal focus containment on phones; a floating, nonmodal window on desktop.
  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (!isOpen) { dialog.close(); return; }
    const desktop = window.matchMedia("(min-width: 640px)");
    let unlock: (() => void) | undefined;
    const sync = () => {
      unlock?.();
      unlock = undefined;
      dialog.close();
      if (desktop.matches) dialog.show();
      else dialog.showModal();
      if (!desktop.matches) unlock = lockBodyScroll();
      dialog.querySelector<HTMLButtonElement>('[aria-label="Close assistant"]')?.focus({ preventScroll: true });
    };
    sync();
    desktop.addEventListener("change", sync);
    return () => {
      desktop.removeEventListener("change", sync);
      dialog.close();
      unlock?.();
    };
  }, [isOpen]);
  const ctl = useRef(controller);
  useEffect(() => {
    ctl.current = controller;
    bridge.controller = controller;
  });
  const [mission, setMission] = useState<Mission | null>(null);
  const missionRef = useRef<Mission | null>(null);
  const [input, setInput] = useState("");
  const [hydrated, setHydrated] = useState(false);
  const [undoLabel, setUndoLabel] = useState<string | null>(null);
  useEffect(() => controller.onHistory?.(() => setUndoLabel(controller.undoLabel())), [controller]);
  const [flash, setFlash] = useState<string | null>(null);
  const queue = useRef<Promise<unknown>>(Promise.resolve());
  const run = useRef<Run>(newRun());
  const [working, setWorking] = useState(false); // a builder tool is running in this browser
  const [stopped, setStopped] = useState(false);
  const retried = useRef<string | null>(null);
  // The summary of a compacted chat lives in its first message: a rewind to that message must not lose it.
  const carried = useRef<{ type: "text"; text: string } | null>(null);
  // A follow-up typed while the assistant works ("steer"): applied at the next safe point, then sent as its own turn.
  const steerRef = useRef<string | null>(null);
  const [steer, setSteer] = useState<string | null>(null);
  // The squad as it was just before each sent message, keyed by message id, so Edit and Rewind can put the builder back.
  const squads = useRef<Record<string, Snap>>({});
  // After a rewind nothing is sent on its own until the user sends again, so no automatic nudge.
  const quiet = useRef(false);
  const scroller = useRef<HTMLDivElement>(null);
  const stick = useRef(true);
  const [away, setAway] = useState(false);
  const inputRef = useRef<HTMLTextAreaElement>(null);

  // The tool handler runs outside render, so it reads the newest messages from here.
  const latest = useRef<Parameters<typeof exactApply>[1]>([]);
  const { messages, setMessages, sendMessage, addToolOutput, status, error, stop, regenerate, resumeStream, clearError } = useChat({
    id: "dls-squad-assistant",
    transport,
    // A finished reply needs no picking up later.
    onFinish: ({ isDisconnect }) => {
      if (!isDisconnect) settleRun("squad");
    },
    sendAutomaticallyWhen: (o) => !run.current.cancelled && lastAssistantMessageIsCompleteWithToolCalls(o) && toolCallsThisTurn(o.messages) < MAX_AUTO_TOOL_CALLS,
    onToolCall: ({ toolCall }) => {
      if (toolCall.dynamic) return;
      const name = toolCall.toolName as string;
      if (name === "ask_user" || !isClientTool(name)) return;
      // Builder edits run one at a time so parallel tool calls can't overwrite each other.
      const mine = run.current;
      mine.running += 1;
      setWorking(true);
      const live = () => {
        if (mine.cancelled) throw new Error(STOPPED);
        return ctl.current;
      };
      queue.current = queue.current.then(async () => {
        if (mine.cancelled) return;
        let result: object;
        try {
          const c: BuilderController = { ...ctl.current, getSquad: () => ctl.current.getSquad(), setSquad: (s, l) => live().setSquad(s, l), undo: () => live().undo(), showInPicker: (o) => live().showInPicker(o) };
          const args = name === "apply_lineup" ? exactApply(toolCall.input, latest.current) : toolCall.input;
          // A reply replayed after a reload asks for steps already done: hand back what they returned instead of repeating them.
          const done = ranTools();
          result = { output: done[toolCall.toolCallId] ?? (await runClientTool(name, args, c)) };
          rememberTool(toolCall.toolCallId, (result as { output: unknown }).output);
        } catch (e) {
          result = { state: "output-error", errorText: e instanceof Error ? e.message.slice(0, 300) : "Failed" };
        }
        mine.running -= 1;
        if (mine.cancelled) return;
        if (!mine.running) setWorking(false);
        addToolOutput({ tool: name, toolCallId: toolCall.toolCallId, ...result } as never);
        setUndoLabel(ctl.current.undoLabel());
      });
    },
  });
  useEffect(() => {
    latest.current = messages as never;
  }, [messages]);

  // Restore the conversation and the mission once, after mount.
  useEffect(() => {
    const stored = loadChat();
    if (stored.length) setMessages(stored);
    // Work that was stopped or cut off stays that way until the user says something.
    quiet.current = true;
    const cutOff = stored.length > 0 && !isAsking(stored) && lastAssistantMessageIsCompleteWithToolCalls({ messages: stored });
    // Snapshots saved before the picker was included hold only the squad.
    squads.current = Object.fromEntries(Object.entries(loadSquadSnapshots<Snap | SquadState>()).map(([k, v]) => [k, "squad" in v ? v : { squad: v, picker: null }]));
    const m = loadMission();
    missionRef.current = m;
    /* eslint-disable react-hooks/set-state-in-effect -- localStorage only exists after mount; restoring must follow hydration */
    setMission(m);
    setStopped(cutOff);
    setUndoLabel(controller.undoLabel());
    setHydrated(true);
    /* eslint-enable react-hooks/set-state-in-effect */
    const onMission = () => {
      const next = loadMission();
      missionRef.current = next;
      setMission(next);
    };
    window.addEventListener("dls:mission", onMission);
    return () => window.removeEventListener("dls:mission", onMission);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- one-time restore
  }, []);

  // Persist after each completed response.
  useEffect(() => {
    if (!hydrated) return;
    // Saved as soon as it is sent, so a reload mid-reply still has the question to attach the answer to.
    if (status === "submitted") return saveChat(messages);
    if (status !== "ready" && status !== "error") return;
    // A broken reply that can still be picked up is left as it is.
    if (status === "error" && pendingRun("squad")) return;
    const idle = run.current.cancelled || run.current.running === 0;
    if (idle && hasStuckTool(messages)) {
      setMessages(sanitizeStored(messages, true));
      return;
    }
    saveChat(messages);
    // A tool call written as plain text never ran: nudge the model once per user turn to make it properly.
    const last = messages[messages.length - 1];
    const turnId = messages[lastTypedIndex(messages)]?.id ?? "";
    // Never over a waiting question, after Stop, or ahead of something the user has queued.
    if (!idle || run.current.cancelled || status !== "ready" || steerRef.current || quiet.current || isAsking(messages)) return;
    if (leakedToolCall(last)) {
      if (retried.current === turnId) return;
      retried.current = turnId;
      void sendMessage({ role: "user", parts: [{ type: "text", text: `${RETRY_MARK} Your last tool call was written as plain text and did not run. Make it again through the tool interface, using only real ids from earlier tool results (never invent ids).` }, { type: "text", text: stateBlock(ctl.current, missionRef.current) }] });
    } else if (unfinishedTurn(messages)) {
      // The reply announced a next step and stopped: prompt it once to finish in this turn.
      void sendMessage({ role: "user", parts: [{ type: "text", text: CONTINUE_TEXT }, { type: "text", text: stateBlock(ctl.current, missionRef.current) }] });
    }
  }, [messages, status, working, hydrated, setMessages, sendMessage]);

  // Every filter the assistant applies on the server is also set in the picker's own filters, so the UI shows what it searched.
  // Searches already in the saved chat are not replayed: the picker keeps the filters the user last left.
  const mirrored = useRef<Set<string> | null>(null);
  const pickerQueue = useRef(serialQueue());
  useEffect(() => {
    if (!hydrated) return;
    if (!mirrored.current) {
      mirrored.current = new Set(messages.flatMap((m) => m.parts.filter(isToolUIPart).map((p) => p.toolCallId)));
      return;
    }
    for (const m of messages) {
      if (m.role !== "assistant") continue;
      for (const p of m.parts) {
        if (!isToolUIPart(p) || p.state !== "output-available" || mirrored.current.has(p.toolCallId)) continue;
        const name = getToolName(p);
        // plan_lineup and build_squad search every position with the same filters; the picker shows them as all positions.
        if (!MIRRORED_TOOLS.has(name)) continue;
        // A search that did not run (unmatched name, nothing searched) must not change the picker.
        if ((p.output as { problem?: unknown } | undefined)?.problem) continue;
        mirrored.current.add(p.toolCallId);
        const input = p.input as PickerFilters & { slot?: number };
        const slot = name === "suggest_for_slot" ? input.slot : undefined;
        void pickerQueue.current(() => mirrorSearchToPicker(input, ctl.current, slot)).catch((e) => console.warn("picker mirror failed", e));
      }
    }
  }, [messages, hydrated]);

  useEffect(() => {
    if (stick.current && scroller.current) scroller.current.scrollTop = scroller.current.scrollHeight;
  }, [messages, status, error]);

  const busy = status === "submitted" || status === "streaming" || working;

  // A question waiting for the user: the last assistant message has an ask_user call with no answer yet.
  const pending = (() => {
    const last = messages[messages.length - 1];
    if (!last || last.role !== "assistant") return null;
    for (const p of last.parts) {
      if (isToolUIPart(p) && getToolName(p as never) === "ask_user" && p.state === "input-available") {
        const qs = (p.input as { questions?: AskQuestion[] } | undefined)?.questions;
        if (qs?.length) return { toolCallId: p.toolCallId, questions: qs };
      }
    }
    return null;
  })();

  const queueSteer = (t: string) => {
    const next = steerRef.current ? `${steerRef.current}\n${t}` : t;
    steerRef.current = next.slice(0, 2000);
    setSteer(steerRef.current);
    setInput("");
    inputRef.current?.focus();
  };
  const cancelSteer = () => {
    steerRef.current = null;
    setSteer(null);
    inputRef.current?.focus();
  };

  const startRun = useCallback(() => {
    run.current.cancelled = true;
    run.current = newRun();
    queue.current = Promise.resolve();
    setWorking(false);
    setStopped(false);
  }, []);
  const stopRun = () => {
    run.current.cancelled = true;
    queue.current = Promise.resolve();
    setWorking(false);
    setStopped(true);
    // A follow-up still waiting goes back to the box: Stop must not send it.
    const queued = steerRef.current;
    if (queued) {
      steerRef.current = null;
      setSteer(null);
      setInput((v) => (v ? `${queued}\n${v}` : queued).slice(0, 2000));
    }
    void stop();
  };
  useEffect(() => {
    assistant.setBusy(status === "submitted" || status === "streaming" || working);
  }, [status, working]);
  useResume("squad", { ready: hydrated, status, clearError, resumeStream });

  // Every message the user sends keeps the squad as it was just before it, so Rewind and Edit can restore the builder.
  const sendUser = useCallback(
    (parts: { type: "text"; text: string }[]) => {
      const id = crypto.randomUUID();
      squads.current = trimSnapshots({ ...squads.current, [id]: { squad: ctl.current.getSquad(), picker: ctl.current.getPicker?.() ?? null } });
      saveSquadSnapshots(squads.current);
      quiet.current = false;
      startRun();
      const all = carried.current ? [carried.current, ...parts] : parts;
      carried.current = null;
      void sendMessage({ id, role: "user", parts: all });
    },
    [sendMessage, startRun],
  );

  // Deliver a steer: stop the run once no tool is mid-flight, then send the follow-up as the next turn.
  useEffect(() => {
    const text = steerRef.current;
    if (!text || pending) return;
    if (status === "submitted" || status === "streaming") {
      if (safeToSteer(messages)) stop();
      return;
    }
    if ((status === "ready" || status === "error") && !working) {
      steerRef.current = null;
      // eslint-disable-next-line react-hooks/set-state-in-effect -- delivering a queued message when the run it waited for ends
      setSteer(null);
      clearError();
      stick.current = true;
      // "Stop / just tell me" steers answer in text only; anything else is a normal instruction the assistant can act on.
      const readonly = isReadonlySteer(text) ? [{ type: "text" as const, text: STEER_READONLY_TEXT }] : [];
      sendUser([{ type: "text", text: text.slice(0, 2000) }, { type: "text", text: stateBlock(ctl.current, missionRef.current) }, ...readonly]);
    }
  }, [messages, status, working, pending, steer, stop, sendUser, clearError]);

  const send = useCallback(
    (text: string) => {
      const t = text.trim();
      if (!t || pending) return;
      if (busy) {
        queueSteer(t);
        return;
      }
      setInput("");
      stick.current = true;
      clearError();
      sendUser([{ type: "text", text: t.slice(0, 2000) }, { type: "text", text: stateBlock(ctl.current, missionRef.current) }]);
    },
    [busy, pending, sendUser, clearError],
  );

  // Rewind to just before a sent message: drop it and everything after, and put the builder back as it was then.
  const rewindTo = (id: string): boolean => {
    const before = truncateBefore(messages, id);
    if (!before) return false;
    const summary = messages[before.length].parts.find((p) => p.type === "text" && p.text.startsWith(SUMMARY_MARK));
    if (summary?.type === "text") carried.current = { type: "text", text: summary.text };
    cancelRun("squad");
    const snap = squads.current[id];
    if (snap?.picker) ctl.current.setPicker?.(snap.picker);
    if (snap && JSON.stringify(snapshotSquad(snap.squad)) !== JSON.stringify(snapshotSquad(ctl.current.getSquad()))) {
      ctl.current.setSquad(snap.squad, "Rewind");
      setUndoLabel(ctl.current.undoLabel());
    }
    steerRef.current = null;
    setSteer(null);
    quiet.current = true;
    stick.current = true;
    clearError();
    setStopped(false);
    setMessages(before);
    return true;
  };
  // Edit: rewind to the message, then resend the edited text from that point.
  const editFrom = (id: string, text: string) => {
    if (busy || pending || !rewindTo(id)) return;
    clearError();
    sendUser([{ type: "text", text: text.slice(0, 2000) }, { type: "text", text: stateBlock(ctl.current, missionRef.current) }]);
  };
  // Rewind: go back to the message and put its text in the box, so the user can change it and send.
  const rewind = (id: string) => {
    if (busy || pending) return;
    const m = messages.find((x) => x.id === id);
    const text = m ? m.parts.map((p) => (p.type === "text" && !hiddenUserText(p.text) ? p.text : "")).join("") : "";
    if (!rewindTo(id)) return;
    setInput(text);
    setFlash("Rewound. Change the message and send when ready.");
    setTimeout(() => setFlash(null), 2400);
    inputRef.current?.focus();
  };

  const answer = (answers: Record<string, string | string[]> | null) => {
    if (!pending) return;
    if (run.current.cancelled) startRun();
    quiet.current = false;
    const left = answers ? pending.questions.filter((q) => !(q.id in answers)).map((q) => q.id) : [];
    const output = answers
      ? { answers, ...(left.length ? { skipped: left, note: `The user skipped: ${left.join(", ")}. Do NOT ask again, in text or with ask_user: choose sensibly yourself and say what you assumed.` } : {}) }
      : { skipped: true, note: "The user skipped every question. Do NOT ask again: proceed with sensible defaults and say what you assumed." };
    addToolOutput({ tool: "ask_user", toolCallId: pending.toolCallId, output } as never);
  };

  // Keep what a half-finished reply already did: starting it over would repeat its squad changes.
  const tryAgain = () => {
    clearError();
    startRun();
    quiet.current = false;
    const resume = resumePoint(messages);
    if (resume) {
      setMessages(resume);
      void sendMessage();
    } else void regenerate();
  };

  const newChat = () => {
    stopRun();
    cancelRun("squad");
    setStopped(false);
    steerRef.current = null;
    setSteer(null);
    carried.current = null;
    clearError();
    setMessages([]);
    saveChat([]);
    squads.current = {};
    saveSquadSnapshots({});
    saveMission(null);
    missionRef.current = null;
    setMission(null);
    setInput("");
  };
  const undo = () => {
    const done = ctl.current.undo();
    setUndoLabel(ctl.current.undoLabel());
    if (done) setFlash(`Undid: ${done}`);
    setTimeout(() => setFlash(null), 2200);
  };
  const add = async (id: number) => {
    const msg = await addPlayerToSquad(id, ctl.current);
    setUndoLabel(ctl.current.undoLabel());
    setFlash(msg);
    setTimeout(() => setFlash(null), 2400);
  };

  const lastIdx = messages.length - 1;
  const waitingOnTools = !busy && !stopped && messages[lastIdx]?.role === "assistant" && !pending && status === "ready" && lastAssistantMessageIsCompleteWithToolCalls({ messages });

  return (
    <dialog
      ref={dialogRef}
      aria-label="Squad assistant"
      onCancel={(e) => { e.preventDefault(); onClose(); }}
      onKeyDown={(e) => {
        const dialog = dialogRef.current;
        if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); onClose(); }
        if (e.key !== "Tab" || !dialog?.matches(":modal")) return;
        const controls = [...dialog.querySelectorAll<HTMLElement>('button:not(:disabled), textarea:not(:disabled), input:not(:disabled), a[href], [tabindex="0"]')].filter((el) => el.getClientRects().length > 0);
        const first = controls[0];
        const last = controls[controls.length - 1];
        if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last?.focus(); }
        else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first?.focus(); }
      }}
      className="fixed inset-0 z-[80] m-0 flex h-dvh max-h-none w-full max-w-none flex-col border-0 bg-panel p-0 text-ink [&:not([open])]:hidden sm:inset-auto sm:bottom-4 sm:right-4 sm:h-[min(680px,calc(100dvh-88px))] sm:w-[420px] sm:rounded-2xl sm:border sm:border-line-strong sm:shadow-[0_18px_60px_rgba(0,0,0,0.55)]"
    >
      <header className="flex items-center gap-2 border-b border-line px-3 py-2.5">
        <span className="grid size-7 place-items-center rounded-full bg-accent text-accent-ink"><Sparkles className="size-4" /></span>
        <div className="min-w-0 flex-1">
          <h2 className="font-display text-base font-bold uppercase leading-tight tracking-wide">Squad assistant</h2>
          <p className="flex items-center gap-1.5 truncate text-[11px] text-ink-3">{busy && <span className="size-1.5 shrink-0 animate-pulse rounded-full bg-accent" />}{busy ? "Working on it" : "Ask, search or build"}</p>
        </div>
        {undoLabel && <button type="button" onClick={undo} title={`Undo: ${undoLabel}`} aria-label={`Undo: ${undoLabel}`} className="grid size-11 shrink-0 place-items-center rounded-md text-ink-2 hover:bg-hover hover:text-ink"><Undo2 className="size-4" /></button>}
        {messages.length > 0 && <button type="button" onClick={newChat} title="New chat" aria-label="New chat" className="grid size-11 shrink-0 place-items-center rounded-md text-ink-2 hover:bg-hover hover:text-ink"><SquarePen className="size-4" /></button>}
        <button type="button" onClick={onClose} aria-label="Close assistant" className="grid size-11 shrink-0 place-items-center rounded-md hover:bg-hover"><X className="size-4" /></button>
      </header>

      {mission && (
        <div className="flex items-start gap-2 border-b border-line bg-raised px-3 py-1.5 text-xs">
          <span className={cn("mt-px shrink-0 rounded px-1.5 py-px font-semibold", mission.status === "satisfied" ? "bg-great/20 text-great" : mission.status === "needs_user" ? "bg-elite/20 text-elite" : "bg-accent-soft text-accent")}>{mission.status === "needs_user" ? "your call" : mission.status}</span>
          <p className="min-w-0 flex-1 truncate text-ink-2" title={mission.criteria.join(" · ")}>{mission.goal}</p>
        </div>
      )}

      <div
        ref={scroller}
        onScroll={(e) => {
          const el = e.currentTarget;
          stick.current = el.scrollHeight - el.scrollTop - el.clientHeight < 80;
          setAway(!stick.current);
        }}
        className="min-h-0 flex-1 space-y-3 overflow-y-auto overscroll-contain px-3 py-3"
        aria-live="polite"
        aria-busy={busy}
      >
        {messages.length === 0 && (
          <div className="pt-4 text-center">
            <span className="mx-auto grid size-11 shrink-0 place-items-center rounded-full bg-accent-soft text-accent"><Sparkles className="size-5" /></span>
            <h3 className="mt-3 font-display text-xl font-bold uppercase tracking-wide">What are we building?</h3>
            <p className="mx-auto mt-1 max-w-[300px] text-sm text-ink-3">Ask me anything about players, filters or formations, or tell me the team you want and I’ll build it with you.</p>
            <ul className="mt-4 space-y-1.5 text-left">
              {SUGGESTIONS.map((s) => (
                <li key={s}>
                  <button type="button" onClick={() => send(s)} className="w-full rounded-lg border border-line bg-raised px-3 py-2 text-left text-sm text-ink-2 hover:border-line-strong hover:text-ink">{s}</button>
                </li>
              ))}
            </ul>
          </div>
        )}
        {messages.map((m: UIMessage, i) => (
          <MessageView key={m.id} message={m} isLast={i === lastIdx} streaming={busy} onAdd={add} onUndo={undo} canUndo={!!undoLabel} onEdit={editFrom} onRewind={rewind} onContinue={() => send("Continue from where you stopped.")} locked={busy || !!pending} />
        ))}
        {status === "submitted" && <div className="flex items-center gap-2 pl-8 text-xs text-ink-3"><span className="flex gap-1"><i className="size-1.5 animate-bounce rounded-full bg-ink-3 [animation-delay:-0.3s]" /><i className="size-1.5 animate-bounce rounded-full bg-ink-3 [animation-delay:-0.15s]" /><i className="size-1.5 animate-bounce rounded-full bg-ink-3" /></span></div>}
        {waitingOnTools && <div className="pl-8 text-xs text-ink-3">Finishing up…</div>}
        {stopped && !busy && <p className="pl-8 text-xs text-ink-3">Stopped. Changes already made are kept.</p>}
        {error && (
          <div role="alert" className="rounded-lg border border-low/40 bg-low/10 px-3 py-2 text-sm text-low">
            <p>{errorText(error)}</p>
            <button type="button" onClick={tryAgain} className="mt-1 font-semibold underline">Try again</button>
          </div>
        )}
      </div>

      {away && busy && (
        <button type="button" onClick={() => { stick.current = true; setAway(false); scroller.current?.scrollTo({ top: scroller.current.scrollHeight, behavior: "smooth" }); }} className="absolute bottom-24 left-1/2 z-10 flex -translate-x-1/2 items-center gap-1 rounded-full border border-line-strong bg-raised px-3 py-1.5 text-xs font-semibold text-ink shadow-lg hover:bg-hover">
          <ArrowDown className="size-3.5" /> Latest
        </button>
      )}
      {steer && (
        <div role="status" className="mx-2.5 mb-2 flex items-start gap-2 rounded-lg border border-accent/40 bg-accent/10 px-2.5 py-1.5 text-xs text-ink">
          <span className="shrink-0 font-semibold text-accent">Steer</span>
          <span className="min-w-0 flex-1 whitespace-pre-line text-ink-2 line-clamp-3">{steer}</span>
          <span className="shrink-0 text-ink-3">applies after this step</span>
          <button type="button" onClick={cancelSteer} aria-label="Cancel steer" className="grid size-5 shrink-0 place-items-center rounded text-ink-3 hover:bg-hover hover:text-ink"><X className="size-3.5" /></button>
        </div>
      )}
      {flash && <p role="status" className="mx-3 mb-2 rounded-md bg-sunk px-2.5 py-1.5 text-xs text-ink-2">{flash}</p>}
      {pending && <QuestionDock key={pending.toolCallId} questions={pending.questions} onDone={answer} />}

      <form
        onSubmit={(e) => {
          e.preventDefault();
          send(input);
        }}
        className="border-t border-line p-2.5 pb-[max(10px,env(safe-area-inset-bottom))]"
      >
        <div className="flex items-end gap-2 rounded-xl border border-line bg-sunk px-2.5 py-1.5 focus-within:border-accent focus-within:ring-2 focus-within:ring-accent/25">
          <textarea
            ref={inputRef}
            value={input}
            rows={1}
            maxLength={2000}
            disabled={!!pending}
            onChange={(e) => {
              setInput(e.target.value);
              e.target.style.height = "auto";
              e.target.style.height = `${Math.min(e.target.scrollHeight, 120)}px`;
            }}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
                e.preventDefault();
                send(input);
              }
            }}
            placeholder={pending ? "Answer above, or skip" : busy ? "Steer: tell it what to change" : "Ask or tell me what to build"}
            aria-label="Message the squad assistant"
            className="max-h-[120px] min-h-8 min-w-0 flex-1 resize-none bg-transparent py-1 text-base placeholder:text-ink-3 disabled:opacity-60"
          />
          {busy && (
            <button type="button" onClick={stopRun} aria-label="Stop" className="grid size-11 shrink-0 place-items-center rounded-lg bg-raised text-ink hover:bg-hover"><Square className="size-3.5 fill-current" /></button>
          )}
          <button
            type="submit"
            disabled={!input.trim() || !!pending}
            aria-label={busy ? "Steer the assistant" : "Send"}
            title={busy ? "Steer: change course after the current step (Enter)" : "Send (Enter)"}
            className={cn("grid size-11 shrink-0 place-items-center rounded-lg bg-accent text-accent-ink disabled:opacity-40", busy && "bg-raised text-ink ring-1 ring-accent/60 hover:bg-hover")}
          >
            <ArrowUp className="size-4" />
          </button>
        </div>
        <p className="mt-1.5 px-1 text-[11px] text-ink-3">AI can be wrong. Check the pitch; every change can be undone.</p>
      </form>
    </dialog>
  );
}
