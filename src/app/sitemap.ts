import type { MetadataRoute } from "next";
import { SITE_URL } from "@/lib/site";
import { query } from "@/lib/server/db";

const base = SITE_URL;

export const revalidate = 86400;

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const [players, teams, versions, seasons] = await Promise.all([
    query<{ id: number }>("select id::int id from players where not hidden and not retired order by final_ovr desc limit 5000"),
    query<{ slug: string }>("select slug from teams"),
    query<{ key: string }>("select key from game_versions"),
    query<{ id: number }>("select id from seasons"),
  ]);
  const statics = ["", "/players", "/squad-builder", "/upgrade", "/compare", "/compare/squads", "/clubs", "/nations", "/versions", "/seasons", "/glossary", "/community"];
  return [
    ...statics.map((p) => ({ url: `${base}${p}`, changeFrequency: "daily" as const, priority: p === "" ? 1 : 0.8 })),
    ...teams.map((t) => ({ url: `${base}/clubs/${t.slug}`, changeFrequency: "weekly" as const, priority: 0.5 })),
    ...versions.map((v) => ({ url: `${base}/versions/${v.key}`, changeFrequency: "monthly" as const, priority: 0.4 })),
    ...seasons.map((s) => ({ url: `${base}/seasons/${s.id}`, changeFrequency: "monthly" as const, priority: 0.4 })),
    ...players.map((p) => ({ url: `${base}/players/${p.id}`, changeFrequency: "weekly" as const, priority: 0.6 })),
  ];
}
