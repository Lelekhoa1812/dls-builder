import "server-only";
import { z } from "zod";
import { FORMATIONS } from "@/lib/dls/formations";
import { BENCH_SIZE, squadRatings } from "@/lib/dls/squad";
import { cleanText } from "@/lib/ids";
import { getPlayersByIds } from "./players";

const id = z.number().int().positive().max(Number.MAX_SAFE_INTEGER);
export const squadSchema = z.object({
  name: z.string().transform(cleanText).pipe(z.string().trim().min(1, "Give the squad a name").max(48)),
  formation: z.string().refine((f) => Object.hasOwn(FORMATIONS, f), "Unknown formation"),
  slots: z.array(id.nullable()).length(11),
  bench: z.array(id).max(BENCH_SIZE).default([]),
  isPublic: z.boolean().optional(),
  /** The saved squad this save came from. The owner's record is overwritten; anyone else gets a new copy. */
  replaceId: z.string().regex(/^[a-z0-9]{6,12}$/).optional(),
});
export type SquadInput = z.infer<typeof squadSchema>;

/** Checks the cards are real and used once, and works out the average itself: a rating sent by the browser could say anything. */
export async function checkSquad(s: SquadInput): Promise<{ avgOvr: number | null; filled: number } | { error: string }> {
  const ids = [...s.slots.filter((x): x is number => x !== null), ...s.bench];
  if (!ids.length) return { error: "Add at least one player before saving" };
  if (new Set(ids).size !== ids.length) return { error: "The same card is in this squad twice" };
  const byId = new Map((await getPlayersByIds(ids)).map((p) => [p.id, p]));
  if (byId.size !== ids.length) return { error: "One of these cards is no longer in the database. Replace it and save again." };
  const r = squadRatings({ name: s.name, formation: s.formation, slots: s.slots.map((x) => (x ? byId.get(x)! : null)), bench: [] });
  return { avgOvr: r.overall === null ? null : Math.round(r.overall * 100) / 100, filled: r.filled };
}
