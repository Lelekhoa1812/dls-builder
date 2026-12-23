import { z } from "zod";
import { resolveNames } from "@/lib/chat/server-tools";
import { problem, readJsonUpTo, route, tooMany } from "@/lib/server/http";

const schema = z.object({
  team: z.array(z.string().max(80)).max(6).optional(),
  country: z.array(z.string().max(80)).max(6).optional(),
  card: z.array(z.string().max(80)).max(6).optional(),
});

/** Lets the in-browser builder tools turn "man city" or "Dream Star" into the stored names the filters need. */
export const POST = route(async (req: Request) => {
  const slow = await tooMany(req, "chat-resolve", 90);
  if (slow) return slow;
  const parsed = schema.safeParse(await readJsonUpTo(req, 5_000));
  if (!parsed.success) return problem(400, "Invalid request");
  return Response.json(await resolveNames(parsed.data));
});
