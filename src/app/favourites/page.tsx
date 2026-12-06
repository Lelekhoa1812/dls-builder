import type { Metadata } from "next";
import { FavouritesView } from "./favourites-view";

export const metadata: Metadata = { title: "Favourites", description: "Players you have saved on this device." };

export default function FavouritesPage() {
  return (
    <div className="mx-auto max-w-[1280px] px-4 py-6 lg:px-6">
      <header className="mb-5">
        <h1 className="font-display text-4xl font-bold uppercase tracking-wide">Favourites</h1>
        <p className="mt-1 text-ink-2">Your shortlist, saved on this device.</p>
      </header>
      <FavouritesView />
    </div>
  );
}
