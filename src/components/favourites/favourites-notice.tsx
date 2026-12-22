"use client";
import { useEffect, useState } from "react";
import { NOTICE } from "./use-favourites";

/** Says why a heart did not fill, wherever on the site it was tapped. */
export function FavouritesNotice() {
  const [text, setText] = useState("");
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const show = (e: Event) => {
      setText((e as CustomEvent<string>).detail);
      clearTimeout(timer);
      timer = setTimeout(() => setText(""), 6000);
    };
    window.addEventListener(NOTICE, show);
    return () => {
      window.removeEventListener(NOTICE, show);
      clearTimeout(timer);
    };
  }, []);
  return (
    <div role="status" className="pointer-events-none fixed inset-x-4 bottom-24 z-[90] flex justify-center lg:bottom-5">
      {text && <p className="rounded-lg border border-line-strong bg-panel px-4 py-2.5 text-sm font-medium shadow-card">{text}</p>}
    </div>
  );
}
