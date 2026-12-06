import { currentUser } from "@/lib/server/auth";

export async function GET() {
  const u = await currentUser();
  return Response.json({ user: u ? { username: u.username, isAdmin: u.isAdmin } : null }, { headers: { "Cache-Control": "no-store" } });
}
