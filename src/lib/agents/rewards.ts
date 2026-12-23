import "server-only";
import { tool } from "ai";
import { z } from "zod";
import { toId } from "@/lib/ids";
import type { PassTier, RewardItem } from "@/lib/dls/rewards";
import {
  DAY_MS,
  getSeasonPass,
  listClassicTours,
  listDrafts,
  listEvents,
  listSeasons,
  phaseOf,
  type ClassicTour,
  type Draft,
  type Payout,
  type Phase,
  type PlayerChip,
  type Season,
  type SeasonEvent,
  type SeasonPass,
  type Timed,
} from "@/lib/server/seasons";
import type { AgentContext, AgentDef, AgentView } from "./types";

/* Pure parts first: ordering, days left, phase and the views. The tools at the bottom only load data and call them. */

const KINDS = ["season", "event", "draft", "tour"] as const;
export type Kind = (typeof KINDS)[number];
const KIND_NAME: Record<Kind, string> = { season: "Season pass", event: "Event", draft: "Draft", tour: "Classic tour" };
const KIND_PLURAL: Record<Kind, string> = { season: "season passes", event: "events", draft: "drafts", tour: "classic tours" };

/** Rank of a reward with nothing recorded: after every real reward. */
const NO_REWARD = 5;
const MAX_FACTS = 6;
const MAX_LIVE = 4;
const MAX_NOTABLE = 8;
const FAILED = "The rewards data couldn't be loaded just now. Try again.";

const nf = new Intl.NumberFormat("en-AU");
const dateFmt = new Intl.DateTimeFormat("en-AU", { day: "numeric", month: "short", year: "numeric", timeZone: "Australia/Sydney" });
const longFmt = new Intl.DateTimeFormat("en-AU", { weekday: "long", day: "numeric", month: "long", year: "numeric", timeZone: "Australia/Sydney" });

/** Australian day-month-year, in Sydney time: "5 Dec 2026". */
export const fmtDate = (ms: number) => dateFmt.format(new Date(ms));
const plural = (n: number, one: string, many = `${one}s`) => `${nf.format(n)} ${n === 1 ? one : many}`;
/** A missing end sorts last. */
const endOrMax = (t: number | null) => t ?? Number.MAX_SAFE_INTEGER;
const span = (t: Timed) => (t.endsAt === null ? `from ${fmtDate(t.startsAt)}` : `${fmtDate(t.startsAt)} to ${fmtDate(t.endsAt)}`);

/** The season pass id in a page path: "/seasons/12" gives 12, anything else null. */
export const passIdFromPath = (path: string): number | null => {
  const m = /^\/seasons\/(\d+)(?:\/|$)/.exec(path);
  return m ? toId(m[1]) : null;
};

/** 0 a player, 1 legendary, 2 rare, 3 common, 3 anything else with no rarity. Lower is better. */
export function rarityRank(r: Pick<RewardItem, "rarity" | "playerId"> | null | undefined): number {
  if (!r) return NO_REWARD;
  // A named player is what people play a pass for, so it outranks a legendary coach.
  if (r.playerId != null) return 0;
  if (r.rarity === "legendary") return 1;
  if (r.rarity === "rare") return 2;
  if (r.rarity === "common") return 3;
  return 4;
}

/** Best rewards first. Equal rarity keeps the order it came in. */
export function sortByRarity<T extends Pick<RewardItem, "rarity" | "playerId">>(items: T[]): T[] {
  return [...items].sort((a, b) => rarityRank(a) - rarityRank(b));
}

/** Whole days, rounded up, so "1 day left" holds until the item actually ends. */
export function daysUntil(to: number, now: number): number {
  return Math.max(1, Math.ceil((to - now) / DAY_MS));
}

/** How long is left, given the phase. A live item with no recorded end says so instead of guessing. */
export function timing(t: Timed, phase: Phase, now: number): string {
  if (phase === "upcoming") return `starts in ${plural(daysUntil(t.startsAt, now), "day")}`;
  if (phase === "ended") return `ended ${fmtDate(t.endsAt ?? t.startsAt)}`;
  if (t.endsAt === null) return "no end recorded";
  if (fmtDate(t.endsAt) === fmtDate(now)) return "ends today";
  return `${plural(daysUntil(t.endsAt, now), "day")} left`;
}

/** One thing the user can play or collect. `rank` is its best reward's rarity, for ordering. */
export type Item = Timed & {
  kind: Kind;
  id: string;
  name: string;
  entry: string | null;
  headline: string | null;
  rank: number;
  href: string;
};

type Best = { item: RewardItem; where: string };

/** First entry with the best rarity wins, so callers list the preferred one first. */
function bestOf(entries: Best[]): Best | null {
  let best: Best | null = null;
  for (const e of entries) if (!best || rarityRank(e.item) < rarityRank(best.item)) best = e;
  return best;
}

const payoutBest = (p: Payout): Best | null => bestOf(p.medals.flatMap((m) => m.items.map((item) => ({ item, where: `${m.medal} medal` }))));

/** Highest tier first, so a tie goes to the bigger tier. */
const ladderBest = (ladder: PassTier[]): Best | null =>
  bestOf([...ladder].reverse().flatMap((t) => [...t.standard.map((item) => ({ item, where: `Standard tier ${t.tier}` })), ...t.premium.map((item) => ({ item, where: `Premium tier ${t.tier}` }))]));

/** Tour rewards are plain text; a legendary or player reward is the top one. */
const tourBest = (t: ClassicTour): Best | null =>
  bestOf([...t.ladder].reverse().map((x) => ({ item: { label: x.reward, rarity: /legendary|player/i.test(x.reward) ? "legendary" : undefined }, where: `${nf.format(x.points)} points` })));

type Named = Timed & { id: string | number; name: string };
function item(kind: Kind, t: Named, entry: string | null, best: Best | null, href: string): Item {
  return {
    kind,
    id: String(t.id),
    name: t.name,
    startsAt: t.startsAt,
    endsAt: t.endsAt,
    entry,
    headline: best ? `${best.where}: ${best.item.label}` : null,
    rank: best ? rarityRank(best.item) : NO_REWARD,
    href,
  };
}

const entryText = (parts: (string | null | undefined | false)[]) => parts.filter(Boolean).join(", ") || null;

export function seasonItem(s: Season, pass: SeasonPass | null | undefined): Item {
  const best = pass ? ladderBest(pass.ladder) : null;
  const p = best?.item.playerId != null ? pass?.players[best.item.playerId] : undefined;
  return item("season", s, null, best && p ? { ...best, item: { ...best.item, label: `${p.display_name}, ${p.final_ovr} ${p.pos}` } } : best, `/seasons/${s.id}`);
}
export function eventItem(e: SeasonEvent): Item {
  const entry = entryText([e.fee && `entry ${e.fee}`, ...e.rules, e.attempts ? plural(e.attempts, "attempt", "attempts") : null, e.lives ? plural(e.lives, "life", "lives") : null]);
  return item("event", e, entry, payoutBest(e), "/seasons");
}
/** The game stores a draft's entry as text, such as "20 gems" or "Paid". */
export function draftItem(d: Draft): Item {
  return item("draft", d, d.entry?.trim() || null, payoutBest(d), "/seasons");
}
export function tourItem(t: ClassicTour): Item {
  return item("tour", t, null, tourBest(t), "/seasons");
}

/** Live items, best reward first, then the one that ends soonest. */
export function orderLive(xs: Item[]): Item[] {
  return [...xs].sort((a, b) => a.rank - b.rank || endOrMax(a.endsAt) - endOrMax(b.endsAt) || a.name.localeCompare(b.name));
}
export const orderUpcoming = (xs: Item[]): Item[] => [...xs].sort((a, b) => a.startsAt - b.startsAt);
/** Most recently ended first. */
export const orderEnded = (xs: Item[]): Item[] => [...xs].sort((a, b) => (b.endsAt ?? b.startsAt) - (a.endsAt ?? a.startsAt));

/** The season the page means when it names none: the live one, else the newest started, else the next to start. */
export function currentSeason<T extends Timed>(seasons: T[], now: number): T | undefined {
  const newestFirst = [...seasons].sort((a, b) => b.startsAt - a.startsAt);
  return newestFirst.find((s) => phaseOf(s, now) === "live") ?? newestFirst.find((s) => s.startsAt <= now) ?? [...newestFirst].reverse().find((s) => s.startsAt > now);
}

const itemFact = (i: Item, now: number): [string, string] => {
  const phase = phaseOf(i, now);
  return [i.name, [KIND_NAME[i.kind], span(i), timing(i, phase, now), i.entry ?? "no entry fee recorded", i.headline ? `best: ${i.headline}` : "no rewards recorded"].join(" · ")];
};

/** What is running or coming up. Nothing live is said plainly, with the next or most recent item in its place. */
export function whatsOn(items: Item[], f: { kind?: Kind; phase?: "live" | "upcoming" }, now: number): AgentView {
  const pool = items.filter((i) => !f.kind || i.kind === f.kind);
  const live = orderLive(pool.filter((i) => phaseOf(i, now) === "live"));
  const upcoming = orderUpcoming(pool.filter((i) => phaseOf(i, now) === "upcoming"));
  const ended = orderEnded(pool.filter((i) => phaseOf(i, now) === "ended"));
  const wantLive = f.phase !== "upcoming";
  const wantUpcoming = f.phase !== "live";
  const scope = f.kind ? KIND_PLURAL[f.kind] : "seasons or events";

  const facts: [string, string][] = [];
  if (wantLive) {
    if (live.length) facts.push(...live.slice(0, MAX_LIVE).map((i) => itemFact(i, now)));
    else facts.push(["Live now", `Nothing in ${scope} is running right now.`]);
  }
  if (wantUpcoming) {
    if (upcoming.length) facts.push(...upcoming.slice(0, MAX_FACTS - facts.length).map((i) => itemFact(i, now)));
    else facts.push(["Coming up", `Nothing in ${scope} is scheduled.`]);
  }
  if (wantLive && !live.length && !(wantUpcoming && upcoming.length)) {
    const next = upcoming[0];
    const recent = ended[0];
    if (next) {
      const [name, value] = itemFact(next, now);
      facts.push([`Next up: ${name}`, value]);
    } else if (recent) {
      const [name, value] = itemFact(recent, now);
      facts.push([`Most recent: ${name}`, value]);
    }
  }
  const replies = live.length ? ["What is worth playing for?", "What do I get from the season pass?", "What is coming up?"] : ["What is coming up?", "What is worth playing for?"];
  return {
    href: "/seasons",
    hrefLabel: "All seasons and events",
    facts: facts.length ? facts : [["Seasons", "Nothing has been recorded yet."]],
    replies,
  };
}

/** Season pass status, given the phase. */
export function statusOf(t: Timed, phase: Phase, now: number): string {
  if (phase === "live") return `Running now, ${timing(t, phase, now)}`;
  if (phase === "upcoming") return `Starts ${fmtDate(t.startsAt)}`;
  return `Ended ${fmtDate(t.endsAt ?? t.startsAt)}`;
}

export type Notable = { track: "Standard" | "Premium"; tier: number; item: RewardItem };

/** Rare, legendary and special-player rewards across both tracks: best first, then the lower tier, then Standard before Premium. */
export function notableRewards(ladder: PassTier[]): Notable[] {
  const all: Notable[] = ladder.flatMap((t) => [
    ...t.standard.map((item) => ({ track: "Standard" as const, tier: t.tier, item })),
    ...t.premium.map((item) => ({ track: "Premium" as const, tier: t.tier, item })),
  ]);
  const trackOrder = (track: Notable["track"]) => (track === "Standard" ? 0 : 1);
  return all
    .filter((n) => rarityRank(n.item) <= 2)
    .sort((a, b) => rarityRank(a.item) - rarityRank(b.item) || a.tier - b.tier || trackOrder(a.track) - trackOrder(b.track));
}

/** A season pass in the view: notable rewards by rarity, special players as players, each tagged with its track. */
export function passView(pass: SeasonPass, now: number): AgentView {
  const phase = phaseOf(pass, now);
  const allNotable = notableRewards(pass.ladder);
  const notable = allNotable.slice(0, MAX_NOTABLE);
  const playerOf = (n: Notable): PlayerChip | undefined => (n.item.playerId != null ? pass.players[n.item.playerId] : undefined);
  const labelOf = (n: Notable) => {
    const p = playerOf(n);
    return p ? `${p.display_name}, ${p.final_ovr} ${p.pos}` : n.item.label;
  };
  const players = notable.flatMap((n) => {
    const p = playerOf(n);
    return p ? [{ id: p.id, name: p.display_name, pos: p.pos, ovr: p.final_ovr, note: `${n.track} tier ${n.tier}` }] : [];
  });
  const coins = (x: { coins: number; gems: number }) => `${nf.format(x.coins)} coins, ${nf.format(x.gems)} gems`;
  const facts: [string, string][] = [
    ["Status", statusOf(pass, phase, now)],
    ["Dates", span(pass)],
    ["Standard track", coins(pass.standard)],
    ["Premium track", coins(pass.premium)],
    ...notable.map((n): [string, string] => [`${n.track} tier ${n.tier}`, labelOf(n)]),
  ];
  if (!notable.length) facts.push(["Rare and legendary", "None recorded for this pass."]);
  if (allNotable.length > notable.length) facts.push(["More", `${plural(allNotable.length - notable.length, "more rare or legendary reward", "more rare or legendary rewards")} on the full page`]);
  return {
    href: `/seasons/${pass.id}`,
    hrefLabel: `${pass.name} rewards`,
    facts,
    ...(players.length ? { players } : {}),
    replies: ["What is worth playing for?", "What is live right now?", "What is coming up?"],
  };
}

/* Data. Passes are loaded only where a headline needs them: every open season, and the newest ended one. */

function passIdsToLoad(seasons: Season[], now: number): number[] {
  const open = seasons.filter((s) => phaseOf(s, now) !== "ended");
  const newestEnded = seasons.find((s) => phaseOf(s, now) === "ended");
  return [...open, ...(newestEnded ? [newestEnded] : [])].map((s) => s.id);
}

async function loadItems(now: number, withPasses: boolean): Promise<Item[]> {
  const [seasons, events, drafts, tours] = await Promise.all([listSeasons(), listEvents(), listDrafts(), listClassicTours()]);
  const passes = new Map<number, SeasonPass | null>();
  if (withPasses) {
    const ids = passIdsToLoad(seasons, now);
    for (const [id, pass] of await Promise.all(ids.map(async (id) => [id, await getSeasonPass(id)] as const))) passes.set(id, pass);
  }
  return [...seasons.map((s) => seasonItem(s, passes.get(s.id))), ...events.map(eventItem), ...drafts.map(draftItem), ...tours.map(tourItem)];
}

async function contextFor(ctx: AgentContext): Promise<string> {
  const now = Date.now();
  const items = await loadItems(now, false);
  const live = orderLive(items.filter((i) => phaseOf(i, now) === "live"));
  const upcoming = orderUpcoming(items.filter((i) => phaseOf(i, now) === "upcoming"));
  const ended = orderEnded(items.filter((i) => phaseOf(i, now) === "ended"));
  const lines = [`Today is ${longFmt.format(new Date(now))}, Sydney time.`];
  lines.push(
    live.length
      ? `Live now: ${live.slice(0, 6).map((i) => `${i.name} (${KIND_NAME[i.kind].toLowerCase()}, ${timing(i, "live", now)})`).join("; ")}.`
      : "Nothing is live right now.",
  );
  lines.push(upcoming.length ? `Coming up: ${upcoming.slice(0, 4).map((i) => `${i.name} (${KIND_NAME[i.kind].toLowerCase()}, starts ${fmtDate(i.startsAt)})`).join("; ")}.` : "Nothing is scheduled.");
  if (!live.length && ended[0]) lines.push(`Most recent: ${ended[0].name} (${KIND_NAME[ended[0].kind].toLowerCase()}), ${timing(ended[0], "ended", now)}.`);
  const here = passIdFromPath(ctx.path);
  if (here) {
    const s = items.find((i) => i.kind === "season" && i.id === String(here));
    lines.push(s ? `The page shows ${s.name}: ${statusOf(s, phaseOf(s, now), now)}.` : "The page shows a season pass that is not in the data.");
  }
  return lines.join("\n");
}

export const agent: AgentDef = {
  instructions: `You are the Rewards guide for Dream League Soccer seasons, events, drafts and classic tours.
- Use whats_on for what is running or coming up, and season_pass for what a season pass pays out. Only call something running when a tool or the page says so.
- Rank rewards: legendary and special players first, then rare. Coins and gems matter least.
- Recommend one thing to play first and say why, in two or three short sentences. Weigh the best reward against the time left: a good reward that ends soon comes first.
- Then ask what the user is after: coins, players or coaches.`,
  tools: (ctx) => ({
    whats_on: tool({
      description: "What is running now and what is coming up: seasons, events, drafts and classic tours, with dates, days left, entry and the best reward. Nothing live gives the next or most recent one.",
      inputSchema: z.object({
        kind: z.enum(KINDS).optional().describe("Only one kind: season, event, draft or tour. Omit for all."),
        phase: z.enum(["live", "upcoming"]).optional().describe("Only what is live now, or only what is coming up. Omit for both."),
      }),
      execute: async ({ kind, phase }) => {
        try {
          const now = Date.now();
          return whatsOn(await loadItems(now, true), { kind, phase }, now);
        } catch (e) {
          console.error("rewards agent: whats_on", e instanceof Error ? e.message : String(e));
          return { error: FAILED };
        }
      },
    }),
    season_pass: tool({
      description: "The rewards in one season pass: notable rewards first (legendary, then rare, special players included), kept apart by Standard and Premium track, with coins and gems per track. Uses the page's pass when no id is given, else the current season.",
      inputSchema: z.object({
        id: z.number().int().positive().optional().describe("A season pass id. Omit it to use the pass on this page, or the current one."),
      }),
      execute: async ({ id }) => {
        try {
          const now = Date.now();
          const seasons = await listSeasons();
          const target = id ?? passIdFromPath(ctx.path) ?? currentSeason(seasons, now)?.id;
          if (target === undefined) return { error: "No season pass has been recorded yet." };
          const pass = await getSeasonPass(target);
          if (!pass) return { error: "No season pass has that id." };
          return passView(pass, now);
        } catch (e) {
          console.error("rewards agent: season_pass", e instanceof Error ? e.message : String(e));
          return { error: FAILED };
        }
      },
    }),
  }),
  context: async (ctx) => {
    try {
      return await contextFor(ctx);
    } catch (e) {
      console.error("rewards agent: context", e instanceof Error ? e.message : String(e));
      return "The rewards data couldn't be loaded just now.";
    }
  },
};
