"use client";
import { useRouter } from "next/navigation";
import { PlayerPicker } from "@/components/compare/player-picker";

export function UpgradePicker() {
  const router = useRouter();
  return <PlayerPicker placeholder="Search for a player to upgrade" onPick={(p) => router.push(`/upgrade?p=${p.id}`)} />;
}
