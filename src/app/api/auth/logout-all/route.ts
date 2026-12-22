import { currentUser, endAllSessions } from "@/lib/server/auth";
import { problem, route } from "@/lib/server/http";

export const POST = route(async () => {
  const user = await currentUser();
  if (!user) return problem(401, "Sign in first");
  await endAllSessions(user.id);
  return Response.json({ ok: true });
});
