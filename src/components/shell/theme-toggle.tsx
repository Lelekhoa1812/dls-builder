"use client";
import { Moon, Sun } from "lucide-react";

/** Icon follows the data-theme attribute through CSS, so there is no hydration flash or state to sync. */
export function ThemeToggle() {
  const toggle = () => {
    const next = document.documentElement.dataset.theme === "light" ? "dark" : "light";
    document.documentElement.dataset.theme = next;
    try {
      localStorage.setItem("theme", next);
    } catch {}
  };
  return (
    <button
      type="button"
      onClick={toggle}
      aria-label="Toggle light and dark theme"
      className="grid size-11 shrink-0 place-items-center sm:size-9 rounded-lg text-ink-2 transition-colors hover:bg-hover hover:text-ink"
    >
      <Sun className="size-[18px] [[data-theme=light]_&]:hidden" />
      <Moon className="hidden size-[18px] [[data-theme=light]_&]:block" />
    </button>
  );
}

/** Inline, render-blocking: applies the saved theme before first paint. */
export const themeScript = `try{var t=localStorage.getItem('theme');if(t==='light')document.documentElement.dataset.theme='light'}catch(e){}`;
