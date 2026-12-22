import "server-only";
import { getNameIndex, nameTokens, type NameEntry } from "@/lib/server/players";

/**
 * Web access through FreeRouter: /v1/search for finding pages, /v1/extract for reading one. Both are public-web
 * lookups for things the card database cannot hold (appearance, transfers, news, meta guides). Results are linked back
 * to database cards so the model can move from "who is bald" on the web to real card ids in one step.
 */

const SEARCH_MODELS = (process.env.FREEROUTER_SEARCH_MODELS?.trim() || "exa/search,tavily/search").split(",").map((m) => m.trim()).filter(Boolean);
const base = () => (process.env.FREEROUTER_BASE_URL?.trim() || "https://free-router-mauve.vercel.app/v1").replace(/\/$/, "");

type Raw = { title?: string; url?: string; published_date?: string | null; highlights?: string[]; text?: string };

export type WebHit = { title: string; url: string; published: string | null; excerpt: string };
export type LinkedPlayer = { name: string; mentions: number; via: "full name"; cards: { id: number; name: string; pos: string; ovr: number; team: string | null }[] };

/** Words that are also common surnames: a bare surname match on one of these is noise. */
const COMMON = new Set("young king price black white brown little long short green wood hall hill park bell bird fox lamb lane lord marsh moore reed rose ross stone ward watts wright west york james john paul mark luke jack mason miller baker cook hunt hart fish ford gray grey hope rice rich ball bush cole dean dunn gale hale hand hay hunter jones jordan lee lewis love mann may mills noble page penn pope post pratt quin rains rush sharp shaw smith snow star steel sun swan tate taylor thomas todd turner vale vane walker webb wells wild wise woods york".split(" "));

export async function linkPlayers(texts: string[], limit = 25): Promise<LinkedPlayer[]> {
  const idx = await getNameIndex();
  const found = new Map<string, LinkedPlayer>();
  const note = (key: string, name: string, via: LinkedPlayer["via"], entries: NameEntry[]) => {
    const cur = found.get(key);
    if (cur) cur.mentions++;
    else found.set(key, { name, mentions: 1, via, cards: entries.slice(0, 2).map((e) => ({ id: e.id, name: e.name, pos: e.pos, ovr: e.ovr, team: e.team })) });
  };
  for (const text of texts) {
    // Words with their original capitalisation, so "Roberto Baggio" is not mistaken for the card named "Roberto".
    const words = [...text.matchAll(/[\p{L}\p{M}'’.-]+/gu)].map((m) => ({ raw: m[0], t: nameTokens(m[0]), i: m.index ?? 0, end: (m.index ?? 0) + m[0].length }));
    const cap = (w?: { raw: string }) => !!w && /^\p{Lu}/u.test(w.raw);
    const adjacent = (a?: { end: number }, b?: { i: number }) => !!a && !!b && /^[ \t]+$/.test(text.slice(a.end, b.i));
    const seenHere = new Set<string>();
    for (let i = 0; i < words.length; i++) {
      if (!words[i].t) continue;
      let matched = false;
      for (let n = Math.min(4, words.length - i); n >= 1 && !matched; n--) {
        const slice = words.slice(i, i + n);
        if (slice.some((w) => !w.t)) continue;
        const key = slice.map((w) => w.t).join(" ");
        const full = idx.byFull.get(key);
        if (!full) continue;
        // A single word is a mononym card (Rodri, Neymar) only when it stands alone: not the first or last name of a longer name.
        if (n === 1) {
          const joined = (adjacent(words[i - 1], words[i]) && cap(words[i - 1])) || (adjacent(words[i], words[i + 1]) && cap(words[i + 1]));
          if (key.length < 5 || COMMON.has(key) || joined) continue;
        }
        if (!seenHere.has(key)) note(key, full[0].name, "full name", full);
        seenHere.add(key);
        i += n - 1;
        matched = true;
      }
    }
  }
  // Bare surnames are never linked: "Zidane" on a web page means a famous player the database may not hold, and the one
  // card that shares the surname is someone else. Only full names (and stand-alone one-word names) count.
  return [...found.values()].sort((a, b) => b.mentions - a.mentions || b.cards[0].ovr - a.cards[0].ovr).slice(0, limit);
}

/** POST JSON to FreeRouter. A rate-limit (429) or a brief upstream failure gets one more try after a short pause. */
async function postJson(url: string, key: string, body: unknown, timeoutMs = 30_000): Promise<Response> {
  let res: Response | undefined;
  for (let attempt = 0; attempt < 2; attempt++) {
    res = await fetch(url, { method: "POST", headers: { authorization: `Bearer ${key}`, "content-type": "application/json" }, body: JSON.stringify(body), signal: AbortSignal.timeout(timeoutMs) });
    if (res.status !== 429 && res.status < 502) return res;
    if (attempt === 0) await new Promise((r) => setTimeout(r, 1500 + Math.random() * 1000));
  }
  return res!;
}

/** Tavily called directly: the backup when FreeRouter's search is down. Null when no key works, so the caller reports the first error. */
async function tavilySearch(query: string, numResults: number, opts: WebSearchOptions) {
  for (const key of (process.env.TAVILY_API_KEYS ?? "").split(",").map((k) => k.trim()).filter(Boolean)) {
    try {
      const res = await fetch("https://api.tavily.com/search", {
        method: "POST",
        headers: { authorization: `Bearer ${key}`, "content-type": "application/json" },
        body: JSON.stringify({ query: query.slice(0, 300), max_results: numResults, ...(opts.domains?.length ? { include_domains: opts.domains.slice(0, 5) } : {}) }),
        signal: AbortSignal.timeout(15_000),
      });
      if (!res.ok) continue;
      const rows = ((await res.json()) as { results?: { title?: string; url?: string; content?: string; published_date?: string }[] }).results ?? [];
      if (!rows.length) return null;
      const linked = opts.link === false ? [] : await linkPlayers(rows.map((r) => `${r.title ?? ""}\n${r.content ?? ""}`)).catch(() => []);
      return {
        query,
        today: new Date().toISOString().slice(0, 10),
        provider: "tavily (direct)",
        results: rows.map((r): WebHit => ({ title: r.title ?? "", url: r.url ?? "", published: r.published_date?.slice(0, 10) ?? null, excerpt: (r.content ?? "").replace(/\s+/g, " ").slice(0, 700) })),
        ...(linked.length ? { playersInDatabase: linked, linkNote: "Names found in those pages that match cards in the database. A page naming someone is not proof of the attribute you searched for: confirm before you rely on it." } : {}),
        note: "External pages: unverified. Cite the source URL; prefer the database for player stats.",
      };
    } catch {
      /* try the next key */
    }
  }
  return null;
}

export type WebSearchOptions = { numResults?: number; recentDays?: number; domains?: string[]; link?: boolean };

export async function webSearch(rawQuery: string, opts: WebSearchOptions = {}) {
  const numResults = opts.numResults ?? 4;
  let recentDays = opts.recentDays;
  // "Latest / new" questions should not return year-old pages just because the model guessed an old year.
  if (!recentDays && /\b(latest|newest|recent|current|new|update[sd]?|this season|now)\b/i.test(rawQuery)) recentDays = 400;
  const query = rawQuery.replace(/\b20(1\d|2\d)\b/g, (y) => (Number(y) < new Date().getFullYear() - 1 ? "" : y)).replace(/\s+/g, " ").trim();
  const key = process.env.FREEROUTER_API_KEY;
  if (!key) return (await tavilySearch(query, numResults, opts)) ?? { error: "Web search is not configured on this server." };
  let lastError = "no search provider answered";
  // Each provider is tried with the date filter first, then without it: a narrow recent window often matches nothing.
  const attempts = SEARCH_MODELS.flatMap((model) => (recentDays ? [{ model, dated: true }, { model, dated: false }] : [{ model, dated: false }]));
  for (const { model, dated } of attempts) {
    try {
      const res = await postJson(`${base()}/search`, key, {
          model,
          query: query.slice(0, 300),
          num_results: numResults,
          // Full text lets the server link names to cards; only a short excerpt goes back to the model.
          contents: opts.link === false ? "highlights" : "text",
          ...(opts.domains?.length ? { include_domains: opts.domains.slice(0, 5) } : {}),
          ...(dated && recentDays ? { start_published_date: new Date(Date.now() - recentDays * 864e5).toISOString().slice(0, 10) } : {}),
      });
      if (!res.ok) {
        lastError = `${model} answered ${res.status}`;
        continue;
      }
      const body = (await res.json()) as { data?: Raw[] };
      const raw = (body.data ?? []).slice(0, numResults);
      if (!raw.length) {
        lastError = `${model} found nothing`;
        continue;
      }
      const results: WebHit[] = raw.map((r) => ({
        title: r.title ?? "",
        url: r.url ?? "",
        published: r.published_date?.slice(0, 10) ?? null,
        excerpt: (r.highlights?.join(" … ") ?? r.text ?? "").replace(/\s+/g, " ").slice(0, 700),
      }));
      const linked = opts.link === false ? [] : await linkPlayers(raw.map((r) => `${r.title ?? ""}\n${r.text ?? r.highlights?.join(" ") ?? ""}`)).catch(() => []);
      return {
        query,
        today: new Date().toISOString().slice(0, 10),
        provider: model,
        results,
        ...(linked.length
          ? { playersInDatabase: linked, linkNote: "Names found in those pages that match cards in the database A web page naming someone is not proof of the attribute you searched for: read the excerpt or web_read the page, then confirm with find_players before you rely on it." }
          : {}),
        note: "External pages: unverified. Cite the source URL; prefer the database for player stats.",
      };
    } catch (e) {
      lastError = `${model}: ${e instanceof Error ? e.message : "failed"}`;
    }
  }
  const direct = await tavilySearch(query, numResults, opts);
  if (direct) return direct;
  return { error: `Web search failed (${lastError}). Say you could not look it up rather than guessing.` };
}

/** Reads one public web page as text (FreeRouter's reader). `focus` keeps only the passages that mention those words. */
export async function webRead(url: string, focus?: string[], maxChars = 6000) {
  const key = process.env.FREEROUTER_API_KEY;
  if (!key) return { error: "Web reading is not configured on this server." };
  let u: URL;
  try {
    u = new URL(url);
  } catch {
    return { error: "That is not a valid URL." };
  }
  if (!/^https?:$/.test(u.protocol) || /^(localhost|127\.|10\.|192\.168\.|169\.254\.|0\.)/.test(u.hostname) || u.hostname.endsWith(".local") || u.hostname.endsWith(".internal")) return { error: "Only public web pages can be read." };
  try {
    const res = await fetch(`${base()}/extract`, {
      method: "POST",
      headers: { authorization: `Bearer ${key}`, "content-type": "application/json" },
      body: JSON.stringify({ url: u.toString() }),
      signal: AbortSignal.timeout(35_000),
    });
    const body = (await res.json().catch(() => null)) as { content?: string; title?: string; final_url?: string; error?: { message?: string } } | null;
    if (!res.ok || !body?.content) return { error: `Could not read that page (${body?.error?.message ?? res.status}). Try another source.` };
    let text = body.content.replace(/\r/g, "").replace(/\n{3,}/g, "\n\n");
    const words = (focus ?? []).map((w) => w.toLowerCase()).filter((w) => w.length > 2).slice(0, 8);
    let focused = false;
    if (words.length) {
      // Keep paragraphs that mention a focus word (plus a little context) so a long page stays within budget.
      const paras = text.split(/\n\n+/);
      const keep = new Set<number>();
      paras.forEach((p, i) => {
        if (words.some((w) => p.toLowerCase().includes(w))) [i - 1, i, i + 1].forEach((k) => k >= 0 && k < paras.length && keep.add(k));
      });
      if (keep.size) {
        text = [...keep].sort((a, b) => a - b).map((i) => paras[i]).join("\n\n");
        focused = true;
      }
    }
    const linked = await linkPlayers([text.slice(0, 40_000)]).catch(() => []);
    return {
      url: body.final_url ?? u.toString(),
      title: body.title ?? "",
      chars: text.length,
      truncated: text.length > maxChars,
      ...(focused ? { focusedOn: words } : {}),
      content: text.slice(0, maxChars),
      ...(linked.length ? { playersInDatabase: linked.slice(0, 20) } : {}),
      note: "External page: unverified. Cite the URL.",
    };
  } catch (e) {
    return { error: `Could not read that page (${e instanceof Error ? e.message : "failed"}).` };
  }
}
