import "server-only";
import { query } from "./db";
import { cached } from "./cache";

/** Version keys look like v052026: "v", two-digit month, four-digit year. */
const KEY_RE = /^v(\d{2})(\d{4})$/;

/** Chronological sort: year first, then month (keys are not lexically sortable). */
const CHRONO_ORDER = "substring(key from 4 for 4) desc, substring(key from 2 for 2) desc";

export type VersionMeta = {
  key: string;
  game: string;
  label: string;
  gameBuild: string | null;
  capturedAt: string | null;
  note: string | null;
};

export type VersionSummary = VersionMeta & {
  players: number;
  newCards: number;
  upgrades: number;
  downgrades: number;
};

export type ChangeRow = {
  id: number;
  name: string;
  pos: string;
  country: string | null;
  flagCode: string | null;
  teamName: string | null;
  hasPhoto: boolean;
  ovrDelta: number;
  statDelta: number | null;
};

export type NewCardRow = {
  id: number;
  name: string;
  pos: string;
  cardType: string;
  finalOvr: number;
  country: string | null;
  flagCode: string | null;
  teamName: string | null;
  hasPhoto: boolean;
};

export type VersionDetail = {
  version: VersionMeta;
  totals: { players: number; upgrades: number; downgrades: number; newCards: number };
  upgrades: ChangeRow[];
  downgrades: ChangeRow[];
  newCards: NewCardRow[];
};

/** Rows shown per table on the detail page. */
export const TOP_CHANGES = 25;
export const NEW_CARD_LIMIT = 100;

type RawMeta = {
  key: string;
  game: string;
  label: string;
  game_build: string | null;
  captured_at: string | Date | null;
  note: string | null;
};

const toIso = (v: string | Date | null) => (v ? new Date(v).toISOString() : null);

function mapMeta(r: RawMeta): VersionMeta {
  return {
    key: r.key,
    game: r.game,
    label: r.label,
    gameBuild: r.game_build,
    capturedAt: toIso(r.captured_at),
    note: r.note,
  };
}

/** Every recorded version, newest first, with per-version counts. Hidden cards are excluded from change counts. */
export async function listVersions(): Promise<VersionSummary[]> {
  return cached("game-versions:list", 3600, async () => {
    const rows = await query<
      RawMeta & { players: number; new_cards: number; upgrades: number; downgrades: number }
    >(
      `select g.key, g.game, g.label, g.game_build, g.captured_at, g.note,
         (select count(*)::int from player_versions v join players p on p.id = v.player_id where v.version_key = g.key and not p.hidden) as players,
         (select count(*)::int from player_version_new n join players p on p.id = n.player_id
           where n.version_key = g.key and not p.hidden) as new_cards,
         (select count(*)::int from player_version_changes c join players p on p.id = c.player_id
           where c.to_key = g.key and c.ovr_delta > 0 and not p.hidden) as upgrades,
         (select count(*)::int from player_version_changes c join players p on p.id = c.player_id
           where c.to_key = g.key and c.ovr_delta < 0 and not p.hidden) as downgrades
       from game_versions g
       order by ${CHRONO_ORDER}`,
    );
    return rows.map((r) => ({
      ...mapMeta(r),
      players: r.players,
      newCards: r.new_cards,
      upgrades: r.upgrades,
      downgrades: r.downgrades,
    }));
  }, "shared");
}

/** One version's metadata, or null for an unknown or malformed key. */
export async function getVersion(key: string): Promise<VersionMeta | null> {
  if (!KEY_RE.test(key)) return null;
  return cached(`game-versions:meta:${key}`, 3600, async () => {
    const rows = await query<RawMeta>(
      `select key, game, label, game_build, captured_at, note from game_versions where key = $1`,
      [key],
    );
    return rows[0] ? mapMeta(rows[0]) : null;
  });
}

type RawChange = {
  id: number | string;
  name: string;
  pos: string;
  country: string | null;
  flag_code: string | null;
  team_name: string | null;
  has_photo: boolean;
  ovr_delta: number;
  stat_delta: number | null;
};

type RawNew = {
  id: number | string;
  name: string;
  pos: string;
  card_type: string;
  final_ovr: number;
  country: string | null;
  flag_code: string | null;
  team_name: string | null;
  has_photo: boolean;
};

/** Full detail for one version: biggest risers and fallers, and new cards. Null if the version does not exist. */
export async function getVersionDetail(key: string): Promise<VersionDetail | null> {
  const version = await getVersion(key);
  if (!version) return null;
  return cached(`game-versions:detail:${key}`, 3600, async () => {
    const [counts, upgrades, downgrades, fresh] = await Promise.all([
      query<{ players: number; upgrades: number; downgrades: number; new_cards: number }>(
        `select
           (select count(*)::int from player_versions v join players p on p.id = v.player_id where v.version_key = $1 and not p.hidden) as players,
           (select count(*)::int from player_version_changes c join players p on p.id = c.player_id
             where c.to_key = $1 and c.ovr_delta > 0 and not p.hidden) as upgrades,
           (select count(*)::int from player_version_changes c join players p on p.id = c.player_id
             where c.to_key = $1 and c.ovr_delta < 0 and not p.hidden) as downgrades,
           (select count(*)::int from player_version_new n join players p on p.id = n.player_id
             where n.version_key = $1 and not p.hidden) as new_cards`,
        [key],
      ),
      query<RawChange>(
        `select p.id::int as id, p.display_name as name, p.pos, p.country, p.flag_code, p.team_name, p.has_photo,
                c.ovr_delta, c.stat_delta
         from player_version_changes c join players p on p.id = c.player_id
         where c.to_key = $1 and c.ovr_delta > 0 and not p.hidden
         order by c.ovr_delta desc, c.stat_delta desc nulls last, p.final_ovr desc, p.id
         limit ${TOP_CHANGES}`,
        [key],
      ),
      query<RawChange>(
        `select p.id::int as id, p.display_name as name, p.pos, p.country, p.flag_code, p.team_name, p.has_photo,
                c.ovr_delta, c.stat_delta
         from player_version_changes c join players p on p.id = c.player_id
         where c.to_key = $1 and c.ovr_delta < 0 and not p.hidden
         order by c.ovr_delta asc, c.stat_delta asc nulls last, p.final_ovr desc, p.id
         limit ${TOP_CHANGES}`,
        [key],
      ),
      query<RawNew>(
        `select p.id::int as id, p.display_name as name, p.pos, p.card_type, p.final_ovr, p.country, p.flag_code,
                p.team_name, p.has_photo
         from player_version_new n join players p on p.id = n.player_id
         where n.version_key = $1 and not p.hidden
         order by p.final_ovr desc, p.display_name, p.id
         limit ${NEW_CARD_LIMIT}`,
        [key],
      ),
    ]);

    const toChange = (r: RawChange): ChangeRow => ({
      id: Number(r.id),
      name: r.name,
      pos: r.pos,
      country: r.country,
      flagCode: r.flag_code,
      teamName: r.team_name,
      hasPhoto: r.has_photo,
      ovrDelta: r.ovr_delta,
      statDelta: r.stat_delta,
    });

    const c = counts[0];
    return {
      version,
      totals: {
        players: c?.players ?? 0,
        upgrades: c?.upgrades ?? 0,
        downgrades: c?.downgrades ?? 0,
        newCards: c?.new_cards ?? 0,
      },
      upgrades: upgrades.map(toChange),
      downgrades: downgrades.map(toChange),
      newCards: fresh.map((r) => ({
        id: Number(r.id),
        name: r.name,
        pos: r.pos,
        cardType: r.card_type,
        finalOvr: r.final_ovr,
        country: r.country,
        flagCode: r.flag_code,
        teamName: r.team_name,
        hasPhoto: r.has_photo,
      })),
    };
  }, "shared");
}

export type PlayerChange = { id: number; versionKey: string; label: string; ovrDelta: number; statDelta: number | null; ovrNow: number | null };

/** Most recent OVR movements for a set of players (e.g. a favourites list), newest version first. */
export async function getChangesForPlayers(ids: number[]): Promise<PlayerChange[]> {
  if (!ids.length) return [];
  const rows = await query<{ id: number | string; to_key: string; label: string; ovr_delta: number; stat_delta: number | null; ovr_now: number | null }>(
    `select c.player_id::int as id, c.to_key, g.label, c.ovr_delta, c.stat_delta,
            (select v.final_ovr from player_versions v where v.player_id = c.player_id and v.version_key = c.to_key) as ovr_now
     from player_version_changes c join game_versions g on g.key = c.to_key
     where c.player_id = any($1::bigint[]) and c.ovr_delta <> 0
     order by substring(c.to_key from 4 for 4) desc, substring(c.to_key from 2 for 2) desc, abs(c.ovr_delta) desc
     limit 40`,
    [ids],
  );
  return rows.map((r) => ({ id: Number(r.id), versionKey: r.to_key, label: r.label, ovrDelta: r.ovr_delta, statDelta: r.stat_delta, ovrNow: r.ovr_now }));
}
