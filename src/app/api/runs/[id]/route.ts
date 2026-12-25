import { isRunId, replayRun, stopRun } from "@/lib/server/runs";
import { clientFingerprint, limit } from "@/lib/server/ratelimit";

export const maxDuration = 300;

const json = (error: string, status: number, code: string) => Response.json({ error, code }, { status });

async function guard(req: Request, id: string) {
  if (!isRunId(id)) return json("Unknown reply.", 404, "not_found");
  if (!(await limit("runs", (await clientFingerprint(req)).ip, 120)).success) return json("Too many requests. Give it a moment.", 429, "rate_limited");
  return null;
}

/** The rest of a reply the browser lost touch with. 204 when there is nothing to pick up. */
export async function GET(req: Request, { params }: RouteContext<"/api/runs/[id]">) {
  const { id } = await params;
  const bad = await guard(req, id);
  if (bad) return bad;
  const from = Math.max(0, Math.min(100_000, Number(new URL(req.url).searchParams.get("from")) || 0));
  let stream;
  try {
    stream = await replayRun(id, from, req.signal);
  } catch (e) {
    console.warn("[runs] replay failed", (e as Error).message);
    return json("Couldn't reconnect just now.", 503, "store_unavailable");
  }
  if (!stream) return new Response(null, { status: 204 });
  return new Response(stream, { headers: { "content-type": "text/event-stream", "cache-control": "no-store", "x-vercel-ai-ui-message-stream": "v1", "x-accel-buffering": "no" } });
}

/** The Stop button: the run is otherwise allowed to finish with nobody watching. */
export async function DELETE(req: Request, { params }: RouteContext<"/api/runs/[id]">) {
  const { id } = await params;
  const bad = await guard(req, id);
  if (bad) return bad;
  await stopRun(id).catch(() => {});
  return new Response(null, { status: 204 });
}
