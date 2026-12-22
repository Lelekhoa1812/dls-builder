import type { MetadataRoute } from "next";
import { SITE_URL } from "@/lib/site";

export default function robots(): MetadataRoute.Robots {
  return {
    rules: [
      {
        userAgent: "*",
        // The read-only player API is public and documented in /openapi.json. The longer rule wins over /api/.
        allow: ["/", "/api/players", "/api/search", "/api/facets", "/api/photo/", "/api/crest/"],
        disallow: ["/api/", "/admin/", "/account"],
      },
    ],
    sitemap: `${SITE_URL}/sitemap.xml`,
  };
}
