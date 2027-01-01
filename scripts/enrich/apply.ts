/* Merges data/enrichment/players.json (see build.py) into the source cards: extra second positions and former clubs. */
import { readFileSync } from "node:fs";

type Card = { id: number; name: string; fname?: string | null; lname?: string | null; pos: string; sec_pos?: string | null; card_type?: string; team_name?: string | null; birth_year?: number | null; birth_month?: number | null; birth_day?: number | null };
type Extra = { p?: string[]; t?: string[] };

/** Same folding as build.py, so both sides name a person the same way. */
const words = (s: string) =>
  s.replace(/[øØ]/g, "o").replace(/[æÆ]/g, "ae").replace(/ß/g, "ss").replace(/[đĐ]/g, "d").replace(/[łŁ]/g, "l").replace(/[ı]/g, "i")
    .normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().split(/[^a-z0-9]+/).filter(Boolean).join(" ");

export function personKey(c: Card): string | null {
  if (!c.birth_year || c.birth_year <= 1900) return null;
  const name = words(`${(c.fname ?? "").trim()} ${(c.lname ?? c.name).trim()}`.trim());
  return `${name}|${c.birth_year}-${String(c.birth_month ?? 0).padStart(2, "0")}-${String(c.birth_day ?? 0).padStart(2, "0")}`;
}

const read = <T,>(file: string): T => JSON.parse(readFileSync(`data/enrichment/${file}`, "utf8"));
/** Hand-researched positions, each with its source, for people the line-up data is too recent for. Keyed by name and birth year. */
type Researched = Record<string, { p: string[]; sources: string[] }>;

export function enrich(cards: Card[], data: Record<string, Extra> = read("players.json"), legends: Researched = read("legends.json")) {
  // Former clubs are clubs only: a card can name a national team where its club is not in the game.
  const national = new Set((JSON.parse(readFileSync("data/source/embedded_teams.json", "utf8")) as { name: string; kind: string }[]).filter((t) => t.kind !== "club").map((t) => t.name));
  // Many special cards record only the birth year: they take the key of the one fully dated namesake of that year.
  const dated = new Map<string, Set<string>>();
  for (const c of cards) {
    const key = personKey(c);
    if (key && !key.endsWith("-00-00")) dated.set(key.slice(0, -6), (dated.get(key.slice(0, -6)) ?? new Set()).add(key));
  }
  const keyOf = (c: Card) => {
    const key = personKey(c);
    const full = key?.endsWith("-00-00") ? dated.get(key.slice(0, -6)) : undefined;
    return full?.size === 1 ? [...full][0] : key;
  };
  // Every club any of the person's own cards names counts too.
  const onCards = new Map<string, Set<string>>();
  for (const c of cards) {
    const key = keyOf(c);
    if (key && c.team_name && c.team_name !== "Free Agent" && !national.has(c.team_name)) onCards.set(key, (onCards.get(key) ?? new Set()).add(c.team_name));
  }
  // Legends known by one name ("Pedri") are listed under it. It only counts for a person who has a special card,
  // so that an unrelated namesake born the same year gains nothing.
  const special = new Set(cards.filter((c) => c.card_type && c.card_type !== "normal").map(keyOf));
  return (c: Card) => {
    const key = keyOf(c);
    const extra = (key && data[key]) || {};
    const own = c.sec_pos ? c.sec_pos.split(",") : [];
    // A goalkeeper card stays a goalkeeper, and an outfield card never gains goal.
    const legend = legends[words(`${(c.fname ?? "").trim()} ${(c.lname ?? c.name).trim()}`) + `|${c.birth_year}`]
      ?? (special.has(key) ? legends[`${words(c.name)}|${c.birth_year}`] : undefined);
    const added = c.pos === "GK" ? [] : [...(extra.p ?? []), ...(legend?.p ?? [])];
    const seconds = [...new Set([...own, ...added])].filter((p) => p !== c.pos);
    const teams = [...new Set([...(extra.t ?? []), ...((key && onCards.get(key)) || [])])].sort();
    return { sec_pos: seconds.length ? seconds.join(",") : null, past_teams: teams };
  };
}
