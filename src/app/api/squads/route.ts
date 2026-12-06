import { z } from "zod";
import { query } from "@/lib/server/db";
import { clientFingerprint, limit } from "@/lib/server/ratelimit";
import { currentUser } from "@/lib/server/auth";
import { FORMATIONS } from "@/lib/dls/formations";

const squadSchema = z.object({
  name: z.string().trim().min(1).max(48),
  formation: z.string().refine((f) => f in FORMATIONS, "Unknown formation"),
  slots: z.array(z.number().int().positive().nullable()).length(11),
  bench: z.array(z.number().int().positive()).max(12).default([]),
  avgOvr: z.number().min(0).max(100).nullable().optional(),
  isPublic: z.boolean().optional(),
  /** The saved squad this save came from. The owner's record is overwritten; anyone else gets a new copy. */
  replaceId: z.string().regex(/^[a-z0-9]{6,12}$/).optional(),
});

const shortId = () => {
  const a = "23456789abcdefghjkmnpqrstuvwxyz";
  const bytes = crypto.getRandomValues(new Uint8Array(8));
  return Array.from(bytes, (b) => a[b % a.length]).join("");
};

export async function POST(req: Request) {
  const fp = await clientFingerprint(req);
  const rl = await limit("squad", fp.ip, 20);
  if (!rl.success) return Response.json({ error: "Too many saves. Try again in a minute." }, { status: 429 });
  const parsed = squadSchema.safeParse(await req.json().catch(() => ({})));
  if (!parsed.success) return Response.json({ error: parsed.error.issues[0]?.message ?? "Invalid squad" }, { status: 422 });
  const s = parsed.data;
  const id = shortId();
  const user = await currentUser();
  // Only signed-in users can publish to the community page; guest saves are link-only.
  const publish = !!user && s.isPublic === true && s.slots.filter(Boolean).length >= 11;
  if (s.isPublic && !user) return Response.json({ error: "Sign in to publish a squad to the community" }, { status: 401 });
  if (s.isPublic && !publish) return Response.json({ error: "Fill all 11 slots before publishing" }, { status: 422 });
  const payload = JSON.stringify({ slots: s.slots, bench: s.bench });
  if (user && s.replaceId) {
    // Owner only. A plain save never unpublishes: publishing can turn on here, but not off.
    const updated = await query<{ id: string }>(
      `update squads set name = $3, formation = $4, payload = $5, avg_ovr = $6, updated_at = now(),
         is_public = is_public or $7,
         published_at = case when $7 and published_at is null then now() else published_at end
       where id = $1 and user_id = $2 returning id`,
      [s.replaceId, user.id, s.name, s.formation, payload, s.avgOvr ?? null, publish],
    );
    if (updated[0]) return Response.json({ id: updated[0].id, updated: true });
  }
  await query(
    `insert into squads (id, name, formation, payload, avg_ovr, user_id, is_public, published_at)
     values ($1, $2, $3, $4, $5, $6, $7, case when $7 then now() end)`,
    [id, s.name, s.formation, payload, s.avgOvr ?? null, user?.id ?? null, publish],
  );
  return Response.json({ id, updated: false }, { status: 201 });
}
