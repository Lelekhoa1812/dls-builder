/**
 * Fuzzy name resolution for the AI assistant. The database stores abbreviated club names
 * ("R Madrid", "J Turin", "Manchester C"), so a user saying "Real Madrid" or "man city" must be mapped
 * onto the exact stored value before it can be used as a filter. Pure functions, no I/O.
 */

export const fold = (s: string) =>
  s
    .replace(/[øØ]/g, "o").replace(/[æÆ]/g, "ae").replace(/ß/g, "ss").replace(/[đĐ]/g, "d").replace(/[łŁ]/g, "l")
    .normalize("NFD").replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/&/g, " and ")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();

const STOP = new Set(["fc", "cf", "afc", "the", "of", "de", "club", "and", "ac", "as", "sc"]);
const tokens = (s: string) => fold(s).split(" ").filter(Boolean);
const keyTokens = (s: string) => {
  const t = tokens(s);
  const k = t.filter((x) => !STOP.has(x));
  return k.length ? k : t;
};

/** Common nicknames and abbreviations mapped to a phrase that appears in the club's name or full name. */
export const ALIASES: Record<string, string> = {
  "man city": "manchester city", city: "manchester city", mcfc: "manchester city",
  "man utd": "manchester united", "man united": "manchester united", "man u": "manchester united", united: "manchester united", mufc: "manchester united",
  spurs: "tottenham hotspur", tottenham: "tottenham hotspur", lfc: "liverpool", cfc: "chelsea", gunners: "arsenal", toffees: "everton",
  magpies: "newcastle united", villa: "aston villa", wolves: "wolverhampton wanderers", forest: "nottingham forest",
  psg: "paris saint germain", "paris sg": "paris saint germain", barca: "barcelona", fcb: "barcelona", real: "real madrid",
  "atletico": "atletico madrid", atleti: "atletico madrid", "inter": "inter milan", internazionale: "inter milan", "ac milan": "ac milan", milan: "ac milan",
  juve: "juventus", "bayern": "bayern munich", "dortmund": "borussia dortmund", bvb: "borussia dortmund",
  "sporting": "sporting cp", "sporting lisbon": "sporting cp", "celtic": "celtic", "ajax": "ajax", "psv": "psv eindhoven",
  "leverkusen": "bayer leverkusen", "gladbach": "borussia monchengladbach", "lyon": "olympique lyonnais", "marseille": "olympique de marseille",
};

export type Candidate = { value: string; labels: string[] };
export type Match = { value: string; score: number; via: string };

function scoreLabel(q: string, qTokens: string[], label: string): number {
  const l = fold(label);
  if (!l) return 0;
  if (l === q) return 100;
  const lTokens = l.split(" ");
  const lKey = keyTokens(label);
  if (qTokens.length && qTokens.join(" ") === lKey.join(" ")) return 96;
  if (l.startsWith(q + " ") || l.startsWith(q)) return 88;
  if ((" " + l + " ").includes(" " + q + " ")) return 82;
  // Every query token is the start of some label token: "man city" ~ "manchester city", "r madrid" ~ "real madrid".
  const prefixAll = qTokens.every((t) => lTokens.some((x) => x.startsWith(t)));
  if (prefixAll && qTokens.length) {
    // Prefer tight labels: penalise extra label tokens a little.
    return 74 - Math.min(10, Math.max(0, lKey.length - qTokens.length) * 2);
  }
  if (l.includes(q) && q.length >= 4) return 60;
  const hit = qTokens.filter((t) => t.length >= 3 && lTokens.some((x) => x.startsWith(t) || (t.length >= 4 && x.includes(t)))).length;
  if (hit && qTokens.length) return 30 + Math.round((hit / qTokens.length) * 25);
  return 0;
}

/** Rank candidates for a free-text query. Scores run 0-100; anything under 40 is a weak guess. */
export function rankCandidates(query: string, candidates: Candidate[], limit = 5): Match[] {
  const q = fold(query);
  if (!q) return [];
  const forms = [q];
  const alias = ALIASES[q];
  if (alias) forms.push(alias);
  const out: Match[] = [];
  for (const c of candidates) {
    let best = 0;
    let via = "";
    for (const form of forms) {
      const qt = form.split(" ").filter(Boolean);
      for (const label of [c.value, ...c.labels]) {
        const s = scoreLabel(form, qt, label) - (form === q ? 0 : 2);
        if (s > best) {
          best = s;
          via = label;
        }
      }
    }
    if (best >= 30) out.push({ value: c.value, score: best, via });
  }
  return out.sort((a, b) => b.score - a.score || a.value.length - b.value.length).slice(0, limit);
}

export type Resolution = { input: string; value: string | null; confidence: "exact" | "likely" | "ambiguous" | "none"; alternatives: string[] };

/** Resolve one user phrase onto a stored value, saying how sure we are. */
export function resolveOne(input: string, candidates: Candidate[]): Resolution {
  const raw = input.trim();
  const exact = candidates.find((c) => c.value === raw);
  if (exact) return { input, value: exact.value, confidence: "exact", alternatives: [] };
  const ranked = rankCandidates(raw, candidates, 4);
  const [top, second] = ranked;
  if (!top || top.score < 55) return { input, value: null, confidence: "none", alternatives: ranked.map((r) => r.value) };
  if (second && second.score >= top.score - 3 && second.value !== top.value)
    return { input, value: top.value, confidence: "ambiguous", alternatives: ranked.map((r) => r.value) };
  return { input, value: top.value, confidence: top.score >= 95 ? "exact" : "likely", alternatives: ranked.slice(1).filter((r) => r.score >= 60).map((r) => r.value) };
}
