import { z } from "zod";
import { serverToolInputs, squadSnapshotSchema } from "@/lib/chat/schemas";
import { hydrateSquad, planLineup } from "@/lib/chat/server-tools";
import { problem, readJsonUpTo, route, tooMany } from "@/lib/server/http";

const schema = z.object({ input: serverToolInputs.planLineup, squad: squadSnapshotSchema.optional() });

/** Plans a whole lineup for the in-browser build_squad tool, so one tool call replaces a dozen searches. */
export const POST = route(async (req: Request) => {
  const slow = await tooMany(req, "chat-plan", 30);
  if (slow) return slow;
  const parsed = schema.safeParse(await readJsonUpTo(req, 20_000));
  if (!parsed.success) return problem(400, "Invalid request");
  const squad = await hydrateSquad(parsed.data.squad).catch(() => null);
  return Response.json(await planLineup(parsed.data.input, squad));
});
