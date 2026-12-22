import { currentUser } from "@/lib/server/auth";
import { route } from "@/lib/server/http";

export const GET = route(async () => {
  const u = await currentUser();
  return Response.json({ user: u ? { id: u.id, name: u.name, isAdmin: u.isAdmin } : null }, { headers: { "Cache-Control": "no-store" } });
});
