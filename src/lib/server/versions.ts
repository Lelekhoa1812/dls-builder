import "server-only";
import { query } from "./db";
import { cached } from "./cache";
import { GK_CARD_STATS, OUTFIELD_STATS, type Stats } from "@/lib/dls/stats";
import { MIN_SHIFT, baselineOf, diffStats, type StatShift } from "@/lib/dls/version-diff";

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
  /** The snapshot changes are measured against. Null when no fair comparison exists. */
  comparedWith: string | null;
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
  /** Set when the card's main position changed too, which moves the overall by itself. */
  oldPos: string | null;
  ovrFrom: number;
  ovrTo: number;
  ovrDelta: number;
  shifts: StatShift[];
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
  comparedWith: { key: string; label: string } | null;
  totals: { players: number; upgrades: number; downgrades: number; reshaped: number; newCards: number };
  upgrades: ChangeRow[];
  downgrades: ChangeRow[];
  /** Same overall, different stats. */
  reshaped: ChangeRow[];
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

/** Notes the source wrote in another language. */
const NOTES: Record<string, string> = { v052026: "The baseline snapshot, taken from the full player table with corrections applied." };

const toIso = (v: string | Date | null) => (v ? new Date(v).toISOString() : null);

function mapMeta(r: RawMeta): VersionMeta {
  return {
    key: r.key,
    game: r.game,
    label: r.label,
    gameBuild: r.game_build,
    capturedAt: toIso(r.captured_at),
    note: NOTES[r.key] ?? r.note,
  };
}

/** Every version key, unsorted. */
export async function versionKeys(): Promise<string[]> {
  return cached("game-versions:keys", 3600, async () => (await query<{ key: string }>("select key from game_versions")).map((r) => r.key));
}

/** Every recorded version, newest first, with per-version counts. Hidden cards are excluded from the counts. */
export async function listVersions(): Promise<VersionSummary[]> {
  return cached("game-versions:summary", 3600, async () => {
    const keys = await versionKeys();
    const pairs = keys.flatMap((k) => {
      const from = baselineOf(k, keys);
      return from ? [[k, from] as const] : [];
    });
    const rows = await query<
      RawMeta & { players: number; new_cards: number; upgrades: number; downgrades: number }
    >(
      `select g.key, g.game, g.label, g.game_build, g.captured_at, g.note,
         (select count(*)::int from player_versions v join players p on p.id = v.player_id where v.version_key = g.key and not p.hidden) as players,
         (select count(*)::int from player_version_new n join players p on p.id = n.player_id
           where n.version_key = g.key and not p.hidden) as new_cards,
         coalesce(m.upgrades, 0) as upgrades, coalesce(m.downgrades, 0) as downgrades
       from game_versions g
       left join (
         select b.version_key,
                count(*) filter (where b.final_ovr > a.final_ovr)::int as upgrades,
                count(*) filter (where b.final_ovr < a.final_ovr)::int as downgrades
         from unnest($1::text[], $2::text[]) as pair(cur, prev)
         join player_versions b on b.version_key = pair.cur
         join player_versions a on a.version_key = pair.prev and a.player_id = b.player_id
         join players p on p.id = b.player_id and not p.hidden
         group by b.version_key
       ) m on m.version_key = g.key
       order by ${CHRONO_ORDER}`,
      [pairs.map((x) => x[0]), pairs.map((x) => x[1])],
    );
    return rows.map((r) => ({
      ...mapMeta(r),
      comparedWith: baselineOf(r.key, keys),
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
  old_pos: string | null;
  ovr_from: number;
  ovr_to: number;
  old_stats: Stats | null;
  new_stats: Stats | null;
  kind: "up" | "down" | "same";
  total: number;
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

const sqlKeys = (keys: readonly string[]) => `array[${keys.map((k) => `'${k}'`).join(",")}]`;
const sqlStat = (t: string) => `(case when k = 'gkh' then coalesce(${t}.stats->>'gkh', ${t}.stats->>'gkp') else ${t}.stats->>k end)::numeric`;

/** The biggest moves between two snapshots, in one pass: up, down, and same overall with different stats. */
const MOVES_SQL = `
  with moved as (
    select b.player_id, a.pos as old_pos, b.pos, a.final_ovr as ovr_from, b.final_ovr as ovr_to, a.stats as old_stats, b.stats as new_stats, s.spread,
           case when b.final_ovr > a.final_ovr then 'up' when b.final_ovr < a.final_ovr then 'down' else 'same' end as kind
    from player_versions b
    join player_versions a on a.player_id = b.player_id and a.version_key = $2
    cross join lateral (
      select coalesce(sum(d), 0) as spread, coalesce(max(d), 0) as top
      from (select abs(${sqlStat("b")} - ${sqlStat("a")}) as d
            from unnest(case when b.pos = 'GK' then ${sqlKeys(GK_CARD_STATS)} else ${sqlKeys(OUTFIELD_STATS)} end) as k) x
    ) s
    where b.version_key = $1 and a.final_ovr is not null and b.final_ovr is not null and (a.final_ovr <> b.final_ovr or s.top >= ${MIN_SHIFT})
  ), ranked as (
    select m.*, p.id, p.display_name as name, p.country, p.flag_code, p.team_name, p.has_photo,
           count(*) over (partition by m.kind)::int as total,
           row_number() over (partition by m.kind order by abs(m.ovr_to - m.ovr_from) desc, m.spread desc, m.ovr_to desc, p.id) as rn
    from moved m join players p on p.id = m.player_id
    where not p.hidden
  )
  select id::int as id, name, coalesce(pos, old_pos) as pos, old_pos, country, flag_code, team_name, has_photo, ovr_from, ovr_to, old_stats, new_stats, kind, total
  from ranked where rn <= ${TOP_CHANGES} order by kind, rn`;

/** Full detail for one version: biggest risers and fallers, reshaped cards, and new cards. Null if the version does not exist. */
export async function getVersionDetail(key: string): Promise<VersionDetail | null> {
  const version = await getVersion(key);
  if (!version) return null;
  return cached(`game-versions:moves:${key}`, 3600, async () => {
    const from = baselineOf(key, await versionKeys());
    const [counts, moves, base, fresh] = await Promise.all([
      query<{ players: number; new_cards: number }>(
        `select
           (select count(*)::int from player_versions v join players p on p.id = v.player_id where v.version_key = $1 and not p.hidden) as players,
           (select count(*)::int from player_version_new n join players p on p.id = n.player_id
             where n.version_key = $1 and not p.hidden) as new_cards`,
        [key],
      ),
      from ? query<RawChange>(MOVES_SQL, [key, from]) : Promise.resolve([]),
      from ? getVersion(from) : Promise.resolve(null),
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
      oldPos: r.old_pos && r.old_pos !== r.pos ? r.old_pos : null,
      ovrFrom: r.ovr_from,
      ovrTo: r.ovr_to,
      ovrDelta: r.ovr_to - r.ovr_from,
      shifts: diffStats(r.pos, r.old_stats, r.new_stats),
    });

    const c = counts[0];
    const of = (kind: RawChange["kind"]) => moves.filter((m) => m.kind === kind);
    const total = (kind: RawChange["kind"]) => of(kind)[0]?.total ?? 0;
    return {
      version,
      comparedWith: base ? { key: base.key, label: base.label } : null,
      totals: {
        players: c?.players ?? 0,
        upgrades: total("up"),
        downgrades: total("down"),
        reshaped: total("same"),
        newCards: c?.new_cards ?? 0,
      },
      upgrades: of("up").map(toChange),
      downgrades: of("down").map(toChange),
      reshaped: of("same").map(toChange),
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
