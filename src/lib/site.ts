/** The public origin, for share previews, canonical links and the sitemap. Vercel provides the production host. */
const host = process.env.VERCEL_PROJECT_PRODUCTION_URL;
export const SITE_URL = (process.env.NEXT_PUBLIC_SITE_URL ?? (host ? `https://${host}` : "http://localhost:3000")).replace(/\/$/, "");
export const SITE_NAME = "DLS Builder";
