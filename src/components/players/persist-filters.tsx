"use client";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useEffect, useRef } from "react";

const KEY = "dls:player-filters:v1";

/** Stores the player-list query (without the page number) on this device; an empty query clears it. */
export function rememberPlayerQuery(qs: string) {
  try {
    const clean = new URLSearchParams(qs);
    clean.delete("page");
    const s = clean.toString();
    if (s) localStorage.setItem(KEY, s);
    else localStorage.removeItem(KEY);
  } catch {}
}

/**
 * Brings back the last player-list filters on this device. Opening /players with no filters in the URL
 * (from the nav, after a refresh, or after visiting a player) restores them. A link that already carries
 * filters is left alone, and is remembered as the new query.
 */
export function PersistPlayerFilters() {
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const restored = useRef(false);

  useEffect(() => {
    if (restored.current) return;
    restored.current = true;
    if (params.toString()) {
      rememberPlayerQuery(params.toString());
      return;
    }
    try {
      const saved = localStorage.getItem(KEY);
      if (saved) router.replace(`${pathname}?${saved}`, { scroll: false });
    } catch {}
    // Runs once per visit; later filter changes are remembered by useQueryUpdate.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return null;
}
