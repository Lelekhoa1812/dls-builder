/** Plain-language description of exactly how each search parameter is matched. Returned by explain_filters and embedded in the prompt. */
const CORE_DOCS: Record<string, string> = {
  q: "Name search. The text is lower-cased and accent-folded (Ø->o, é->e), split into up to 5 words, and EVERY word must appear somewhere in the player's searchable name (first name, last name, display name). Order does not matter. Partial words work ('kvara'). Spaces are AND, not OR.",
  pos: "Primary position only, exact match, OR across the list: [CB, LB] means CB or LB. A player whose SECONDARY position is the role is not returned by this filter. Positions: GK, CB, LB, RB, LWB, RWB, DM, CM, AM, LM, RM, LW, RW, SS, CF.",
  card: "Card type, exact match against stored keys (normal, classic, dynamicstar, champion, champion26, dreamstar25, dreamstar26, cultheroes, team2025, team2026, world_cup_heroes, kickoff, kickoff27, seasonpass). Labels such as 'Dream Star 26' are resolved to the key. OR across the list.",
  team: "Team the card currently plays for, exact match on the stored short name ('R Madrid', 'J Turin', 'Manchester C'). Free text is resolved fuzzily against club names, full names and common nicknames; the result reports what it was resolved to and how confident it is. 'Free Agent' holds about 7,500 teamless cards. OR across the list.",
  exPlayers: "Former players too.",
  country: "Player nationality, exact match on the stored country name. Not the same as team. OR across the list.",
  secPos: "Secondary position only: one of the card's second positions is one of these (a card can have several). Players with no secondary position never match.",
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
  combining: "Plain filters combine with AND, and values inside one list filter (pos, team, country, card...) with OR. For OR across DIFFERENT filters use anyOf: [{...},{...}] (at least one group matches); for NOT use noneOf; for (A or B) AND (C or D) use allOf: [{anyOf:[A,B]},{anyOf:[C,D]}]. So AND, OR and NOT can all be combined: never tell the user a combination is impossible. Example, 'Brazilians or anyone at Arsenal, but no goalkeepers over 33': anyOf:[{country:['Brazil']},{team:['Arsenal']}], noneOf:[{pos:['GK'],ageMin:34}].",
};

/** Newer filters: documented by explain_filters and in each tool's schema, kept out of the always-on prompt. */
const EXTRA_DOCS: Record<string, string> = {
  nameStarts: "The card's DISPLAY name (as shown) starts with this text, accent-insensitive: 'A' finds Álvaro Fidalgo and Achraf Hakimi. This is the one for 'names that start with A'. q is a contains search and cannot do this.",
  firstStarts: "First name starts with this. Single-name cards (Rodri, Neymar) have the whole name as first name.",
  lastStarts: "Last name starts with this ('Ø' also matches 'O').",
  nameEnds: "Display name ends with this ('inho' finds Ronaldinho, Fabinho).",
  nameNot: "Words the name must not contain; each one excludes. Combine with q or nameStarts.",
  nameLenMin: "Minimum characters in the display name (spaces count). With nameLenMax it finds short or long names.",
  weightMin: "Inclusive lower bound on weight in kg (every card has one). weightMax is the upper bound.",
  jersey: "Shirt number. About half of the cards have one; the rest never match.",
  birthMonth: "Born in this month (1-12). Only cards with a known birth month match (about 93%).",
  hasSecPos: "true: has a second position, false: has none (about 3,500 cards have none).",
  maxStats: "Per-stat maximum on the 0-100 scale: { spe: 60 } finds slow players. Combine with minStats for a band.",
  mix: "Sort key built from several stats: 'spe:1,acc:1' sorts by speed plus acceleration, 'con:1,pas:1,sho:0.5' by a weighted sum. Weights 0-10; overrides sort and dir.",
};
export const FILTER_DOCS: Record<string, string> = { ...CORE_DOCS, ...EXTRA_DOCS };

export const FILTER_SUMMARY = Object.entries(CORE_DOCS)
  .map(([k, v]) => `- ${k}: ${v}`)
  .join("\n");
