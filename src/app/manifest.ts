import type { MetadataRoute } from "next";
import { SITE_NAME } from "@/lib/site";

export default function manifest(): MetadataRoute.Manifest {
  return {
    id: "/",
    name: SITE_NAME,
    short_name: "DLS",
    description: "Dream League Soccer player database and squad builder.",
    lang: "en-AU",
    start_url: "/",
    display: "standalone",
    background_color: "#090d0b",
    theme_color: "#090d0b",
    icons: [
      { src: "/icon-192.png", sizes: "192x192", type: "image/png" },
      { src: "/icon-512.png", sizes: "512x512", type: "image/png" },
      { src: "/icon-maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
    shortcuts: [
      { name: "Builder", url: "/squad-builder" },
      { name: "Player database", url: "/players" },
      { name: "Favourites", url: "/favourites" },
    ],
  };
}
