import { query } from "@/lib/server/db";
import { currentUser } from "@/lib/server/auth";
import { problem, readJson, route, tooMany } from "@/lib/server/http";
import { nameProblem } from "@/lib/server/moderation";
import { checkSquad, squadSchema } from "@/lib/server/squad-write";

const shortId = () => {
  const a = "23456789abcdefghjkmnpqrstuvwxyz";
  const bytes = crypto.getRandomValues(new Uint8Array(8));
  return Array.from(bytes, (b) => a[b % a.length]).join("");
};

export const POST = route(async (req: Request) => {
  const slow = await tooMany(req, "squad", 20, "Too many saves. Try again in a minute.");
  if (slow) return slow;
  const parsed = squadSchema.safeParse(await readJson(req));
  if (!parsed.success) return problem(422, parsed.error.issues[0]?.message ?? "Invalid squad");
  const s = parsed.data;
  const user = await currentUser();
  // Only signed-in users can publish to the community page; guest saves are link-only.
  if (s.isPublic && !user) return problem(401, "Sign in to publish a squad to the community");
  const checked = await checkSquad(s);
  if ("error" in checked) return problem(422, checked.error);

  const mine = user && s.replaceId ? (await query<{ is_public: boolean }>(`select is_public from squads where id = $1 and user_id = $2`, [s.replaceId, user.id]))[0] : undefined;
  // A plain save never unpublishes, so a squad that is already public has to keep meeting the rules for public squads.
  const isPublic = !!user && (s.isPublic === true || !!mine?.is_public);
  if (isPublic && checked.filled < 11) return problem(422, mine?.is_public ? "This squad is published, so it needs all 11 starters. Fill the gaps, or unpublish it from your account." : "Fill all 11 slots before publishing");
  const badName = isPublic ? nameProblem(s.name) : null;
  if (badName) return problem(422, badName);

  const payload = JSON.stringify({ slots: s.slots, bench: s.bench });
  if (user && mine) {
    const updated = await query<{ id: string }>(
      `update squads set name = $3, formation = $4, payload = $5, avg_ovr = $6, updated_at = now(), is_public = $7,
         published_at = case when $7 and published_at is null then now() else published_at end
       where id = $1 and user_id = $2 returning id`,
      [s.replaceId, user.id, s.name, s.formation, payload, checked.avgOvr, isPublic],
    );
    if (updated[0]) return Response.json({ id: updated[0].id, updated: true });
  }
  const id = shortId();
  await query(
    `insert into squads (id, name, formation, payload, avg_ovr, user_id, is_public, published_at)
     values ($1, $2, $3, $4, $5, $6, $7, case when $7 then now() end)`,
    [id, s.name, s.formation, payload, checked.avgOvr, user?.id ?? null, isPublic],
  );
  return Response.json({ id, updated: false }, { status: 201 });
});
