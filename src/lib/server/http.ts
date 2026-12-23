import "server-only";
import { unstable_rethrow } from "next/navigation";
import { limit, limitLocal, clientFingerprint } from "./ratelimit";

const TITLES: Record<number, string> = {
  400: "Bad request", 401: "Sign in required", 403: "Not allowed", 404: "Not found", 409: "Conflict", 413: "Too large", 422: "Invalid details", 429: "Too many requests", 500: "Server error", 503: "Unavailable",
};

/** RFC 9457 problem details. `error` repeats the message for the site's own client code. */
export function problem(status: number, message: string, extra: Record<string, unknown> = {}, headers: HeadersInit = {}) {
  return Response.json(
    { type: "about:blank", title: TITLES[status] ?? "Error", status, detail: message, error: message, ...extra },
    { status, headers: { "Content-Type": "application/problem+json", "Cache-Control": "no-store", ...headers } },
  );
}

/** Wraps a route handler so an unexpected failure is logged and answered as JSON, never as an HTML error page. */
export function route<A extends unknown[]>(handler: (...args: A) => Promise<Response>) {
  return async (...args: A): Promise<Response> => {
    try {
      return await handler(...args);
    } catch (e) {
      unstable_rethrow(e);
      const req = args[0];
      console.error("api error", { path: req instanceof Request ? new URL(req.url).pathname : "?", message: e instanceof Error ? e.message : String(e) });
      return problem(500, "Something went wrong on our side. Try again in a moment.");
    }
  };
}

/** Shared-store limit for writes and costly calls. Returns the 429 to send, or null when the caller may go on. */
export async function tooMany(req: Request, bucket: string, perMinute: number, message = "Too many requests. Try again in a minute.") {
  const { ip } = await clientFingerprint(req);
  return (await limit(bucket, ip, perMinute)).success ? null : problem(429, message, {}, { "Retry-After": "60" });
}
/** Per-instance limit for cheap public reads, where a Redis round trip would cost more than the query it protects. */
export async function tooManyReads(req: Request, bucket: string, perMinute = 240) {
  const { ip } = await clientFingerprint(req);
  return limitLocal(bucket, ip, perMinute).success ? null : problem(429, "Too many requests. Try again in a minute.", {}, { "Retry-After": "60" });
}
export const readJson = (req: Request): Promise<unknown> => req.json().catch(() => null);
/** readJson for bodies that have a sensible largest size. Too large reads as no body, which callers refuse. */
export async function readJsonUpTo(req: Request, maxChars: number): Promise<unknown> {
  const raw = await req.text().catch(() => "");
  if (raw.length > maxChars) return null;
  try {
    return JSON.parse(raw);
  } catch {
    return null;
  }
}
