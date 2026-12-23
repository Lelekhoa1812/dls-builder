import "server-only";
import { tool, type ToolSet } from "ai";
import { z } from "zod";
import { parseFilters } from "@/lib/dls/filters";
import type { AgentContext, AgentDef, AgentView } from "./types";
import { GK_CARD_STATS, OUTFIELD_STATS, STAT_LABELS, type StatKey } from "@/lib/dls/stats";
import type { PlayerRow } from "@/lib/dls/types";
import { toIds } from "@/lib/ids";
import { asciiFold, getPlayersByIds, getSimilar, quickSearch, searchPlayers } from "@/lib/server/players";
import { age as ageOf } from "@/lib/utils";

/* ---------- Pure comparison (no database): tested in tests/agent-compare.test.ts ---------- */

/** The part of a card the comparison uses. Stats are stored x10 (800 = 80.0); a null stat is unknown. */
export type CompareCard = {
  id: number;
  name: string;
  pos: string;
  /** Exact overall, e.g. 84.6. */
  ovr: number | null;
  age: number | null;
  height: number | null;
  stats: Partial<Record<StatKey, number | null>>;
};

export type AreaId = "attack" | "passing" | "defence" | "pace" | "shot-stopping";
export type AreaVerdict = { id: AreaId; label: string; leaderId: number | null };
export type Comparison = {
  /** Rows for the dock: [label, text]. */
  facts: [string, string][];
  areas: AreaVerdict[];
  overallLeaderId: number | null;
  /** A keeper and an outfielder together: only age and height are compared. */
  mixed: boolean;
  note: string | null;
};

const OUTFIELD_AREAS: { id: AreaId; label: string; keys: StatKey[] }[] = [
  { id: "attack", label: "Attack", keys: ["sho", "con"] },
  { id: "passing", label: "Passing", keys: ["pas"] },
  { id: "defence", label: "Defence", keys: ["tac", "str"] },
  { id: "pace", label: "Pace", keys: ["spe", "acc", "sta"] },
];
const KEEPER_AREAS: { id: AreaId; label: string; keys: StatKey[] }[] = [
  { id: "shot-stopping", label: "Shot-stopping", keys: ["gkr", "gkh"] },
  { id: "passing", label: "Distribution", keys: ["pas"] },
  { id: "pace", label: "Pace", keys: ["spe", "acc"] },
];

/** Shown as tenths of a point for 0–100 figures; a whole number for age and height. */
const fmt = (v: number) => (Number.isInteger(v) ? String(v) : v.toFixed(1));

const rawOf = (c: CompareCard, k: StatKey): number | null => {
  const v = c.stats[k];
  return typeof v === "number" && Number.isFinite(v) ? Math.round(v) : null;
};

type Entry = { card: CompareCard; value: number | null };
type Opts = { higherWins: boolean; show: (v: number) => string };
type Lead = { row: [string, string]; leaderId: number | null };

/** Who leads on one measure. Values are integers in the unit the row shows (tenths for 0–100 figures). */
function lead(label: string, entries: Entry[], o: Opts): Lead {
  const missing = entries.filter((e) => e.value === null);
  if (missing.length) return { row: [label, `Not known for ${missing.map((e) => e.card.name).join(" and ")}`], leaderId: null };
  const ranked = entries
    .map((e) => ({ card: e.card, value: e.value ?? 0 }))
    .sort((a, b) => (o.higherWins ? b.value - a.value : a.value - b.value));
  const [top, second] = ranked;
  if (!top || !second) return { row: [label, "Not enough cards to compare"], leaderId: null };
  const winners = ranked.filter((r) => r.value === top.value);
  if (winners.length > 1) return { row: [label, `${winners.map((r) => r.card.name).join(" and ")} level at ${o.show(top.value)}`], leaderId: null };
  // Every figure, leader first: a small model cannot be trusted to work one out from a difference.
  return { row: [label, ranked.map((r) => `${r.card.name} ${o.show(r.value)}`).join(", ")], leaderId: top.card.id };
}

const tenths = (ovr: number | null) => (ovr === null || !Number.isFinite(ovr) ? null : Math.round(ovr * 10));
const tenthsOpts: Opts = { higherWins: true, show: (v) => fmt(v / 10) };

/**
 * Who leads each stat, the overall, age and height, and each area. Keepers are compared on keeper stats with each other;
 * a keeper and an outfielder are never compared on stats or overall, because the two use different formulas.
 */
export function compareCards(cards: CompareCard[]): Comparison {
  if (cards.length < 2) return { facts: [], areas: [], overallLeaderId: null, mixed: false, note: "Pick two or more cards to compare." };

  const neutral: [string, string][] = [
    lead("Age", cards.map((c) => ({ card: c, value: c.age })), { higherWins: false, show: (v) => String(v) }).row,
    lead("Height", cards.map((c) => ({ card: c, value: c.height })), { higherWins: true, show: (v) => `${v} cm` }).row,
  ];

  const keepers = cards.filter((c) => c.pos === "GK").length;
  if (keepers > 0 && keepers < cards.length) {
    return {
      facts: [["Positions", cards.map((c) => `${c.name} ${c.pos}`).join(", ")], ...neutral],
      areas: [],
      overallLeaderId: null,
      mixed: true,
      note: "A goalkeeper and an outfielder use different stats and overall formulas, so only age and height are compared. Compare two keepers, or two outfield players, for a verdict.",
    };
  }

  const allGk = keepers === cards.length;
  const keys = allGk ? GK_CARD_STATS : OUTFIELD_STATS;
  const areaDefs = allGk ? KEEPER_AREAS : OUTFIELD_AREAS;

  const overall = lead("Overall", cards.map((c) => ({ card: c, value: tenths(c.ovr) })), tenthsOpts);
  const areas: AreaVerdict[] = [];
  const areaRows: [string, string][] = areaDefs.map((a) => {
    const entries: Entry[] = cards.map((c) => {
      const vals = a.keys.map((k) => rawOf(c, k));
      const known = vals.filter((v): v is number => v !== null);
      return { card: c, value: known.length === vals.length ? Math.round(known.reduce((s, v) => s + v, 0) / vals.length) : null };
    });
    // "(average)" keeps an area row apart from the stat of the same name, such as Passing.
    const r = lead(`${a.label} (average)`, entries, tenthsOpts);
    areas.push({ id: a.id, label: a.label, leaderId: r.leaderId });
    return r.row;
  });
  const stats = keys.map((k) => ({ k, ...lead(STAT_LABELS[k].long, cards.map((c) => ({ card: c, value: rawOf(c, k) })), tenthsOpts) }));
  const statRows = stats.map((s) => s.row);
  // Said outright: a small model will otherwise claim a lead a card does not have.
  const leads: [string, string][] = cards.map((c) => [`${c.name} leads`, stats.filter((s) => s.leaderId === c.id).map((s) => STAT_LABELS[s.k].long.toLowerCase()).join(", ") || "no stat"]);

  return {
    facts: [overall.row, ...leads, ...areaRows, ...statRows, ...neutral],
    areas,
    overallLeaderId: overall.leaderId,
    mixed: false,
    note: null,
  };
}

/** Maps a database row to the comparison's input. */
export function toCard(p: PlayerRow): CompareCard {
  const ovr = Number(p.ovr_exact ?? p.final_ovr);
  return {
    id: p.id,
    name: p.display_name,
    pos: p.pos,
    ovr: Number.isFinite(ovr) ? ovr : null,
    age: ageOf(p) ?? null,
    height: p.height ?? null,
    stats: p.stats ?? {},
  };
}

/** "Messi 83" → name "Messi" and overall 83. A trailing two- or three-digit number narrows by overall. */
export function parseNameQuery(text: string): { name: string; ovr: number | null } {
  const t = text.replace(/\s+/g, " ").trim();
  const m = /^(.*\S)\s+(\d{2,3})$/.exec(t);
  const n = m ? Number(m[2]) : NaN;
  const name = m?.[1];
  return name !== undefined && n >= 40 && n <= 100 ? { name, ovr: n } : { name: t, ovr: null };
}

type Pick = { card: PlayerRow } | { candidates: PlayerRow[] } | null;

/**
 * The card a name means. Rows come from quickSearch (best first). A rating narrows them. Several cards of one person
 * give the highest-rated one; several different people give the candidates to choose from. Null when nothing matches.
 */
export function pickCard(rows: PlayerRow[], name: string, ovr: number | null): Pick {
  const pool = ovr === null ? rows : rows.filter((r) => r.final_ovr === ovr);
  if (!pool.length) return null;
  const want = asciiFold(name);
  const exact = pool.filter((r) => asciiFold(r.display_name) === want);
  const person = (r: PlayerRow) => `${asciiFold(r.display_name)}|${r.country ?? ""}|${r.birth_year ?? ""}`;
  if (exact.length && new Set(exact.map(person)).size === 1) {
    const top = exact.reduce((a, b) => (b.final_ovr > a.final_ovr ? b : a));
    return { card: top };
  }
  const first = pool[0];
  if (pool.length === 1 && first) return { card: first };
  if (exact.length === 1 && exact[0]) return { card: exact[0] };
  return { candidates: (exact.length ? exact : pool).slice(0, 8) };
}

/* ---------- The agent ---------- */

const instructions = `You are the Compare analyst for the Dream League Soccer cards on this page (two to four).
- Call compare first. It works out who leads the overall, each area (attack, passing, defence, pace), each stat, age and height.
- Answer who is better overall, at what, and why, using only those results.
- Never compare a goalkeeper with an outfield player on stats. Say so and offer two of the same kind.
- For a cheaper or similar card, call find_alternatives.
- The "leads" rows say which stats each card wins: claim no other lead. Each row lists the leader first with both figures. Quote figures only as written there.
- There are no prices: a cheaper card means a lower overall.
- Give a clear pick and the reason in a few words. Then say what it depends on: the role the user plays (striker, winger, centre back, keeper). If they have not said the role, give the pick for a general case, say the answer depends on the role, and ask which one they play.
- If a name matched several cards, the dock lists them. Ask which one they mean.`;

const view = (p: PlayerRow): NonNullable<AgentView["players"]>[number] => ({
  id: p.id,
  name: p.display_name,
  pos: p.pos,
  ovr: p.final_ovr,
  note: p.team_name ?? p.country ?? undefined,
});

const pageIds = (ctx: AgentContext) => toIds(new URLSearchParams(ctx.search).get("ids"), 4);
const sameSet = (a: number[], b: number[]) => a.length === b.length && a.every((x) => b.includes(x));
const FAILED = "The comparison could not be worked out just now. Try again.";

/** Model-only fields are allowed beside the view: the dock reads what it knows and ignores the rest. */
function ambiguous(text: string, candidates: PlayerRow[]) {
  return {
    note: `"${text}" matches several cards. Ask which one the user means, using the replies.`,
    players: candidates.map(view),
    replies: [...new Set(candidates.slice(0, 4).map((c) => `${c.display_name} ${c.final_ovr}`))],
  };
}

export const agent: AgentDef = {
  instructions,
  tools: (ctx): ToolSet => ({
    compare: tool({
      description:
        "Compare two to four cards: who leads the overall, each area (attack, passing, defence, pace), each stat, age and height. Use card ids, or player names (a rating such as 'Messi 83' narrows it). Leave both out to compare the cards on the page.",
      inputSchema: z.object({
        ids: z.array(z.number().int().positive()).max(4).optional().describe("Card ids. Leave out to use the cards on the page."),
        names: z.array(z.string().trim().min(2).max(60)).max(4).optional().describe("Player names as the user wrote them."),
      }),
      execute: async ({ ids, names }) => {
        try {
          const page = pageIds(ctx);
          let cards: PlayerRow[] = [];
          if (names?.length) {
            for (const text of names) {
              const parsed = parseNameQuery(text);
              const picked = pickCard(await quickSearch(parsed.name, { limit: 30 }), parsed.name, parsed.ovr);
              if (!picked) return { error: `No card matches "${text}". Try the surname only.` };
              if ("candidates" in picked) return ambiguous(text, picked.candidates);
              cards.push(picked.card);
            }
          } else {
            const want = ids?.length ? [...new Set(ids)].slice(0, 4) : page;
            const rows = await getPlayersByIds(want);
            const missing = want.filter((id) => !rows.some((r) => r.id === id));
            if (missing.length) return { error: `No card with id ${missing.join(", ")}.` };
            cards = want.map((id) => rows.find((r) => r.id === id)).filter((r): r is PlayerRow => !!r);
          }
          cards = cards.filter((c, i) => cards.findIndex((x) => x.id === c.id) === i);
          if (cards.length < 2) return { error: cards.length ? "Name or pick a second card to compare with." : "Pick two cards to compare, by name or on the page.", players: cards.map(view) };

          const cmp = compareCards(cards.map(toCard));
          const found = cards.map((c) => c.id);
          return {
            href: `/compare?ids=${found.join(",")}`,
            hrefLabel: "Open this comparison",
            navigate: !sameSet(found, page),
            players: cards.map(view),
            facts: cmp.facts,
            replies: cmp.mixed ? ["Compare two goalkeepers", "Compare two outfield players"] : ["Who should I pick?", "Find a cheaper alternative", "Who is better going forward?"],
            note: cmp.note ?? undefined,
          };
        } catch {
          return { error: FAILED };
        }
      },
    }),
    find_alternatives: tool({
      description: "Find similar cards to one player: same position, close overall, similar stat shape. With cheaper true, only lower-overall cards. Uses the card id, or the first card on the page.",
      inputSchema: z.object({
        id: z.number().int().positive().optional(),
        cheaper: z.boolean().optional().describe("True to show only cards with a lower overall."),
      }),
      execute: async ({ id, cheaper }) => {
        try {
          const baseId = id ?? pageIds(ctx)[0];
          if (!baseId) return { error: "Pick a card first, then ask for alternatives." };
          const [base] = await getPlayersByIds([baseId]);
          if (!base) return { error: "That card does not exist." };
          // getSimilar looks only near the card's own overall, so lower cards are searched for directly.
          const list = cheaper
            ? (await searchPlayers({ ...parseFilters({ pos: base.pos, ovrMax: String(base.final_ovr - 1), onePerPlayer: "1" }), page: 1, limit: 6 })).items
            : await getSimilar(base);
          const facts: [string, string][] = [
            ["Based on", `${base.display_name} ${base.final_ovr} ${base.pos}`],
            ["Rule", cheaper ? "Lower overall only" : "Same position, close overall, similar stat shape"],
          ];
          if (!list.length) return { facts: [...facts, ["Result", `No ${cheaper ? "cheaper " : ""}similar card found`]], players: [] };
          const first = list[0];
          return {
            href: `/compare?ids=${[base.id, ...list.slice(0, 3).map((c) => c.id)].join(",")}`,
            hrefLabel: "Compare these",
            navigate: false,
            players: list.slice(0, 6).map(view),
            facts,
            replies: first ? [`Compare ${base.display_name} with ${first.display_name}`, "Who is better going forward?"] : undefined,
          };
        } catch {
          return { error: FAILED };
        }
      },
    }),
  }),
  context: async (ctx) => {
    try {
      const ids = pageIds(ctx);
      if (!ids.length) return "No cards are selected on this compare page. Say so, and ask the user to name two or more players or pick them on the page.";
      const rows = await getPlayersByIds(ids);
      const ordered = ids.map((id) => rows.find((r) => r.id === id)).filter((r): r is PlayerRow => !!r);
      if (!ordered.length) return "The selected cards could not be found.";
      const lines = ordered.map((p) => {
        const c = toCard(p);
        const keys = p.pos === "GK" ? GK_CARD_STATS : OUTFIELD_STATS;
        const stats = keys.map((k) => {
          const v = rawOf(c, k);
          return `${STAT_LABELS[k].short} ${v === null ? "n/a" : fmt(v / 10)}`;
        });
        return `- ${p.display_name} (id ${p.id}, ${p.pos}, overall ${p.final_ovr}, age ${c.age ?? "unknown"}, ${c.height ?? "unknown"} cm, ${p.team_name ?? "no club"}): ${stats.join(", ")}`;
      });
      const mixed = ordered.some((p) => p.pos === "GK") && ordered.some((p) => p.pos !== "GK");
      return [
        "Cards on this compare page (stats out of 100; each card's own stat list):",
        ...lines,
        mixed ? "A goalkeeper and an outfielder are selected: their stats are not comparable." : "",
      ]
        .filter(Boolean)
        .join("\n");
    } catch {
      return "The cards on this page could not be loaded just now.";
    }
  },
};
