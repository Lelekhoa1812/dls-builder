import { z } from "zod";
import { resolveNames } from "@/lib/chat/server-tools";
import { clientFingerprint, limit } from "@/lib/server/ratelimit";

const schema = z.object({
  team: z.array(z.string().max(80)).max(6).optional(),
  country: z.array(z.string().max(80)).max(6).optional(),
  card: z.array(z.string().max(80)).max(6).optional(),
});

/** Lets the in-browser builder tools turn "man city" or "Dream Star" into the stored names the filters need. */
export async function POST(req: Request) {
  const fp = await clientFingerprint(req);
  if (!(await limit("chat-resolve", fp.ip, 90)).success) return Response.json({ error: "Too many requests" }, { status: 429 });
  const parsed = schema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return Response.json({ error: "Invalid request" }, { status: 400 });
  return Response.json(await resolveNames(parsed.data));
}
