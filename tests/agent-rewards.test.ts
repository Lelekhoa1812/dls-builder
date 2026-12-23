import { test } from "node:test";
import assert from "node:assert/strict";
import {
  currentSeason,
  eventItem,
  fmtDate,
  notableRewards,
  orderLive,
  passIdFromPath,
  passView,
  rarityRank,
  sortByRarity,
  timing,
  whatsOn,
  type Item,
} from "@/lib/agents/rewards";
import type { PassTier, RewardItem } from "@/lib/dls/rewards";
import type { SeasonEvent, SeasonPass } from "@/lib/server/seasons";

const DAY = 86_400_000;
const NOW = Date.UTC(2026, 11, 23, 0, 0);
const at = (days: number) => NOW + days * DAY;

const item = (over: Partial<Item> = {}): Item => ({
  kind: "event",
  id: "1",
  name: "Event",
  startsAt: at(-1),
  endsAt: at(5),
  entry: null,
  headline: null,
  rank: 4,
  href: "/seasons",
  ...over,
});

test("players rank first, then legendary, rare, common, other, nothing", () => {
  assert.equal(rarityRank({ playerId: 9 }), 0);
  assert.equal(rarityRank({ rarity: "legendary" }), 1);
  assert.equal(rarityRank({ rarity: "rare" }), 2);
  assert.equal(rarityRank({ rarity: "common" }), 3);
  assert.equal(rarityRank({ label: "x" } as Pick<RewardItem, "rarity">), 4);
  assert.equal(rarityRank(null), 5);
});

test("sortByRarity orders best first and keeps the order of equal rewards", () => {
  const sorted = sortByRarity<RewardItem>([
    { label: "common", rarity: "common" },
    { label: "player", playerId: 5 },
    { label: "rare", rarity: "rare" },
    { label: "legendary", rarity: "legendary" },
    { label: "coins" },
  ]);
  assert.deepEqual(sorted.map((r) => r.label), ["player", "legendary", "rare", "common", "coins"]);
});

test("days left round up, and a live item with no recorded end says so", () => {
  assert.equal(timing({ startsAt: at(-1), endsAt: at(3) }, "live", NOW), "3 days left");
  assert.equal(timing({ startsAt: at(-1), endsAt: NOW + 1000 }, "live", NOW), "ends today");
  assert.equal(timing({ startsAt: at(-1), endsAt: at(2.5) }, "live", NOW), "3 days left");
  assert.equal(timing({ startsAt: at(-1), endsAt: null }, "live", NOW), "no end recorded");
  assert.equal(timing({ startsAt: at(2), endsAt: at(9) }, "upcoming", NOW), "starts in 2 days");
  assert.equal(timing({ startsAt: at(-30), endsAt: at(-1) }, "ended", NOW), "ended 22 Dec 2026");
});

test("dates are Australian day-month-year in Sydney time", () => {
  assert.equal(fmtDate(Date.UTC(2027, 0, 5, 0)), "5 Jan 2027");
  // 23:30 UTC on 4 Jan is already 5 Jan in Sydney.
  assert.equal(fmtDate(Date.UTC(2027, 0, 4, 23, 30)), "5 Jan 2027");
});

test("live items list the best reward first, then the one that ends soonest", () => {
  const ordered = orderLive([
    item({ name: "Common soon", rank: 2, endsAt: at(1) }),
    item({ name: "Legend late", rank: 0, endsAt: at(9) }),
    item({ name: "Legend soon", rank: 0, endsAt: at(4) }),
    item({ name: "Nothing late", rank: 4, endsAt: null }),
  ]);
  assert.deepEqual(ordered.map((i) => i.name), ["Legend soon", "Legend late", "Common soon", "Nothing late"]);
});

test("an item that has ended is never shown as running, even when it is still in the data", () => {
  const stale = item({ name: "Stale draft", kind: "draft", startsAt: at(-10), endsAt: at(-2) });
  const view = whatsOn([stale], { phase: "live" }, NOW);
  assert.equal(view.facts?.[0][0], "Live now");
  assert.match(view.facts?.[0][1] ?? "", /Nothing .* running right now/);
  assert.equal(view.facts?.[1][0], "Most recent: Stale draft");
  assert.ok(!view.facts?.some(([, v]) => v.includes("left")), "no days left for an ended item");
});

test("when nothing is live, the next item to start is given", () => {
  const view = whatsOn([item({ name: "Later", startsAt: at(3), endsAt: at(10) })], { phase: "live" }, NOW);
  assert.equal(view.facts?.[0][1].includes("Nothing"), true);
  assert.equal(view.facts?.[1][0], "Next up: Later");
  assert.match(view.facts?.[1][1] ?? "", /starts in 3 days/);
});

test("with nothing at all live or coming, the most recent ended item is given", () => {
  const view = whatsOn([item({ name: "Old", startsAt: at(-20), endsAt: at(-5) })], {}, NOW);
  assert.equal(view.facts?.[view.facts.length - 1][0], "Most recent: Old");
});

test("a kind filter keeps only that kind, and the view points at the seasons page", () => {
  const view = whatsOn([item({ name: "Season one", kind: "season" }), item({ name: "Event one", kind: "event" })], { kind: "event", phase: "live" }, NOW);
  assert.deepEqual(view.facts?.map(([n]) => n), ["Event one"]);
  assert.equal(view.href, "/seasons");
  assert.ok((view.replies ?? []).length <= 4);
});

test("the current season is the live one, else the newest started, else the next to start", () => {
  const live = { id: 3, startsAt: at(-5), endsAt: at(5) };
  const past = { id: 2, startsAt: at(-40), endsAt: at(-5) };
  const later = { id: 4, startsAt: at(10), endsAt: null };
  assert.equal(currentSeason([later, live, past], NOW)?.id, 3);
  assert.equal(currentSeason([past, { id: 1, startsAt: at(-90), endsAt: at(-40) }], NOW)?.id, 2);
  assert.equal(currentSeason([later, { id: 5, startsAt: at(20), endsAt: null }], NOW)?.id, 4);
  assert.equal(currentSeason([], NOW), undefined);
});

test("notable rewards: rare and legendary first, common left out, tracks kept apart", () => {
  const ladder: PassTier[] = [
    { tier: 1, standard: [{ label: "Common coach", rarity: "common" }], premium: [{ label: "Rare scout", rarity: "rare" }] },
    { tier: 2, standard: [{ label: "Legendary coach", rarity: "legendary" }], premium: [{ label: "Special", playerId: 9 }] },
  ];
  assert.deepEqual(
    notableRewards(ladder).map((n) => `${n.track} ${n.tier} ${n.item.label}`),
    [
    "Premium 2 Special",
    "Standard 2 Legendary coach", "Premium 1 Rare scout"],
  );
});

test("a season pass view shows status, track totals and special players with their track", () => {
  const pass = {
    id: 7,
    name: "Winter",
    startsAt: at(-30),
    endsAt: at(-1),
    tiers: 2,
    logoUrl: null,
    colorTop: null,
    colorBottom: null,
    textColor: null,
    ladder: [
      { tier: 1, standard: [{ label: "1,000 coins", rarity: undefined }], premium: [] },
      { tier: 2, standard: [], premium: [{ label: "Special player", playerId: 9 }] },
    ],
    standard: { coins: 1000, gems: 5 },
    premium: { coins: 0, gems: 20 },
    players: { 9: { id: 9, display_name: "Star Man", pos: "ST", final_ovr: 88 } },
  } as unknown as SeasonPass;
  const view = passView(pass, NOW);
  assert.equal(view.href, "/seasons/7");
  assert.equal(view.facts?.[0][1], "Ended 22 Dec 2026");
  assert.deepEqual(view.facts?.find(([l]) => l === "Standard track"), ["Standard track", "1,000 coins, 5 gems"]);
  assert.deepEqual(view.players, [{ id: 9, name: "Star Man", pos: "ST", ovr: 88, note: "Premium tier 2" }]);
  assert.deepEqual(view.facts?.find(([l]) => l === "Premium tier 2"), ["Premium tier 2", "Star Man, 88 ST"]);

  const running = passView({ ...pass, startsAt: at(-3), endsAt: at(6) }, NOW);
  assert.equal(running.facts?.[0][1], "Running now, 6 days left");
});

test("a season pass that has more notable rewards than it shows says how many are left out", () => {
  const ladder: PassTier[] = Array.from({ length: 9 }, (_, i) => ({ tier: i + 1, standard: [{ label: `Legend ${i + 1}`, rarity: "legendary" as const }], premium: [] }));
  const pass = { id: 1, name: "Big", startsAt: at(-3), endsAt: at(6), ladder, standard: { coins: 0, gems: 0 }, premium: { coins: 0, gems: 0 }, players: {} } as unknown as SeasonPass;
  const view = passView(pass, NOW);
  assert.equal(view.facts?.filter(([l]) => l.startsWith("Standard tier")).length, 8);
  assert.deepEqual(view.facts?.at(-1), ["More", "1 more rare or legendary reward on the full page"]);
});

test("a season pass id comes from the page path only when it is a season page", () => {
  assert.equal(passIdFromPath("/seasons/12"), 12);
  assert.equal(passIdFromPath("/seasons/12/anything"), 12);
  assert.equal(passIdFromPath("/seasons"), null);
  assert.equal(passIdFromPath("/seasons/abc"), null);
  assert.equal(passIdFromPath("/seasons/0"), null);
  assert.equal(passIdFromPath("/players/12"), null);
});

test("an event's entry lists its fee and rules, and its headline is the best medal reward", () => {
  const event = {
    id: 5,
    name: "Cup",
    typeName: null,
    startsAt: at(-1),
    endsAt: at(4),
    logoUrl: null,
    format: "Challenge",
    rules: ["Team rating 80+"],
    fee: "5,000 coins",
    attempts: 3,
    lives: null,
    medals: [
      { medal: "Bronze", need: "1 win", items: [{ label: "100 coins" }] },
      { medal: "Obsidian", need: "9 wins", items: [{ label: "Legendary coach", rarity: "legendary" }] },
    ],
    matchCoins: null,
  } as unknown as SeasonEvent;
  const e = eventItem(event);
  assert.equal(e.entry, "entry 5,000 coins, Team rating 80+, 3 attempts");
  assert.equal(e.headline, "Obsidian medal: Legendary coach");
  assert.equal(e.rank, 1);
});
