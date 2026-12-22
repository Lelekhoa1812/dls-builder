"use client";
import { useEffect } from "react";
import { deviceList } from "@/lib/device-list";

export type Recent = { id: number; name: string; pos: string; ovr: number };
const recents = deviceList<Recent>("dls:recent-players:v1", 6, (x): x is Recent => {
  const r = x as Recent | null;
  return !!r && Number.isSafeInteger(r.id) && typeof r.name === "string" && typeof r.pos === "string" && typeof r.ovr === "number";
});
export const useRecents = recents.use;

/** Notes that this player's page was opened. Renders nothing. */
export function RecordRecent({ player: { id, name, pos, ovr } }: { player: Recent }) {
  useEffect(() => {
    recents.set([{ id, name, pos, ovr }, ...recents.get().filter((r) => r.id !== id)]);
  }, [id, name, pos, ovr]);
  return null;
}
