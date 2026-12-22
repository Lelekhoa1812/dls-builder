"use client";
import { Heart } from "lucide-react";
import { cn } from "@/lib/utils";
import { useFavourites } from "./use-favourites";

export function FavouriteButton({ id, name, variant = "button" }: { id: number; name: string; variant?: "button" | "icon" }) {
  const { has, toggle } = useFavourites();
  const on = has(id);
  const label = on ? `Remove ${name} from favourites` : `Add ${name} to favourites`;
  if (variant === "icon") {
    return (
      <button
        type="button"
        aria-pressed={on}
        aria-label={label}
        onClick={(e) => {
          e.preventDefault();
          e.stopPropagation();
          toggle(id);
        }}
        className="relative grid size-8 place-items-center rounded-full bg-black/35 after:absolute after:-inset-1.5 after:content-[''] text-white transition-colors hover:bg-black/55"
      >
        <Heart className={cn("size-4", on && "fill-current text-heart")} />
      </button>
    );
  }
  return (
    <button
      type="button"
      aria-pressed={on}
      onClick={() => toggle(id)}
      className={cn("flex h-11 items-center gap-2 rounded-lg border px-4 font-semibold transition-colors", on ? "border-heart/50 text-heart" : "border-line text-ink-2 hover:bg-hover hover:text-ink")}
    >
      <Heart className={cn("size-4", on && "fill-current")} /> {on ? "Favourite" : "Add to favourites"}
    </button>
  );
}
