import "server-only";
import { tool } from "ai";
import { z } from "zod";
import { query } from "@/lib/server/db";
import { clubName, likeEscape, quickSearch } from "@/lib/server/players";
import { listVersions, versionKeys, type VersionSummary } from "@/lib/server/versions";
import { baselineOf, diffStats, noBaselineReason, signedShift, versionOrder, type StatShift } from "@/lib/dls/version-diff";
import { POSITIONS, STAT_LABELS, cardTypeLabel, type Stats } from "@/lib/dls/stats";
import { nf } from "@/lib/utils";
import type { AgentContext, AgentDef, AgentView } from "./types";

/** Candidates fetched per direction before ranking. Ranking only ever shows six. */
const POOL = 50;
const NEW_LIMIT = 8;
const KEY = /^v\d{6}$/;

export type Move = { id: number; name: string; pos: string; oldPos: string | null; from: number; to: number; shifts: StatShift[] };
export type Scope = { pos?: string; club?: string };

/** "+3", "−3" or "0", with a true minus sign. Overalls are whole numbers. */
export const signedInt = (n: number) => (n > 0 ? `+${n}` : n < 0 ? `−${Math.abs(n)}` : "0");

/** Total of the card stats that moved, on the stored scale. Breaks ties between equal overall changes. */
const spread = (m: Move) => m.shifts.reduce((n, s) => n + Math.abs(s.to - s.from), 0);

/** Biggest risers (dir "up") or fallers (dir "down"): the size of the overall change, then the stats that moved most, then id. */
export function rankMoves(moves: Move[], dir: "up" | "down", limit: number): Move[] {
  const sign = dir === "up" ? 1 : -1;
  return moves
    .filter((m) => Math.sign(m.to - m.from) === sign)
    .sort((a, b) => Math.abs(b.to - b.from) - Math.abs(a.to - a.from) || spread(b) - spread(a) || a.id - b.id)
    .slice(0, Math.max(0, limit));
}

/** Stats named in a note. A card can move on all eight, which is too long for a dock card. */
const NOTE_STATS = 3;

/** "82 → 85 (+3), now CAM, was CM, Speed +2.6". The position change is only named when it happened; the biggest stat moves follow. */
export function formatNote(m: Move): string {
  const parts = [`${m.from} → ${m.to} (${signedInt(m.to - m.from)})`];
  if (m.oldPos && m.oldPos !== m.pos) parts.push(`now ${m.pos}, was ${m.oldPos}`);
  const biggest = [...m.shifts].sort((a, b) => Math.abs(b.to - b.from) - Math.abs(a.to - a.from)).slice(0, NOTE_STATS);
  if (biggest.length) parts.push(biggest.map((s) => `${STAT_LABELS[s.key].long} ${signedShift(s.to - s.from)}`).join(", "));
  return parts.join(", ");
}

export const newCardNote = (c: { cardType: string; ovr: number }) => `New card, ${c.ovr} OVR${c.cardType === "normal" ? "" : `, ${cardTypeLabel(c.cardType)}`}`;

/** The version key in a /versions/<key> path, or null on the list page or any other page. */
export const versionOnPage = (path: string): string | null => /^\/versions\/(v\d{6})(?:\/|$)/.exec(path)?.[1] ?? null;

/** Newest version key first, by year then month. */
export const latestKey = (keys: string[]): string | null => [...keys].sort((a, b) => versionOrder(b).localeCompare(versionOrder(a)))[0] ?? null;

/** SQL for the optional position and club filters. Appends placeholders to `params`, so numbering always matches. */
export function scopeSql(f: Scope, posCol: string, clubCol: string, params: unknown[]): string {
  let sql = "";
  if (f.pos) sql += ` and ${posCol} = $${params.push(f.pos)}`;
  if (f.club) sql += ` and ${clubCol} ilike $${params.push(`%${likeEscape(f.club)}%`)}`;
  return sql;
}

type MoveRow = {
  id: number | string;
  name: string;
  pos: string;
  old_pos: string | null;
  ovr_from: number;
  ovr_to: number;
  old_stats: Stats | null;
  new_stats: Stats | null;
  total: number;
};

/** Up to POOL cards that moved overall in one direction between two snapshots, with the count of all such cards. */
async function movers(key: string, from: string, dir: "up" | "down", f: Scope): Promise<{ moves: Move[]; total: number }> {
  const params: unknown[] = [key, from];
  const where = scopeSql(f, "b.pos", "p.team_name", params);
  const rows = await query<MoveRow>(
    `select p.id::int as id, p.display_name as name, b.pos, a.pos as old_pos, a.final_ovr as ovr_from, b.final_ovr as ovr_to,
            a.stats as old_stats, b.stats as new_stats, (count(*) over ())::int as total
     from player_versions b
     join player_versions a on a.player_id = b.player_id and a.version_key = $2
     join players p on p.id = b.player_id and not p.hidden
     where b.version_key = $1 and a.final_ovr is not null and b.final_ovr is not null
       and sign(b.final_ovr - a.final_ovr) = ${dir === "up" ? 1 : -1}${where}
     order by abs(b.final_ovr - a.final_ovr) desc, b.final_ovr desc, p.id
     limit ${POOL}`,
    params,
  );
  return {
    total: rows[0]?.total ?? 0,
    moves: rows.map((r) => ({
      id: Number(r.id),
      name: r.name,
      pos: r.pos,
      oldPos: r.old_pos,
      from: Number(r.ovr_from),
      to: Number(r.ovr_to),
      shifts: diffStats(r.pos, r.old_stats, r.new_stats),
    })),
  };
}

type NewRow = { id: number | string; name: string; pos: string; card_type: string; ovr: number; total: number };

/** The highest-rated new cards in a version, with the count of all new cards that match the filter. */
async function newCards(key: string, f: Scope) {
  const params: unknown[] = [key];
  const where = scopeSql(f, "p.pos", "p.team_name", params);
  const rows = await query<NewRow>(
    `select p.id::int as id, p.display_name as name, p.pos, p.card_type, p.final_ovr as ovr, (count(*) over ())::int as total
     from player_version_new n join players p on p.id = n.player_id and not p.hidden
     where n.version_key = $1${where}
     order by p.final_ovr desc, p.id
     limit ${NEW_LIMIT}`,
    params,
  );
  return { total: rows[0]?.total ?? 0, cards: rows.map((r) => ({ id: Number(r.id), name: r.name, pos: r.pos, cardType: r.card_type, ovr: Number(r.ovr) })) };
}

const fail = (e: unknown): AgentView => {
  console.error("versions agent", { message: e instanceof Error ? e.message : String(e) });
  return { error: "The version data couldn't be read just then. Try again." };
};

async function run(work: () => Promise<AgentView>): Promise<AgentView> {
  try {
    return await work();
  } catch (e) {
    return fail(e);
  }
}

const scopeText = (f: Scope) => [f.pos, f.club].filter(Boolean).join(", ");

async function summarise(input: { version?: string; focus?: "all" | "risers" | "fallers" | "new"; pos?: (typeof POSITIONS)[number]; club?: string }, page: AgentContext): Promise<AgentView> {
  const [keys, summaries] = await Promise.all([versionKeys(), listVersions()]);
  const current = versionOnPage(page.path);
  const key = input.version ?? (current && keys.includes(current) ? current : latestKey(keys));
  const meta: VersionSummary | undefined = key ? summaries.find((v) => v.key === key) : undefined;
  if (!key || !meta) {
    const recent = summaries.slice(0, 6).map((v) => `${v.label} (${v.key})`).join("; ");
    return { error: `There is no version ${input.version ?? ""}`.trim() + `. Recent versions: ${recent || "none recorded"}. Records go back to ${summaries.at(-1)?.label ?? "no version"}, ${summaries.length} in all.` };
  }

  const f: Scope = { pos: input.pos, club: input.club?.trim() ? await clubName(input.club.trim()) : undefined };
  const from = baselineOf(key, keys);
  const base = from ? summaries.find((v) => v.key === from) : undefined;
  const [up, down, fresh] = await Promise.all([
    from ? movers(key, from, "up", f) : { moves: [], total: 0 },
    from ? movers(key, from, "down", f) : { moves: [], total: 0 },
    newCards(key, f),
  ]);

  const focus = input.focus ?? "all";
  // "all" splits six places across the three kinds; a single focus fills all six.
  const share = focus === "all" ? { up: 2, down: 2, new: 2 } : { up: focus === "risers" ? 6 : 0, down: focus === "fallers" ? 6 : 0, new: focus === "new" ? 6 : 0 };
  const risers = rankMoves(up.moves, "up", share.up);
  const fallers = rankMoves(down.moves, "down", share.down);
  const newest = fresh.cards.slice(0, share.new);

  const players = [
    ...risers.map((m) => ({ id: m.id, name: m.name, pos: m.pos, ovr: m.to, note: formatNote(m) })),
    ...fallers.map((m) => ({ id: m.id, name: m.name, pos: m.pos, ovr: m.to, note: formatNote(m) })),
    ...newest.map((c) => ({ id: c.id, name: c.name, pos: c.pos, ovr: c.ovr, note: newCardNote(c) })),
  ].slice(0, 6);

  const facts: [string, string][] = [["Version", meta.label]];
  facts.push(base ? ["Compared with", base.label] : ["Comparison", noBaselineReason(key)]);
  const scope = scopeText(f);
  if (scope) facts.push(["Filter", scope]);
  if (from) facts.push(["Upgrades", nf.format(up.total)], ["Downgrades", nf.format(down.total)]);
  facts.push(["New cards", nf.format(fresh.total)]);

  return {
    facts,
    players,
    href: `/versions/${key}`,
    hrefLabel: `Open ${meta.label} changes`,
    navigate: current !== null && current !== key,
    replies: from ? ["Who rose the most?", "Who got worse?", "What new cards came in?"] : ["What is the latest update?", "Which versions can be compared?"],
  };
}

async function history(input: { name: string }): Promise<AgentView> {
  const hits = await quickSearch(input.name.trim(), { limit: 5 });
  const p = hits[0];
  if (!p) return { error: `No player called "${input.name}" was found.` };

  const [rows, keys, summaries] = await Promise.all([
    query<{ key: string; ovr: number; pos: string; stats: Stats | null }>(
      `select version_key as key, final_ovr as ovr, pos, stats from player_versions where player_id = $1 and final_ovr is not null`,
      [p.id],
    ),
    versionKeys(),
    listVersions(),
  ]);
  const labels = new Map(summaries.map((v) => [v.key, v.label]));
  const byKey = new Map(rows.map((r) => [r.key, r]));
  // Newest first, with each version compared against its own baseline.
  const newest = [...rows].sort((a, b) => versionOrder(b.key).localeCompare(versionOrder(a.key)));
  const lines = newest.slice(0, 8).map((r): [string, string] => {
    const from = baselineOf(r.key, keys);
    const before = from ? byKey.get(from) : undefined;
    const note = !from
      ? `${r.ovr}, no comparison for this version`
      : !before
        ? `${r.ovr}, not in the previous snapshot`
        : formatNote({ id: Number(p.id), name: p.display_name, pos: r.pos, oldPos: before.pos, from: Number(before.ovr), to: Number(r.ovr), shifts: diffStats(r.pos, before.stats, r.stats) });
    return [labels.get(r.key) ?? r.key, note];
  });
  const latest = lines[0]?.[1] ?? "";
  const others = hits.filter((h) => h.display_name !== p.display_name).slice(0, 3).map((h) => h.display_name);

  return {
    players: newest[0] ? [{ id: Number(p.id), name: p.display_name, pos: newest[0].pos, ovr: Number(newest[0].ovr), note: latest }] : [],
    facts: [
      ["Card", `${cardTypeLabel(p.card_type)} · ${p.team_name ?? "Free agent"}`],
      ...lines,
      ...(others.length ? [["Other matches", others.join(", ")] as [string, string]] : []),
    ],
    href: `/players/${p.id}`,
    hrefLabel: `Open ${p.display_name}`,
    replies: ["What changed in the latest update?", "Who rose the most?", "Who got worse?"],
  };
}

export const agent: AgentDef = {
  instructions: `You explain what a Dream League Soccer game data update changed, for someone building a squad.
Use update_summary for a version's biggest risers and fallers and its new cards, optionally for one position or club. Use player_history for one named player across the updates.
Say what matters for a squad builder: a rise that makes a card worth using or buying, a fall that makes it worth avoiding or selling. Say what changed, never why the developer changed it.
If a version has no comparison, say so and why, and only talk about its new cards. A filter shows only the biggest matching moves, so say so if a position or club shows few.`,
  tools: (ctx) => ({
    update_summary: tool({
      description:
        "Summarise what a game update changed: the biggest risers and fallers, and notable new cards. Omit version to use the page's version, else the latest. Optionally filter by position or club. Use only the numbers it returns.",
      inputSchema: z.object({
        version: z.string().regex(KEY).optional().describe("A version key such as v052026. Omit it for the page's version."),
        focus: z.enum(["all", "risers", "fallers", "new"]).optional().describe("Show all kinds, or only risers, only fallers, or only new cards."),
        pos: z.enum(POSITIONS).optional().describe("Only cards whose main position is this."),
        club: z.string().min(2).max(40).optional().describe("Only cards whose club name contains this."),
      }),
      execute: (input) => run(() => summarise(input, ctx)),
    }),
    player_history: tool({
      description: "How one named player's overall and stats changed across each game update. Give the name as the user says it.",
      inputSchema: z.object({ name: z.string().min(2).max(60) }),
      execute: (input) => run(() => history(input)),
    }),
  }),
  context: async (ctx) => {
    try {
      const versions = await listVersions();
      if (!versions.length) return "No game versions are recorded yet.";
      const describe = (v: VersionSummary) =>
        `${v.label} (${v.key}): ${nf.format(v.players)} players, ${v.newCards} new cards, ${v.comparedWith ? `${v.upgrades} upgrades and ${v.downgrades} downgrades against ${v.comparedWith}` : "no comparison"}`;
      const current = versionOnPage(ctx.path);
      const shown = versions.find((v) => v.key === current);
      const lead = shown ? `The page shows ${describe(shown)}.` : `The page is not one version. The latest is ${describe(versions[0])}.`;
      return `${lead}\nRecent versions, newest first: ${versions.slice(0, 6).map((v) => `${v.label} (${v.key})`).join("; ")}.`;
    } catch {
      return "Version data is unavailable right now.";
    }
  },
};
