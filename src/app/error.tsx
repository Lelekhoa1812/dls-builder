"use client";
import { useEffect } from "react";

export default function ErrorPage({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  useEffect(() => {
    console.error(error);
  }, [error]);
  return (
    <div className="mx-auto flex max-w-xl flex-col items-center px-4 py-24 text-center">
      <h1 className="font-display text-3xl font-bold uppercase">Something went wrong loading this page</h1>
      <p className="mt-2 text-ink-2">The database may be waking up. Trying again usually fixes it.{error.digest ? ` Reference: ${error.digest}` : ""}</p>
      <button onClick={reset} className="mt-6 h-10 rounded-lg bg-accent px-4 font-semibold text-accent-ink">Try again</button>
    </div>
  );
}
