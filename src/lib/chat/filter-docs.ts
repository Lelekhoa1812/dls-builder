/** Plain-language description of exactly how each search parameter is matched. Returned by explain_filters and embedded in the prompt. */
export const FILTER_DOCS: Record<string, string> = {
  q: "Name search. The text is lower-cased and accent-folded (Ø->o, é->e), split into up to 5 words, and EVERY word must appear somewhere in the player's searchable name (first name, last name, display name). Order does not matter. Partial words work ('kvara'). Spaces are AND, not OR.",
  pos: "Primary position only, exact match, OR across the list: [CB, LB] means CB or LB. A player whose SECONDARY position is the role is not returned by this filter. Positions: GK, CB, LB, RB, LWB, RWB, DM, CM, AM, LM, RM, LW, RW, SS, CF.",
  card: "Card type, exact match against stored keys (normal, classic, dynamicstar, champion, champion26, dreamstar25, dreamstar26, cultheroes, team2025, team2026, world_cup_heroes, kickoff, kickoff27, seasonpass). Labels such as 'Dream Star 26' are resolved to the key. OR across the list.",
  team: "Team the card currently plays for, exact match on the stored short name ('R Madrid', 'J Turin', 'Manchester C'). Free text is resolved fuzzily against club names, full names and common nicknames; the result reports what it was resolved to and how confident it is. 'Free Agent' holds about 7,500 teamless cards. OR across the list.",
  country: "Player nationality, exact match on the stored country name. Not the same as team. OR across the list.",
  foot: "Preferred foot: Left, Right or Both.",
  ovrMin: "Inclusive lower bound on the card's displayed OVR (a whole number, e.g. 85).",
  ovrMax: "Inclusive upper bound on the card's displayed OVR.",
  heightMin: "Inclusive lower bound on height in cm. Players with no recorded height never match a height filter.",
  heightMax: "Inclusive upper bound on height in cm.",
  ageMin: "Inclusive lower bound on age. Age is the current calendar year minus birth year, so it can be off by one around birthdays. Players with no birth year never match an age filter.",
  ageMax: "Inclusive upper bound on age.",
  market: "true: only cards flagged on the transfer market. false: only cards not on it.",
  special: "true: any card type other than 'normal'. false: only 'normal' (standard) cards.",
  retired: "Retired or removed cards are hidden unless this is true.",
  minStats: "Per-stat minimum on the in-game 0-100 scale (internally stored x10). A player must meet EVERY minimum listed (AND). Stats: spe speed, acc acceleration, sta stamina, str strength, con ball control, pas passing, sho shooting, tac tackling, gkr GK reactions, gkh GK handling. A value of 85 matches 85.0 and above.",
  sort: "Sort key: ovr (exact decimal OVR, default), total (sum of stats), name, age, height, newest, or any stat key. Ties break on OVR, then total stats. Rows with no value for the sort key go last.",
  dir: "desc by default; asc by default for name and age (youngest first).",
  combining: "Different filters combine with AND. Values inside one list filter (pos, card, team, country) combine with OR. Name search words combine with AND.",
};

export const FILTER_SUMMARY = Object.entries(FILTER_DOCS)
  .map(([k, v]) => `- ${k}: ${v}`)
  .join("\n");
