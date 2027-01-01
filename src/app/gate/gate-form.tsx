"use client";
import { useSearchParams } from "next/navigation";
import { useEffect, useRef, useState } from "react";

const LENGTH = 8;

/** Where to go after signing in: a path on this site and nothing else. */
export function safeNext(v: string | null, origin: string) {
  try {
    // Resolved the way the browser will: it drops tabs and newlines, which can turn a path into another site.
    const u = new URL(v || "/", origin);
    const path = u.pathname + u.search + u.hash;
    return u.origin === origin && !path.startsWith("//") && !u.pathname.startsWith("/gate") ? path : "/";
  } catch {
    return "/";
  }
}

export function GateForm() {
  const next = useSearchParams().get("next");
  const [digits, setDigits] = useState<string[]>(() => Array(LENGTH).fill(""));
  const [remember, setRemember] = useState(false);
  const [busy, setBusy] = useState<"" | "in" | "mail">("");
  const [message, setMessage] = useState<{ bad: boolean; text: string } | null>(null);
  const boxes = useRef<(HTMLInputElement | null)[]>([]);

  // The page covers the whole site, so nothing underneath it takes focus.
  useEffect(() => {
    const others = [...document.querySelectorAll<HTMLElement>("body > header, body > footer, body > a")];
    for (const el of others) el.inert = true;
    boxes.current[0]?.focus();
    return () => {
      for (const el of others) el.inert = false;
    };
  }, []);

  const post = async (url: string, body?: object) => {
    const res = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body ?? {}) });
    if (!res.ok) throw new Error((await res.json().catch(() => null))?.error ?? "Something went wrong. Try again.");
  };

  const submit = async (code: string) => {
    if (code.length !== LENGTH || busy) return;
    setBusy("in");
    setMessage(null);
    try {
      await post("/api/gate", { code, remember });
      // A full load, so no page rendered for a signed-out visitor is reused.
      window.location.assign(safeNext(next, window.location.origin));
    } catch (e) {
      setBusy("");
      setDigits(Array(LENGTH).fill(""));
      setMessage({ bad: true, text: (e as Error).message });
      requestAnimationFrame(() => boxes.current[0]?.focus());
    }
  };

  /** Puts typed or pasted digits into the slots from `at` onwards. */
  const fill = (at: number, text: string) => {
    const typed = text.replace(/\D/g, "").slice(0, LENGTH);
    if (!typed) return;
    const from = typed.length === LENGTH ? 0 : at;
    const out = [...digits];
    for (let i = 0; i < typed.length && from + i < LENGTH; i++) out[from + i] = typed[i];
    setDigits(out);
    boxes.current[Math.min(from + typed.length, LENGTH - 1)]?.focus();
    if (out.every(Boolean)) void submit(out.join(""));
  };

  /** Android keyboards do not name the Backspace key, so a deletion only shows up as an emptied slot. */
  const clear = (i: number) => {
    setDigits(digits.map((d, j) => (j === i ? "" : d)));
    boxes.current[Math.max(0, i - 1)]?.focus();
  };

  const onKey = (i: number, e: React.KeyboardEvent) => {
    if (e.key === "Backspace") {
      e.preventDefault();
      const at = digits[i] ? i : Math.max(0, i - 1);
      setDigits(digits.map((d, j) => (j === at ? "" : d)));
      boxes.current[at]?.focus();
    } else if (e.key === "ArrowLeft") boxes.current[i - 1]?.focus();
    else if (e.key === "ArrowRight") boxes.current[i + 1]?.focus();
  };

  const reset = async () => {
    setBusy("mail");
    setMessage(null);
    try {
      await post("/api/gate/reset");
      setMessage({ bad: false, text: "A new code is on its way to the owner's email. It works for 30 minutes." });
    } catch (e) {
      setMessage({ bad: true, text: (e as Error).message });
    }
    setBusy("");
    boxes.current[0]?.focus();
  };

  return (
    <div className="fixed inset-0 z-[100] overflow-y-auto bg-bg px-4 py-10">
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void submit(digits.join(""));
        }}
        className="mx-auto flex min-h-full w-full max-w-md flex-col justify-center gap-6"
      >
        <div>
          <h1 className="font-display text-3xl font-bold">DLS Builder</h1>
          <p className="mt-1 text-ink-2">Enter your {LENGTH}-digit passcode.</p>
        </div>
        <fieldset disabled={busy === "in"} className="grid grid-cols-8 gap-1.5 sm:gap-2">
          <legend className="sr-only">Passcode</legend>
          {digits.map((d, i) => (
            <input
              key={i}
              ref={(el) => {
                boxes.current[i] = el;
              }}
              value={d}
              type="password"
              inputMode="numeric"
              autoComplete={i === 0 ? "one-time-code" : "off"}
              aria-label={`Digit ${i + 1} of ${LENGTH}`}
              onChange={(e) => (e.target.value ? fill(i, d ? e.target.value.replace(d, "") || e.target.value : e.target.value) : clear(i))}
              onPaste={(e) => {
                e.preventDefault();
                fill(i, e.clipboardData.getData("text"));
              }}
              onKeyDown={(e) => onKey(i, e)}
              onFocus={(e) => e.target.select()}
              className={`aspect-[3/4] w-full min-w-0 rounded-lg border bg-panel text-center font-display text-2xl font-bold tabular focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent ${message?.bad ? "border-danger" : "border-line-strong"}`}
            />
          ))}
        </fieldset>
        <label className="flex min-h-11 items-center gap-3">
          <input type="checkbox" checked={remember} onChange={(e) => setRemember(e.target.checked)} className="size-5 accent-[var(--accent)]" />
          <span>
            Remember me on this device
            <span className="block text-sm text-ink-3">Stays signed in for 180 days. Leave off on shared devices.</span>
          </span>
        </label>
        <button type="submit" disabled={!!busy || digits.some((d) => !d)} className="min-h-12 rounded-lg bg-accent font-semibold text-accent-ink disabled:opacity-50">
          {busy === "in" ? "Checking…" : "Log in"}
        </button>
        <button type="button" onClick={reset} disabled={!!busy} className="min-h-11 font-semibold text-accent underline disabled:opacity-50">
          {busy === "mail" ? "Sending…" : "Forgot or reset passcode"}
        </button>
        <p role={message?.bad ? "alert" : "status"} className={`min-h-6 text-sm ${message?.bad ? "text-danger" : "text-ink-2"}`}>{message?.text}</p>
      </form>
    </div>
  );
}
