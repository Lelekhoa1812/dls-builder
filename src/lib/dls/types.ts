import type { Stats } from "./stats";

export type PlayerRow = {
  id: number;
  display_name: string;
  name: string;
  fname: string | null;
  lname: string | null;
  pos: string;
  sec_pos: string | null;
  year: string | null;
  final_ovr: number;
  ovr_exact: string | number | null;
  card_type: string;
  team_name: string | null;
  team_id: number | null;
  country: string | null;
  flag_code: string | null;
  height: number | null;
  weight: number | null;
  birth_year: number | null;
  birth_month: number | null;
  birth_day: number | null;
  foot: string | null;
  stats: Stats;
  total_stat: number | null;
  on_market: boolean | null;
  dynamic_level: number | null;
  has_photo: boolean;
  retired: boolean;
};

export type PlayerDetail = PlayerRow & {
  /** The team named on the card, when it is one with its own page. */
  club: { id: number; slug: string } | null;
  /** False when every card from the nation has been removed from the game. */
  has_nation_page: boolean;
  /** Clubs this person has played for, as far as the data goes. */
  past_teams: string[] | null;
  jersey_number: number | null;
  boot: number | null;
  game_version: string | null;
  synced_at: string | null;
};

export type VersionSnapshot = {
  version_key: string;
  label: string;
  game: string;
  captured_at: string | null;
  pos: string | null;
  card_type: string | null;
  final_ovr: number | null;
  stats: Stats | null;
  team_name: string | null;
};

export type Review = { id: number; author: string; score: number; body: string; created_at: string };

export type Team = {
  id: number;
  name: string;
  full_name: string;
  slug: string;
  kind: "club" | "national" | "allstar";
  league: string | null;
  formation: string | null;
  rating: number | null;
  attack: number | null;
  midfield: number | null;
  defence: number | null;
};
