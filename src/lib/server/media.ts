import "server-only";

/** Public-read bucket on the Neon branch's object storage. */
export const bucketUrl = (key: string) => {
  const endpoint = process.env.AWS_ENDPOINT_URL_S3;
  return endpoint ? `${endpoint.replace(/\/$/, "")}/media/${key}` : null;
};

const IMMUTABLE = "public, max-age=604800, s-maxage=2592000, stale-while-revalidate=2592000";

/** Streams the first source that answers 200 with an image. */
export async function proxyImage(sources: (string | null)[], fallbackStatus = 404) {
  for (const src of sources) {
    if (!src) continue;
    try {
      const res = await fetch(src, { headers: { "User-Agent": "dls-builder/1.0" }, next: { revalidate: 2592000 }, signal: AbortSignal.timeout(8000) });
      const type = res.headers.get("content-type") ?? "";
      if (res.ok && type.startsWith("image/")) {
        return new Response(res.body, { headers: { "Content-Type": type, "Cache-Control": IMMUTABLE, "X-Image-Source": new URL(src).hostname } });
      }
    } catch {
      /* try next source */
    }
  }
  return new Response(null, { status: fallbackStatus, headers: { "Cache-Control": "public, s-maxage=86400" } });
}
