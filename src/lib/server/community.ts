import "server-only";
import { query } from "./db";

export type CommunitySquad = {
  id: string;
  name: string;
  formation: string;
  avgOvr: number | null;
  likes: number;
  author: string | null;
  publishedAt: string | null;
  topPlayers: string[];
  liked?: boolean;
};

type Raw = {
  id: string; name: string; formation: string; avg_ovr: string | null; likes: number;
  author: string | null; published_at: string | null; top: string[] | null; is_public?: boolean;
};

const SELECT = `
  s.id, s.name, s.formation, s.avg_ovr, s.likes, u.username as author, s.published_at, s.is_public,
  (select coalesce(array_agg(t.n), '{}') from (
     select p.display_name as n from jsonb_array_elements_text(s.payload->'slots') e
     join players p on p.id = e::bigint where e <> 'null'
     order by p.final_ovr desc limit 3) t) as top`;

const map = (r: Raw): CommunitySquad => ({
  id: r.id,
  name: r.name,
  formation: r.formation,
  avgOvr: r.avg_ovr == null ? null : Number(r.avg_ovr),
  likes: r.likes,
  author: r.author,
  publishedAt: r.published_at ? new Date(r.published_at).toISOString() : null,
  topPlayers: r.top ?? [],
});

export const COMMUNITY_PAGE_SIZE = 24;

export async function listPublicSquads(o: { sort: "top" | "new"; formation?: string; page: number }) {
  const params: unknown[] = [];
  const where = ["s.is_public"];
  if (o.formation) where.push(`s.formation = $${params.push(o.formation)}`);
  const order = o.sort === "new" ? "s.published_at desc" : "s.likes desc, s.avg_ovr desc nulls last, s.published_at desc";
  const rows = await query<Raw & { total: number }>(
    `select ${SELECT}, count(*) over ()::int as total
     from squads s left join users u on u.id = s.user_id
     where ${where.join(" and ")} order by ${order}
     limit ${COMMUNITY_PAGE_SIZE} offset ${Math.max(0, o.page - 1) * COMMUNITY_PAGE_SIZE}`,
    params,
  );
  return { items: rows.map(map), total: rows[0]?.total ?? 0 };
}

export async function listUserSquads(userId: number) {
  const rows = await query<Raw>(
    `select ${SELECT} from squads s left join users u on u.id = s.user_id
     where s.user_id = $1 order by s.created_at desc limit 100`,
    [userId],
  );
  return rows.map((r) => ({ ...map(r), isPublic: !!r.is_public }));
}

/** Which of these squads this voter has liked. */
export async function likedSet(ids: string[], voter: string) {
  if (!ids.length) return new Set<string>();
  const rows = await query<{ squad_id: string }>(`select squad_id from squad_votes where voter = $1 and squad_id = any($2)`, [voter, ids]);
  return new Set(rows.map((r) => r.squad_id));
}
