"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useRef, useState } from "react";
import { forgetFavourites } from "@/components/favourites/use-favourites";
import { errorText, sendJson } from "@/lib/fetch-json";
import { cn } from "@/lib/utils";
import { refreshMe } from "./use-me";

type Note = { ok: boolean; text: string } | null;
const input = "mt-1 h-11 w-full rounded-lg border border-line bg-sunk px-3 text-ink outline-none focus:border-accent";
const quiet = "flex h-11 items-center justify-center rounded-lg border border-line-strong px-4 text-sm font-semibold hover:bg-hover disabled:opacity-60";

function Row({ title, note, children }: { title: string; note: Note; children: React.ReactNode }) {
  return (
    <section className="grid gap-x-8 gap-y-3 border-t border-line py-5 sm:grid-cols-[160px_1fr]">
      <h3 className="font-semibold">{title}</h3>
      <div className="min-w-0 space-y-3">
        {children}
        {note && <p role={note.ok ? "status" : "alert"} className={cn("text-sm", note.ok ? "text-great" : "text-danger")}>{note.text}</p>}
      </div>
    </section>
  );
}

export function AccountSettings({ username, name, displayName, isAdmin }: { username: string; name: string; displayName: string | null; isAdmin: boolean }) {
  const router = useRouter();
  const [publicName, setPublicName] = useState(displayName ?? (username.includes("@") ? "" : username));
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [confirmPw, setConfirmPw] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [notes, setNotes] = useState<Record<string, Note>>({});
  const dialog = useRef<HTMLDialogElement>(null);

  const run = async (key: string, work: () => Promise<string | void>) => {
    setBusy(key);
    setNotes((n) => ({ ...n, [key]: null }));
    try {
      const text = await work();
      if (text) setNotes((n) => ({ ...n, [key]: { ok: true, text } }));
    } catch (e) {
      setNotes((n) => ({ ...n, [key]: { ok: false, text: errorText(e) } }));
    } finally {
      setBusy(null);
    }
  };
  const left = async () => {
    forgetFavourites();
    await refreshMe();
    router.refresh();
  };

  return (
    <div>
      <h2 className="mb-4 font-display text-2xl font-bold uppercase tracking-wide">Settings</h2>
      {isAdmin && (
        <Row title="Moderation" note={null}>
          <Link href="/admin/reviews" className={cn(quiet, "w-fit")}>Open the moderation queue</Link>
        </Row>
      )}
      <Row title="Public name" note={notes.name ?? null}>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void run("name", async () => {
              const d = await sendJson<{ name: string }>("/api/account", "PATCH", { displayName: publicName });
              await refreshMe();
              router.refresh();
              return `Others now see “${d.name}”.`;
            });
          }}
          className="flex flex-wrap items-end gap-2"
        >
          <label className="min-w-0 flex-1 basis-56 text-sm text-ink-2">
            Shown on squads and reviews
            <input required minLength={2} maxLength={32} value={publicName} placeholder={name} onChange={(e) => setPublicName(e.target.value)} autoComplete="nickname" className={input} />
          </label>
          <button disabled={busy !== null} className={quiet}>Save name</button>
        </form>
        <p className="text-sm text-ink-3">You sign in with <span className="break-all text-ink-2">{username}</span>. Only you can see that when it is an email.</p>
      </Row>
      <Row title="Password" note={notes.password ?? null}>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void run("password", async () => {
              await sendJson("/api/account/password", "POST", { current, next });
              setCurrent("");
              setNext("");
              return "Password changed. Your other devices have been signed out.";
            });
          }}
          className="grid gap-3 sm:grid-cols-2"
        >
          <input type="text" name="username" autoComplete="username" value={username} readOnly hidden />
          <label className="text-sm text-ink-2">
            Current password
            <input required type="password" autoComplete="current-password" maxLength={128} value={current} onChange={(e) => setCurrent(e.target.value)} className={input} />
          </label>
          <label className="text-sm text-ink-2">
            New password (8 or more characters)
            <input required type="password" autoComplete="new-password" minLength={8} maxLength={128} value={next} onChange={(e) => setNext(e.target.value)} className={input} />
          </label>
          <button disabled={busy !== null} className={cn(quiet, "w-fit")}>Change password</button>
        </form>
      </Row>
      <Row title="Sign out" note={notes.out ?? null}>
        <div className="flex flex-wrap gap-2">
          <button type="button" disabled={busy !== null} onClick={() => run("out", async () => { await sendJson("/api/auth/logout", "POST"); await left(); })} className={quiet}>Sign out</button>
          <button type="button" disabled={busy !== null} onClick={() => run("out", async () => { await sendJson("/api/auth/logout-all", "POST"); await left(); })} className={quiet}>Sign out everywhere</button>
        </div>
      </Row>
      <Row title="Your data" note={null}>
        <div className="flex flex-wrap gap-2">
          <a href="/api/account/export" download className={quiet}>Download my data</a>
          <button type="button" onClick={() => dialog.current?.showModal()} className="h-11 rounded-lg px-4 text-sm font-semibold text-danger hover:bg-hover">Delete account</button>
        </div>
        <p className="text-sm text-ink-3">The download is a JSON file with your squads, reviews, favourites and likes.</p>
      </Row>
      <dialog ref={dialog} aria-labelledby="delete-title" onClose={() => { setConfirmPw(""); setNotes((n) => ({ ...n, remove: null })); }} className="m-auto w-[min(440px,calc(100vw-32px))] rounded-2xl border border-line-strong bg-panel p-5 text-ink shadow-card backdrop:bg-black/65">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void run("remove", async () => {
              await sendJson("/api/account", "DELETE", { password: confirmPw });
              dialog.current?.close();
              await left();
            });
          }}
        >
          <h2 id="delete-title" className="font-display text-2xl font-bold uppercase">Delete your account?</h2>
          <p className="mt-2 text-sm text-ink-2">This permanently removes your saved squads and their share links, reviews, likes and favourites. It can&apos;t be undone. Download your data first if you want a copy.</p>
          <label className="mt-4 block text-sm text-ink-2">
            Your password
            <input required type="password" autoComplete="current-password" maxLength={128} value={confirmPw} onChange={(e) => setConfirmPw(e.target.value)} className={input} />
          </label>
          {notes.remove && <p role="alert" className="mt-2 text-sm text-danger">{notes.remove.text}</p>}
          <div className="mt-5 flex flex-wrap justify-end gap-2">
            <button type="button" onClick={() => dialog.current?.close()} className={quiet}>Keep account</button>
            <button disabled={busy !== null} className="h-11 rounded-lg bg-danger px-4 font-semibold text-danger-ink disabled:opacity-60">Delete account</button>
          </div>
        </form>
      </dialog>
    </div>
  );
}
