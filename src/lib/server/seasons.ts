import "server-only";
import { query } from "./db";
import { cached } from "./cache";
import { getPlayersByIds } from "./players";
import type { PlayerRow } from "@/lib/dls/types";
import { CHALLENGE, FORMATS, entryFee, entryRules, matchCoins, medals, passCurrency, passTiers, type Medal, type PassTier, type RawEntry, type RawPrizes, type RawReward } from "@/lib/dls/rewards";

/** Logo keys are stored with their folder, e.g. "seasons/eventlogo_2.png". Every stored key returned 200 image/png. */
export const MEDIA_BASE = "https://media.dls-hung1001.io.vn";
const TTL = 3600;
export const DAY_MS = 86_400_000;
const logoUrl = (key: string | null) => (key ? `${MEDIA_BASE}/${key}` : null);

/** Every timed item carries epoch milliseconds. endsAt null means the source records no end. */
export type Timed = { startsAt: number; endsAt: number | null };
export type Phase = "live" | "upcoming" | "ended";

export type PlayerChip = Pick<PlayerRow, "id" | "display_name" | "pos" | "final_ovr">;

export type Season = Timed & {
  id: number;
  name: string;
  tiers: number;
  logoUrl: string | null;
  colorTop: string | null;
  colorBottom: string | null;
  textColor: string | null;
};

export type SeasonPass = Season & {
  ladder: PassTier[];
  standard: { coins: number; gems: number };
  premium: { coins: number; gems: number };
  /** Cards given away on the way up, best track first. */
  players: Record<number, PlayerChip>;
};

/** What an event or draft pays out, and what it asks for. */
export type Payout = { medals: Medal[]; matchCoins: string | null };
export type SeasonEvent = Timed & Payout & { id: number; name: string; typeName: string | null; logoUrl: string | null; format: string | null; rules: string[]; fee: string | null; attempts: number | null; lives: number | null };

export type Draft = Timed & Payout & { id: number; name: string; typeName: string | null; entry: string | null; stars: PlayerChip[] };

export type TourTier = { tier: number; points: number; reward: string };
export type TourPoints = { action: string; values: Record<string, number> };
export type ClassicTour = Timed & { id: string; name: string; tierCount: number; players: PlayerChip[]; ladder: TourTier[]; matchPoints: TourPoints[] };

/** Classifies a timed item against now. Ends are exclusive: an item is ended once now reaches endsAt. */
export function phaseOf(t: Timed, now = Date.now()): Phase {
  if (now < t.startsAt) return "upcoming";
  if (t.endsAt !== null && now >= t.endsAt) return "ended";
  return "live";
}

export function classify<T extends Timed>(items: T[], now = Date.now()): (T & { phase: Phase })[] {
  return items.map((item) => ({ ...item, phase: phaseOf(item, now) }));
}

const SYDNEY_PARTS = new Intl.DateTimeFormat("en-US", {
  timeZone: "Australia/Sydney",
  hourCycle: "h23",
  year: "numeric",
  month: "numeric",
  day: "numeric",
  hour: "numeric",
  minute: "numeric",
  second: "numeric",
});

/** Wall-clock reading of an instant in Sydney, expressed as UTC milliseconds. */
function sydneyWall(t: number): number {
  const p = Object.fromEntries(SYDNEY_PARTS.formatToParts(new Date(t)).map((x) => [x.type, Number(x.value)]));
  return Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second);
}

/** Instant of local midnight in Sydney for a YYYY-MM-DD day (season passes start on a Sydney date). */
export function sydneyMidnight(day: string): number {
  const target = Date.parse(`${day}T00:00:00Z`);
  let t = target;
  for (let i = 0; i < 2; i++) t = target - (sydneyWall(t) - t);
  return t;
}

type SeasonRow = {
  id: number;
  name: string;
  start_date: string;
  tiers: number;
  logo_key: string | null;
  color_top: string | null;
  color_bottom: string | null;
  text_color: string | null;
};

/** Newest first. A pass has no end date in the source, so it runs until the next pass starts. */
export async function listSeasons(): Promise<Season[]> {
  return cached(
    "seasons:list",
    TTL,
    async () => {
      const rows = await query<SeasonRow>(
        `select id, coalesce(names->>'en', name) as name, to_char(start_date, 'YYYY-MM-DD') as start_date, tiers,
                logo_key, color_top, color_bottom, text_color
         from seasons order by start_date asc, id asc`,
      );
      const starts = rows.map((r) => sydneyMidnight(r.start_date));
      return rows
        .map((r, i) => ({
          id: r.id,
          name: r.name,
          startsAt: starts[i],
          endsAt: i + 1 < rows.length ? starts[i + 1] : null,
          tiers: r.tiers,
          logoUrl: logoUrl(r.logo_key),
          colorTop: r.color_top,
          colorBottom: r.color_bottom,
          textColor: r.text_color,
        }))
        .reverse();
    },
    "shared",
  );
}

/** One pass with every tier's rewards, or null for an unknown id. */
export async function getSeasonPass(id: number): Promise<SeasonPass | null> {
  const season = (await listSeasons()).find((s) => s.id === id);
  if (!season) return null;
  return cached(`seasons:pass:${id}`, TTL, async () => {
    const rows = await query<{ prizes: RawPrizes }>("select prizes from seasons where id = $1", [id]);
    const prizes = rows[0]?.prizes ?? null;
    const ladder = passTiers(prizes);
    const ids = ladder.flatMap((t) => [...t.standard, ...t.premium]).flatMap((r) => r.playerId ?? []);
    return { ...season, ladder, standard: passCurrency(prizes?.Standard), premium: passCurrency(prizes?.Premium), players: Object.fromEntries(await chipsById(ids)) };
  });
}

type RawPayout = {
  type: number | null;
  rewards: { Reward?: RawReward }[] | null;
  wins: Record<string, number> | null;
  points: Record<string, number> | null;
  streak: Record<string, number> | null;
  match_rewards: Record<string, number> | null;
};
const PAYOUT_COLUMNS = `(data->>'EventType')::int as type, data->'WinsNeeded' as wins, data->'PointsNeeded' as points,
                data->'WinStreakNeeded' as streak, data->'MatchRewards' as match_rewards`;
const payout = (r: RawPayout): Payout => ({ medals: medals(r), matchCoins: matchCoins(r.match_rewards) });

export async function listEvents(): Promise<SeasonEvent[]> {
  return cached(
    "events:rewards",
    TTL,
    async () => {
      const rows = await query<{
        id: number;
        name: string;
        type_name: string | null;
        starts_ms: number;
        ends_ms: number | null;
        logo_key: string | null;
        entry: RawEntry;
        lives: number | null;
      } & RawPayout>(
        `select id, coalesce(names->>'en', name) as name, type_names->>'en' as type_name,
                (extract(epoch from starts_at) * 1000)::float8 as starts_ms,
                (extract(epoch from ends_at) * 1000)::float8 as ends_ms,
                logo_key, data->'Entry' as entry, (data->>'Lives')::int as lives, data->'EventRewards' as rewards, ${PAYOUT_COLUMNS}
         from events order by starts_at desc, id desc`,
      );
      return rows.map((r) => ({
        id: r.id,
        name: r.name,
        typeName: r.type_name,
        startsAt: r.starts_ms,
        endsAt: r.ends_ms,
        logoUrl: logoUrl(r.logo_key),
        ...payout(r),
        format: r.type != null ? (FORMATS[r.type] ?? null) : null,
        rules: entryRules(r.entry),
        fee: entryFee(r.entry),
        attempts: r.entry?.MaxEntries || null,
        // Only challenges are played with lives; other formats store the number without using it.
        lives: r.type === CHALLENGE ? r.lives : null,
      }));
    },
    "shared",
  );
}

export async function listDrafts(): Promise<Draft[]> {
  return cached(
    "drafts:rewards",
    TTL,
    async () => {
      const rows = await query<{
        id: number;
        name: string;
        type_name: string | null;
        starts_ms: number;
        ends_ms: number | null;
        star_ids: number[];
        entry: string | null;
      } & RawPayout>(
        `select id, coalesce(names->>'en', name) as name, type_names->>'en' as type_name,
                (extract(epoch from starts_at) * 1000)::float8 as starts_ms,
                (extract(epoch from ends_at) * 1000)::float8 as ends_ms,
                star_ids, data->'sakib'->>'pay' as entry, data->'SPRewards' as rewards, ${PAYOUT_COLUMNS}
         from drafts order by starts_at desc, id desc`,
      );
      const players = await chipsById(rows.flatMap((r) => r.star_ids));
      return rows.map((r) => ({
        id: r.id,
        name: r.name,
        typeName: r.type_name,
        startsAt: r.starts_ms,
        endsAt: r.ends_ms,
        entry: r.entry,
        // Every draft, cups included, awards its medals by number of wins.
        ...payout({ ...r, type: CHALLENGE }),
        stars: r.star_ids.map((pid) => players.get(pid)).filter((p): p is PlayerChip => Boolean(p)),
      }));
    },
    "shared",
  );
}

export async function listClassicTours(): Promise<ClassicTour[]> {
  return cached(
    "classic-tours:rewards",
    TTL,
    async () => {
      const rows = await query<{
        id: string;
        name: string;
        starts_ms: number;
        ends_ms: number | null;
        player_ids: number[];
        tier_count: number;
        tiers: TourTier[] | null;
        match_points: TourPoints[] | null;
      }>(
        `select id, name, (extract(epoch from starts_at) * 1000)::float8 as starts_ms,
                (extract(epoch from ends_at) * 1000)::float8 as ends_ms,
                array(select (p->>'id')::int from jsonb_array_elements(players) p) as player_ids,
                jsonb_array_length(tiers)::int as tier_count, tiers, match_points
         from classic_tours order by starts_at desc, id desc`,
      );
      const players = await chipsById(rows.flatMap((r) => r.player_ids));
      return rows.map((r) => ({
        id: r.id,
        name: r.name,
        startsAt: r.starts_ms,
        endsAt: r.ends_ms,
        tierCount: r.tier_count,
        ladder: (r.tiers ?? []).map(({ tier, points, reward }) => ({ tier, points, reward })),
        matchPoints: r.match_points ?? [],
        players: r.player_ids.map((pid) => players.get(pid)).filter((p): p is PlayerChip => Boolean(p)),
      }));
    },
    "shared",
  );
}

async function chipsById(ids: number[]): Promise<Map<number, PlayerChip>> {
  const unique = [...new Set(ids)];
  const rows = await getPlayersByIds(unique);
  return new Map(rows.map((p) => [p.id, { id: p.id, display_name: p.display_name, pos: p.pos, final_ovr: p.final_ovr }]));
}

