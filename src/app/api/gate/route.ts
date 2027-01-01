import { cookies } from "next/headers";
import { CODE_LENGTH, GATE_COOKIE, REMEMBER_SECONDS, checkCode, gateEnabled, issueToken } from "@/lib/server/gate";
import { problem, readJsonUpTo, route } from "@/lib/server/http";
import { clientFingerprint, limit, network } from "@/lib/server/ratelimit";

export const POST = route(async (req: Request) => {
  if (!gateEnabled()) return problem(404, "This site has no passcode.");
  const ip = network((await clientFingerprint(req)).ip);
  if (!(await limit("gate", ip, 5)).success) return problem(429, "Too many tries. Wait a minute.");
  // One address is cut off long before it can use up the ceiling shared by everyone, which would lock the owner out.
  if (!(await limit("gate-day", ip, 20, "1 d")).success) return problem(429, "Too many tries today. Try again tomorrow.");
  if (!(await limit("gate-all", "all", 10_000, "1 d")).success) return problem(429, "Too many tries today. Try again tomorrow.");
  const body = (await readJsonUpTo(req, 500)) as { code?: unknown; remember?: unknown } | null;
  if (typeof body?.code !== "string" || !checkCode(body.code)) return problem(401, `That ${CODE_LENGTH}-digit code isn't right.`);
  const remember = body.remember === true;
  (await cookies()).set(GATE_COOKIE, issueToken(remember), { httpOnly: true, secure: process.env.NODE_ENV === "production", sameSite: "lax", path: "/", ...(remember ? { maxAge: REMEMBER_SECONDS } : {}) });
  return Response.json({ ok: true });
});
