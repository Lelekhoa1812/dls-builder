import { z } from "zod";
import { serverToolInputs, squadSnapshotSchema } from "@/lib/chat/schemas";
import { hydrateSquad, planLineup } from "@/lib/chat/server-tools";
import { clientFingerprint, limit } from "@/lib/server/ratelimit";

const schema = z.object({ input: serverToolInputs.planLineup, squad: squadSnapshotSchema.optional() });

/** Plans a whole lineup for the in-browser build_squad tool, so one tool call replaces a dozen searches. */
export async function POST(req: Request) {
  const fp = await clientFingerprint(req);
  if (!(await limit("chat-plan", fp.ip, 30)).success) return Response.json({ error: "Too many requests" }, { status: 429 });
  const parsed = schema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return Response.json({ error: "Invalid request" }, { status: 400 });
  const squad = await hydrateSquad(parsed.data.squad).catch(() => null);
  return Response.json(await planLineup(parsed.data.input, squad));
}
