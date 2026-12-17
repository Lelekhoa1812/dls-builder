/** Plain-language description of exactly how each search parameter is matched. Returned by explain_filters and embedded in the prompt. */
export const FILTER_DOCS: Record<string, string> = {
  q: "Name search. The text is lower-cased and accent-folded (Ø->o, é->e), split into up to 5 words, and EVERY word must appear somewhere in the player's searchable name (first name, last name, display name). Order does not matter. Partial words work ('kvara'). Spaces are AND, not OR.",
  pos: "Primary position only, exact match, OR across the list: [CB, LB] means CB or LB. A player whose SECONDARY position is the role is not returned by this filter. Positions: GK, CB, LB, RB, LWB, RWB, DM, CM, AM, LM, RM, LW, RW, SS, CF.",
  card: "Card type, exact match against stored keys (normal, classic, dynamicstar, champion, champion26, dreamstar25, dreamstar26, cultheroes, team2025, team2026, world_cup_heroes, kickoff, kickoff27, seasonpass). Labels such as 'Dream Star 26' are resolved to the key. OR across the list.",
  team: "Team the card currently plays for, exact match on the stored short name ('R Madrid', 'J Turin', 'Manchester C'). Free text is resolved fuzzily against club names, full names and common nicknames; the result reports what it was resolved to and how confident it is. 'Free Agent' holds about 7,500 teamless cards. OR across the list.",
  country: "Player nationality, exact match on the stored country name. Not the same as team. OR across the list.",
  secPos: "Secondary position only: the card's second listed position equals one of these (each card has at most one). Players with no secondary position never match.",
  canPlay: "Natural cover: the primary OR the secondary position equals one of these. Use this for 'who can play X' questions; pos alone would miss players whose second position is X.",
  adaptable: "Adaptable cover: the primary position is a close neighbour of the target (e.g. RWB, RM or CB for RB; DM or AM for CM) and the target is neither their primary nor secondary position. In the builder these show as 'Can adapt'. Goalkeepers never adapt.",
  foot: "Preferred foot: Left, Right or Both.",
  ovrMin: "Inclusive lower bound on the card's displayed OVR (a whole number, e.g. 85).",
  ovrMax: "Inclusive upper bound on the card's displayed OVR.",
  heightMin: "Inclusive lower bound on height in cm. Players with no recorded height never match a height filter.",
  heightMax: "Inclusive upper bound on height in cm.",
  ageMin: "Inclusive lower bound on age. Age is the current calendar year minus birth year, so it can be off by one around birthdays. Players with no birth year never match an age filter.",
  ageMax: "Inclusive upper bound on age.",
  birthYearMin: "Born in or after this calendar year (exact birth-year filter; prefer it over age for 'born in 1990').",
  birthYearMax: "Born in or before this calendar year.",
  market: "Transfer market flag. true: only cards currently on the market (buyable). false: only cards not on it. Leave unset for both.",
  special: "Card class. true: special cards only (any card type other than 'normal'). false: normal/standard cards only. Leave unset for both. To pick one special type (e.g. Champion) use card instead.",
  retired: "Retired or removed cards are hidden unless this is true (then they are mixed in with current players).",
  retiredOnly: "true shows ONLY retired legends / removed cards.",
  minStats: "Per-stat minimum on the in-game 0-100 scale (internally stored x10). A player must meet EVERY minimum listed (AND). Stats: spe speed, acc acceleration, sta stamina, str strength, con ball control, pas passing, sho shooting, tac tackling, gkr GK reactions, gkh GK handling. A value of 85 matches 85.0 and above.",
  sort: "Sort key: ovr (exact decimal OVR, default), total (sum of stats), name, age, height, newest, or any stat key. Ties break on OVR, then total stats. Rows with no value for the sort key go last.",
  dir: "desc by default; asc by default for name and age (youngest first).",
  combining: "Different filters combine with AND. Values inside one list filter (pos, secPos, canPlay, adaptable, card, team, country) combine with OR. Name search words combine with AND.",
};

export const FILTER_SUMMARY = Object.entries(FILTER_DOCS)
  .map(([k, v]) => `- ${k}: ${v}`)
  .join("\n");
