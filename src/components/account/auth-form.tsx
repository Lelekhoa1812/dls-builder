"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { Loader2 } from "lucide-react";
import { cn } from "@/lib/utils";
import { errorText, sendJson } from "@/lib/fetch-json";
import { resyncFavourites } from "@/components/favourites/use-favourites";
import { refreshMe } from "./use-me";

export function AuthForm() {
  const router = useRouter();
  const [mode, setMode] = useState<"login" | "signup">("login");
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [state, setState] = useState<{ busy: boolean; error?: string }>({ busy: false });

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setState({ busy: true });
    try {
      await sendJson(`/api/auth/${mode}`, "POST", { username, password });
    } catch (e) {
      return setState({ busy: false, error: errorText(e) });
    }
    await refreshMe();
    resyncFavourites();
    router.refresh();
  };

  const input = "mt-1 h-11 w-full rounded-lg border border-line bg-sunk px-3 text-ink outline-none focus:border-accent";
  return (
    <form onSubmit={submit} className="space-y-3 rounded-xl border border-line bg-panel p-5">
      <div role="tablist" aria-label="Sign in or create an account" className="flex gap-1 rounded-lg bg-sunk p-1">
        {(["login", "signup"] as const).map((m) => (
          <button
            key={m}
            type="button"
            role="tab"
            aria-selected={mode === m}
            onClick={() => { setMode(m); setState({ busy: false }); }}
            className={cn("h-11 flex-1 rounded-md text-sm font-semibold", mode === m ? "bg-panel text-ink shadow-card" : "text-ink-3 hover:text-ink")}
          >
            {m === "login" ? "Sign in" : "Create account"}
          </button>
        ))}
      </div>
      <label className="block text-sm text-ink-2">
        {mode === "login" ? "Username or email" : "Username (others can see this, so not an email)"}
        <input required value={username} onChange={(e) => setUsername(e.target.value)} autoComplete="username" autoCapitalize="none" spellCheck={false} minLength={3} maxLength={mode === "login" ? 64 : 32} pattern={mode === "login" ? undefined : "[A-Za-z0-9_.+\\-]{3,32}"} title={mode === "login" ? undefined : "3–32 letters, numbers or _ . + -"} className={input} />
      </label>
      <label className="block text-sm text-ink-2">
        Password
        <input required type="password" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete={mode === "login" ? "current-password" : "new-password"} minLength={mode === "signup" ? 8 : 1} maxLength={128} className={input} />
        {mode === "signup" && <span className="mt-1 block text-xs text-ink-3">At least 8 characters. There is no email on file, so a forgotten password cannot be recovered.</span>}
      </label>
      {state.error && <p role="alert" className="text-sm text-danger">{state.error}</p>}
      <button disabled={state.busy} className="flex h-11 w-full items-center justify-center gap-2 rounded-lg bg-accent text-sm font-semibold text-accent-ink disabled:opacity-60">
        {state.busy && <Loader2 className="size-4 animate-spin" />} {mode === "login" ? "Sign in" : "Create account"}
      </button>
    </form>
  );
}
