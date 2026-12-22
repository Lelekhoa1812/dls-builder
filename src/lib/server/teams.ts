import "server-only";
import { query } from "./db";
import { cached } from "./cache";
import { LIST_COLUMNS, inTeams } from "./players";
import type { PlayerRow } from "@/lib/dls/types";

export type PositionGroup = "GK" | "DEF" | "MID" | "ATT";
export const POSITION_GROUPS: { key: PositionGroup; label: string }[] = [
  { key: "GK", label: "Goalkeepers" },
  { key: "DEF", label: "Defenders" },
  { key: "MID", label: "Midfielders" },
  { key: "ATT", label: "Attackers" },
];

const POS_GROUP: Record<string, PositionGroup> = {
  GK: "GK",
  CB: "DEF", LB: "DEF", RB: "DEF", LWB: "DEF", RWB: "DEF",
  DM: "MID", CM: "MID", AM: "MID", LM: "MID", RM: "MID",
  LW: "ATT", RW: "ATT", SS: "ATT", CF: "ATT",
};

/** Maps a position code to its roster group. Unknown codes fall through to attackers. */
export function positionGroup(pos: string): PositionGroup {
  return POS_GROUP[pos] ?? "ATT";
}

const GROUP_RANK_SQL = `case when pos = 'GK' then 0
  when pos in ('CB','LB','RB','LWB','RWB') then 1
  when pos in ('DM','CM','AM','LM','RM') then 2
  else 3 end`;

export type NationSummary = {
  country: string;
  flag_code: string | null;
  players: number;
  best: number | null;
  top11: number | null;
};

/** Roster for a club or national team, including national and all-star call-ups. Hidden and removed cards are excluded. */
export async function getTeamRoster(teamName: string): Promise<PlayerRow[]> {
  return cached(`roster:${teamName}`, 6 * 3600, () =>
    query<PlayerRow>(
      `select ${LIST_COLUMNS} from players
       where ${inTeams("$1")} and not hidden and not retired
       order by ${GROUP_RANK_SQL}, final_ovr desc, total_stat desc nulls last, id`,
      [[teamName]],
    ),
  );
}

/** Every nation with at least one visible player: player count, best overall, and average of the best 11 people (one card each). */
export async function getNations(): Promise<NationSummary[]> {
  return cached("nations", 6 * 3600, async () => {
    const rows = await query<{ country: string; flag_code: string | null; players: number; best: string | number | null; top11: string | number | null }>(
      `with cards as (
         select id, country, flag_code, final_ovr,
                row_number() over (partition by country, lower(display_name) order by final_ovr desc, id) as nth_card
         from players
         where country is not null and not hidden and not retired
       ), eligible as (
         select *, row_number() over (partition by country, nth_card order by final_ovr desc, id) as place from cards
       )
       select country, max(flag_code) as flag_code, count(*)::int as players,
              max(final_ovr) as best,
              round(avg(final_ovr) filter (where nth_card = 1 and place <= 11), 1)::float8 as top11
       from eligible
       group by country
       order by country`,
    );
    return rows.map((r) => ({
      country: r.country,
      flag_code: r.flag_code,
      players: Number(r.players),
      best: r.best == null ? null : Number(r.best),
      top11: r.top11 == null ? null : Number(r.top11),
    }));
  }, "shared");
}

/** Roster for one nation, matched on the players.country name. */
export async function getNationRoster(country: string): Promise<PlayerRow[]> {
  return cached(`nation-roster:${country}`, 6 * 3600, () =>
    query<PlayerRow>(
      `select ${LIST_COLUMNS} from players
       where country = $1 and not hidden and not retired
       order by ${GROUP_RANK_SQL}, final_ovr desc, total_stat desc nulls last, id`,
      [country],
    ),
  );
}
