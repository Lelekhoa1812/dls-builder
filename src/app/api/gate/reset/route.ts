import { gateEnabled, startReset } from "@/lib/server/gate";
import { mailReady, sendCode } from "@/lib/server/gate-mail";
import { problem, route } from "@/lib/server/http";
import { clientFingerprint, limit, network } from "@/lib/server/ratelimit";

export const POST = route(async (req: Request) => {
  if (!gateEnabled()) return problem(404, "This site has no passcode.");
  if (!mailReady()) return problem(503, "Email isn't set up on this server.");
  // A few per address first, so one stranger cannot use up the allowance. The rest is counted across everyone: the
  // message always goes to the one owner address.
  if (!(await limit("gate-mail-ip", network((await clientFingerprint(req)).ip), 3, "1 d")).success) return problem(429, "That's enough codes for today. Check your email.");
  if (!(await limit("gate-mail", "all", 1)).success || !(await limit("gate-mail-day", "all", 10, "1 d")).success) return problem(429, "A code was sent recently. Check your email, or wait a minute.");
  try {
    await startReset(sendCode);
  } catch (e) {
    console.warn("[gate] could not send the code", (e as Error).message);
    return problem(503, "The email couldn't be sent. Your current passcode still works.");
  }
  return Response.json({ ok: true });
});
