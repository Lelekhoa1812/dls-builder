import "server-only";
import { RULE_KEYS } from "@/lib/dls/filters";
import { tool } from "ai";
import type { z } from "zod";
import { FORMATIONS, FORMATION_NAMES, slotFit, type Fit, isFormation } from "@/lib/dls/formations";
import { parseFilters, type PlayerFilters } from "@/lib/dls/filters";
import { emptySquad, squadRatings, type SquadState, BENCH_SIZE } from "@/lib/dls/squad";
import { CARD_TYPES, POSITIONS, cardTypeLabel } from "@/lib/dls/stats";
import type { PlayerRow } from "@/lib/dls/types";
import { aggregatePlayers, quickSearch, getFacets, getPlayersByIds, getTeams, searchPlayers, topPerPosition } from "@/lib/server/players";
import { cardPotential } from "@/lib/dls/upgrade";
import { age, floorOvr } from "@/lib/utils";
import { FILTER_DOCS } from "./filter-docs";
import { assessFormation, keepEveryone, describeFormation, listFormationsCompact } from "./formation-info";
import { rankCandidates, resolveOne, type Candidate, type Resolution } from "./match";
import { RATING_FIRST, optimizeXi, ovrOf, solveFormation, speOf, type Constraints, type Emphasis, type MaxFit, type Objective } from "./optimize";
import { createExtraTools } from "./extra-tools";
import { webSearch } from "./web";
import { STAT_KEYS, clientToolInputs, searchPlayersInput, serverToolInputs, type FilterInput, type SquadSnapshot } from "./schemas";

const stat = (p: PlayerRow, k: string) => {
  const v = (p.stats as Record<string, number | undefined>)[k];
  return v == null ? null : Math.round(v) / 10;
};

export function compactPlayer(p: PlayerRow, opts: { stats?: boolean; extra?: string[]; potential?: boolean } = {}) {
  const out: Record<string, unknown> = {
    id: p.id,
    name: p.display_name,
    pos: p.pos,
    ...(p.sec_pos ? { sec: p.sec_pos } : {}),
    ovr: p.final_ovr,
    team: p.team_name === "Free Agent" ? "no club (Free Agent card, NOT a market status)" : p.team_name,
    country: p.country,
    card: p.card_type,
    age: age(p),
    born: p.birth_year,
    market: !!p.on_market,
    height: p.height,
    foot: p.foot,
  };
  if (opts.potential) out.potential = floorOvr(cardPotential(p));
  for (const k of opts.extra ?? []) out[k] = stat(p, k);
  if (opts.stats) {
    const keys = p.pos === "GK" ? ["spe", "acc", "str", "con", "pas", "gkr", "gkh"] : ["spe", "acc", "sta", "str", "con", "pas", "sho", "tac"];
    out.stats = Object.fromEntries(keys.map((k) => [k, stat(p, k)]));
  }
  return out;
}

// ---- name resolution ---------------------------------------------------------------------------------------------

async function candidateLists() {
  const [facets, teams] = await Promise.all([getFacets(), getTeams()]);
  const teamCands = new Map<string, Candidate>();
  for (const t of teams) teamCands.set(t.name, { value: t.name, labels: [t.full_name, t.slug.replace(/-/g, " ")] });
  for (const t of facets.teams) if (!teamCands.has(t.value)) teamCands.set(t.value, { value: t.value, labels: [] });
  const countries: Candidate[] = facets.countries.map((c) => ({ value: c.value, labels: COUNTRY_ALT[c.value] ?? [] }));
  const cards: Candidate[] = facets.cardTypes.map((c) => ({ value: c.value, labels: [cardTypeLabel(c.value), c.value.replace(/_/g, " ")] }));
  return { teams: [...teamCands.values()], countries, cards, facets };
}
const COUNTRY_ALT: Record<string, string[]> = {
  "United States": ["usa", "america", "us"], Netherlands: ["holland", "dutch"], "Czech Republic": ["czechia"], "Ivory Coast": ["cote d ivoire"],
  "South Korea": ["korea"], England: ["uk"], "Republic of Ireland": ["ireland", "eire"],
};

type Flat = { team: Resolution[]; country: Resolution[]; card: Resolution[]; notTeam: Resolution[]; notCountry: Resolution[]; notCard: Resolution[] };
/** Names matched for a filter set and, under `rules`, for each of its OR / AND / NOT groups. */
type Resolved = Flat & { rules?: { [K in (typeof RULE_KEYS)[number]]?: Resolved[] } };

/** Every match, the groups' included: one unmatched name anywhere would change what the whole rule means. */
export const allNames = (r: Resolved): Resolution[] => [...r.team, ...r.country, ...r.card, ...r.notTeam, ...r.notCountry, ...r.notCard, ...RULE_KEYS.flatMap((k) => r.rules?.[k]?.flatMap(allNames) ?? [])];

export async function resolveNames(f: FilterInput): Promise<Resolved> {
  const rules: NonNullable<Resolved["rules"]> = {};
  for (const k of RULE_KEYS) if (f[k]?.length) rules[k] = await Promise.all(f[k]!.map((g) => resolveNames(g as FilterInput)));
  return { ...(await resolveFlat(f)), rules };
}

async function resolveFlat(f: FilterInput): Promise<Flat> {
  const need = (f.team?.length ?? 0) + (f.country?.length ?? 0) + (f.card?.length ?? 0) + (f.notTeam?.length ?? 0) + (f.notCountry?.length ?? 0) + (f.notCard?.length ?? 0) > 0;
  if (!need) return { team: [], country: [], card: [], notTeam: [], notCountry: [], notCard: [] };
  const c = await candidateLists();
  return {
    team: (f.team ?? []).map((x) => resolveOne(x, c.teams)),
    country: (f.country ?? []).map((x) => resolveOne(x, c.countries)),
    card: (f.card ?? []).map((x) => resolveOne(x, c.cards)),
    notTeam: (f.notTeam ?? []).map((x) => resolveOne(x, c.teams)),
    notCountry: (f.notCountry ?? []).map((x) => resolveOne(x, c.countries)),
    notCard: (f.notCard ?? []).map((x) => resolveOne(x, c.cards)),
  };
}

// ---- filters -----------------------------------------------------------------------------------------------------

function toFilters(f: FilterInput, resolved: Resolved, extra: { limit?: number; page?: number } = {}): PlayerFilters {
  const raw: Record<string, string | string[]> = {};
  const set = (k: string, v: unknown) => {
    if (v === undefined || v === null || v === "") return;
    raw[k] = Array.isArray(v) ? v.map(String) : String(v);
  };
  set("q", f.q);
  if (f.pos?.length) set("pos", f.pos);
  if (f.secPos?.length) set("secPos", f.secPos);
  if (f.canPlay?.length) set("canPlay", f.canPlay);
  if (f.adaptable?.length) set("adaptable", f.adaptable);
  const vals = (r: Resolution[]) => r.map((x) => x.value).filter((v): v is string => !!v);
  const t = vals(resolved.team), c = vals(resolved.country), k = vals(resolved.card);
  if (t.length) set("team", t);
  if (c.length) set("country", c);
  if (k.length) set("card", k);
  const nt = vals(resolved.notTeam), nc = vals(resolved.notCountry), nk = vals(resolved.notCard);
  if (nt.length) set("notTeam", nt);
  if (nc.length) set("notCountry", nc);
  if (nk.length) set("notCard", nk);
  if (f.onePerPlayer) raw.onePerPlayer = "1";
  if (f.exPlayers) raw.exPlayers = "1";
  for (const key of ["foot", "ovrMin", "ovrMax", "heightMin", "heightMax", "ageMin", "ageMax", "birthYearMin", "birthYearMax", "sort", "dir", "weightMin", "weightMax", "jersey", "birthMonth", "nameStarts", "nameEnds", "firstStarts", "lastStarts", "nameLenMin", "nameLenMax", "mix"] as const) set(key, f[key]);
  if (f.nameNot?.length) set("nameNot", f.nameNot);
  for (const key of ["market", "special", "retired", "retiredOnly", "hasSecPos"] as const) if (f[key] !== undefined) raw[key] = f[key] ? "1" : "0";
  for (const [s, v] of Object.entries(f.minStats ?? {})) if (typeof v === "number" && v > 0) set(`min_${s}`, v);
  for (const [s, v] of Object.entries(f.maxStats ?? {})) if (typeof v === "number" && v >= 0) set(`max_${s}`, v);
  set("limit", extra.limit ?? 10);
  set("page", extra.page ?? 1);
  const parsed: PlayerFilters = parseFilters(raw);
  for (const k of RULE_KEYS) if (f[k]?.length) parsed[k] = f[k]!.map((g, i) => toFilters(g as FilterInput, resolved.rules?.[k]?.[i] ?? { team: [], country: [], card: [], notTeam: [], notCountry: [], notCard: [] }));
  return parsed;
}

function describeApplied(f: PlayerFilters, grouped = false): string[] {
  const out: string[] = [];
  if (f.q) out.push(`name contains every word of "${f.q}"`);
  if (f.pos.length) out.push(`primary position is ${f.pos.join(" or ")}`);
  if (f.secPos.length) out.push(`secondary position is ${f.secPos.join(" or ")}`);
  if (f.canPlay.length) out.push(`can play ${f.canPlay.join(" or ")} (primary or secondary position)`);
  if (f.adaptable.length) out.push(`can adapt to ${f.adaptable.join(" or ")} (close neighbour position, not primary or secondary)`);
  if (f.card.length) out.push(`card type is ${f.card.join(" or ")}`);
  if (f.team.length) out.push(`${f.exPlayers ? "has played for (now or before)" : "team is"} ${f.team.join(" or ")}`);
  if (f.country.length) out.push(`nationality is ${f.country.join(" or ")}`);
  if (f.notTeam?.length) out.push(`team is NOT ${f.notTeam.join(" or ")}`);
  if (f.notCountry?.length) out.push(`nationality is NOT ${f.notCountry.join(" or ")}`);
  if (f.notCard?.length) out.push(`card type is NOT ${f.notCard.join(" or ")}`);
  if (f.onePerPlayer) out.push("one card per player (the best by the sort)");
  if (f.foot) out.push(`${f.foot} footed`);
  if (f.ovrMin != null || f.ovrMax != null) out.push(`OVR ${f.ovrMin ?? 0} to ${f.ovrMax ?? 100}`);
  if (f.heightMin != null || f.heightMax != null) out.push(`height ${f.heightMin ?? "any"} to ${f.heightMax ?? "any"} cm`);
  if (f.weightMin != null || f.weightMax != null) out.push(`weight ${f.weightMin ?? "any"} to ${f.weightMax ?? "any"} kg`);
  if (f.nameStarts) out.push(`display name starts with "${f.nameStarts}"`);
  if (f.nameEnds) out.push(`display name ends with "${f.nameEnds}"`);
  if (f.firstStarts) out.push(`first name starts with "${f.firstStarts}"`);
  if (f.lastStarts) out.push(`last name starts with "${f.lastStarts}"`);
  if (f.nameNot?.length) out.push(`name contains none of: ${f.nameNot.join(", ")}`);
  if (f.nameLenMin != null || f.nameLenMax != null) out.push(`name length ${f.nameLenMin ?? 1} to ${f.nameLenMax ?? "any"} characters`);
  if (f.jersey != null) out.push(`shirt number ${f.jersey}`);
  if (f.birthMonth != null) out.push(`born in month ${f.birthMonth}`);
  if (f.hasSecPos !== undefined) out.push(f.hasSecPos ? "has a second position" : "has no second position");
  if (f.birthYearMin != null || f.birthYearMax != null) out.push(f.birthYearMin === f.birthYearMax ? `born in ${f.birthYearMin}` : `born ${f.birthYearMin ?? "any"} to ${f.birthYearMax ?? "any"}`);
  if (f.ageMin != null || f.ageMax != null) out.push(`age ${f.ageMin ?? "any"} to ${f.ageMax ?? "any"}`);
  if (f.market !== undefined) out.push(f.market ? "on the transfer market" : "not on the transfer market");
  if (f.special !== undefined) out.push(f.special ? "special cards only" : "standard cards only");
  if (f.retiredOnly) out.push("only retired/removed cards");
  else if (f.retired) out.push("including retired/removed cards");
  else if (!grouped) out.push("excluding retired/removed cards");
  for (const s of STAT_KEYS) {
    const v = f[`min_${s}` as keyof PlayerFilters] as number | undefined;
    if (v != null) out.push(`${s.toUpperCase()} at least ${v}`);
    const hi = f[`max_${s}` as keyof PlayerFilters] as number | undefined;
    if (hi != null) out.push(`${s.toUpperCase()} at most ${hi}`);
  }
  const group = (g: PlayerFilters) => `(${describeApplied(g, true).join(" and ")})`;
  if (f.allOf?.length) out.push(f.allOf.map(group).join(" and "));
  if (f.anyOf?.length) out.push(`at least one of: ${f.anyOf.map(group).join(" OR ")}`);
  if (f.noneOf?.length) out.push(`NOT ${f.noneOf.map(group).join(" and NOT ")}`);
  if (grouped) return out;
  if (f.mix) out.push(`sorted by weighted stat mix ${f.mix.replace(/:/g, "x").replace(/,/g, " + ")} (desc)`);
  else out.push(`sorted by ${f.sort ?? "ovr"} ${f.dir ?? (f.sort === "name" || f.sort === "age" ? "asc" : "desc")}`);
  return out;
}

/** Which active constraints can be dropped to get results? Used when a search returns nothing. */
async function relaxations(f: FilterInput, resolved: Resolved): Promise<{ drop: string; total: number }[]> {
  const drops: { name: string; patch: Partial<FilterInput> }[] = [];
  const add = (name: string, patch: Partial<FilterInput>) => drops.push({ name, patch });
  for (const k of RULE_KEYS) if (f[k]?.length) add(k, { [k]: undefined });
  if (f.q) add("q", { q: undefined });
  if (f.pos?.length) add("pos", { pos: undefined });
  if (f.secPos?.length) add("secPos", { secPos: undefined });
  if (f.canPlay?.length) add("canPlay", { canPlay: undefined });
  if (f.adaptable?.length) add("adaptable", { adaptable: undefined });
  if (f.team?.length) add("team", { team: undefined });
  if (f.country?.length) add("country", { country: undefined });
  if (f.card?.length) add("card", { card: undefined });
  if (f.notTeam?.length) add("notTeam", { notTeam: undefined });
  if (f.notCountry?.length) add("notCountry", { notCountry: undefined });
  if (f.notCard?.length) add("notCard", { notCard: undefined });
  if (f.foot) add("foot", { foot: undefined });
  if (f.ovrMin != null) add("ovrMin", { ovrMin: undefined });
  if (f.ovrMax != null) add("ovrMax", { ovrMax: undefined });
  if (f.heightMin != null || f.heightMax != null) add("height", { heightMin: undefined, heightMax: undefined });
  if (f.birthYearMin != null || f.birthYearMax != null) add("birth year", { birthYearMin: undefined, birthYearMax: undefined });
  if (f.ageMin != null || f.ageMax != null) add("age", { ageMin: undefined, ageMax: undefined });
  if (f.market !== undefined) add("market", { market: undefined });
  if (f.special !== undefined) add("special", { special: undefined });
  if (f.nameStarts) add("nameStarts", { nameStarts: undefined });
  if (f.nameEnds) add("nameEnds", { nameEnds: undefined });
  if (f.firstStarts) add("firstStarts", { firstStarts: undefined });
  if (f.lastStarts) add("lastStarts", { lastStarts: undefined });
  if (f.weightMin != null || f.weightMax != null) add("weight", { weightMin: undefined, weightMax: undefined });
  if (f.jersey != null) add("jersey", { jersey: undefined });
  if (f.birthMonth != null) add("birthMonth", { birthMonth: undefined });
  for (const [s, v] of Object.entries(f.maxStats ?? {})) if (typeof v === "number") add(`maxStats.${s}`, { maxStats: { ...f.maxStats, [s]: undefined } });
  for (const [s, v] of Object.entries(f.minStats ?? {})) {
    if (typeof v === "number" && v > 0) add(`minStats.${s}`, { minStats: { ...f.minStats, [s]: undefined } });
  }
  if (drops.length < 2) return [];
  const results = await Promise.all(
    drops.slice(0, 10).map(async (d) => {
      const page = await searchPlayers(toFilters({ ...f, ...d.patch }, resolved, { limit: 1 }));
      return { drop: d.name, total: page.total };
    }),
  );
  return results.filter((r) => r.total > 0).sort((a, b) => b.total - a.total).slice(0, 5);
}

async function relaxHints(f: FilterInput, resolved: Resolved) {
  const relax = await relaxations(f, resolved);
  return relax.length ? { relax } : { relaxTip: "No single filter is the culprit: dropping any one of them still returns nothing. Loosen several at once or start from the position and ovr only." };
}

// ---- squad context -----------------------------------------------------------------------------------------------

export async function hydrateSquad(snap: SquadSnapshot | null | undefined): Promise<SquadState | null> {
  if (!snap || !isFormation(snap.formation)) return null;
  const ids = [...snap.slots.filter((x): x is number => !!x), ...snap.bench];
  const rows = ids.length ? await getPlayersByIds([...new Set(ids)]) : [];
  const byId = new Map(rows.map((p) => [p.id, p]));
  const slots = Array.from({ length: 11 }, (_, i) => (snap.slots[i] ? byId.get(snap.slots[i]!) ?? null : null));
  return { name: snap.name || "My XI", formation: snap.formation, slots, bench: snap.bench.map((id) => byId.get(id)).filter((p): p is PlayerRow => !!p) };
}

const r1 = (n: number | null) => (n == null ? null : Math.round(n * 10) / 10);

export function describeSquad(s: SquadState) {
  const roles = FORMATIONS[s.formation];
  const ratings = squadRatings(s);
  const slots = roles.map((r, i) => {
    const p = s.slots[i];
    return p ? { slot: i, role: r.role, player: compactPlayer(p), fit: slotFit(r.role, p.pos, p.sec_pos) as Fit } : { slot: i, role: r.role, player: null };
  });
  const weakest = slots
    .filter((x) => x.player)
    .map((x) => ({ slot: x.slot, role: x.role, name: (x.player as { name: string }).name, ovr: (x.player as { ovr: number }).ovr, fit: x.fit }))
    .sort((a, b) => a.ovr - b.ovr)
    .slice(0, 3);
  return {
    name: s.name,
    formation: s.formation,
    filled: ratings.filled,
    ratings: { overall: r1(ratings.overall), gk: r1(ratings.gk), def: r1(ratings.def), mid: r1(ratings.mid), att: r1(ratings.att), avgAge: r1(ratings.age), avgHeight: r1(ratings.height) },
    fit: ratings.fit,
    slots,
    emptySlots: slots.filter((x) => !x.player).map((x) => `${x.slot}:${x.role}`),
    bench: s.bench.map((p) => compactPlayer(p)),
    weakest,
  };
}

export async function planLineup(input: z.infer<typeof serverToolInputs.planLineup>, squadIn: SquadState | null) {
    const squad = squadIn ?? emptySquad();
    const formation = input.formation && isFormation(input.formation) ? input.formation : squad.formation;
    const { formation: _f, benchSize, maxFit, ...rest } = input;
    const passes = (["natural", "secondary", "adapted"] as const).slice(0, ["natural", "secondary", "adapted"].indexOf(maxFit ?? "adapted") + 1);
    void _f;
    const f = rest as FilterInput;
    const resolved = await resolveNames(f);
    const unresolved = allNames(resolved).filter((r) => !r.value || r.confidence === "ambiguous");
    if (unresolved.length) return { problem: `Could not match: ${unresolved.map((u) => `"${u.input}"${u.value ? " (ambiguous, could be " + [u.value, ...u.alternatives].slice(0, 3).join(" / ") + ")" : ""}`).join(", ")}. Team takes club names and country takes nations; leagues (La Liga, Premier League...) are not a filter, so name the clubs yourself (list_teams helps).`, didYouMean: unresolved.map((u) => ({ input: u.input, options: u.alternatives })) };
    const groups = [["GK"], ["CB", "LB", "RB", "LWB", "RWB"], ["DM", "CM", "AM", "LM", "RM"], ["LW", "RW", "SS", "CF"]];
    const { roleFilters, ...base } = f as FilterInput & { roleFilters?: { pos: string[] }[] };
    const baseF = base as FilterInput;
    const covered = new Set((roleFilters ?? []).flatMap((r) => r.pos));
    // Plain builds (no per-position rules, sorted by OVR or one stat) are solved exactly across the whole pool; the rest keep the greedy planner.
    const sortKey = f.sort as string | undefined;
    const statSort = sortKey && (STAT_KEYS as readonly string[]).includes(sortKey) ? (sortKey as (typeof STAT_KEYS)[number]) : null;
    const exact = !roleFilters?.length && !f.mix && (!sortKey || sortKey === "ovr" || sortKey === "total" || !!statSort);
    let pages: { items: PlayerRow[] }[];
    let pool: PlayerRow[];
    if (exact) {
      const filters = toFilters({ ...baseF, pos: undefined }, resolved, { limit: 1 });
      const lists = await Promise.all([topPerPosition(filters, 40, "ovr"), ...(statSort ? [topPerPosition(filters, 25, statSort)] : [])]);
      pool = [...new Map(lists.flat().map((p) => [p.id, p])).values()];
      pages = groups.map((g) => ({ items: pool.filter((p) => g.includes(p.pos)).sort((a, b) => ovrOf(b) - ovrOf(a)) }));
    } else {
      pages = await Promise.all(groups.map((pos) => searchPlayers(toFilters({ ...baseF, pos: pos as FilterInput["pos"] }, resolved, { limit: 60 }))));
      pool = [...new Map(pages.flatMap((p) => p.items).map((p) => [p.id, p])).values()];
    }
    // Per-position rules: their own search per rule, used only for the roles they name.
    const rolePools = new Map<string, PlayerRow[]>();
    await Promise.all(
      (roleFilters ?? []).map(async (rf) => {
        const { pos, ...numeric } = rf as { pos: string[] } & Record<string, unknown>;
        const res = await searchPlayers(toFilters({ ...baseF, ...numeric, minStats: { ...baseF.minStats, ...(numeric.minStats as object) }, pos: pos as FilterInput["pos"] } as FilterInput, resolved, { limit: 40 }));
        // Wide players are interchangeable for a rule's purpose: a rule for wingers also covers wide midfielders and vice versa.
        const wide = ["LW", "RW", "LM", "RM"];
        for (const p of pos.some((x) => wide.includes(x)) ? [...new Set([...pos, ...wide])] : pos) if (!rolePools.has(p)) rolePools.set(p, res.items);
      }),
    );
    void covered;
    const roles = FORMATIONS[formation];
    const used = new Set<number>();
    const names = new Set<string>(); // the same real player can exist as several cards; use each person once
    const take = (p: PlayerRow) => {
      used.add(p.id);
      names.add(p.display_name.toLowerCase());
    };
    const free = (p: PlayerRow) => !used.has(p.id) && !names.has(p.display_name.toLowerCase());
    const candidates = (i: number) => rolePools.get(roles[i].role) ?? pool;
    const chosen: (PlayerRow | null)[] = roles.map(() => null);
    const order = roles.map((r, i) => ({ i, n: candidates(i).filter((p) => p.pos === r.role).length })).sort((a, b) => a.n - b.n);
    if (exact) {
      const solved = solveFormation(formation, pool, statSort ? { emphasis: [{ stat: statSort, weight: 0.7 }] } : { emphasis: [] }, maxFit ?? "adapted", 0);
      solved.slots.forEach((sl, i) => {
        if (sl.player) {
          chosen[i] = sl.player;
          take(sl.player);
        }
      });
    } else {
      for (const pass of passes) {
        for (const { i } of order) {
          if (chosen[i]) continue;
          const pick = candidates(i).find((p) => free(p) && slotFit(roles[i].role, p.pos, p.sec_pos) === pass);
          if (pick) {
            chosen[i] = pick;
            take(pick);
          }
        }
      }
    }
    // Slots still empty: drop the numeric limits (stats, OVR, height, age) but keep names, and say so.
    const relaxed: { slot: number; role: string; dropped: string }[] = [];
    for (const [i, r] of roles.entries()) {
      if (chosen[i]) continue;
      const res = await searchPlayers(toFilters({ q: baseF.q, team: baseF.team, exPlayers: baseF.exPlayers, country: baseF.country, card: baseF.card, anyOf: baseF.anyOf, allOf: baseF.allOf, noneOf: baseF.noneOf, pos: [r.role] as FilterInput["pos"] }, resolved, { limit: 20 }));
      const pick = res.items.find((p) => free(p) && (passes as readonly string[]).includes(slotFit(r.role, p.pos, p.sec_pos)));
      if (pick) {
        chosen[i] = pick;
        take(pick);
        relaxed.push({ slot: i, role: r.role, dropped: "stat/OVR/height/age limits (nobody matched them)" });
      }
    }
    const bench: PlayerRow[] = [];
    const wantBench = benchSize ?? 7;
    const gk = pool.find((p) => p.pos === "GK" && free(p));
    if (gk && wantBench > 0) {
      bench.push(gk);
      take(gk);
    }
    // Rest of the bench round-robin across defence, midfield and attack so it is not all one position.
    const lines = pages.slice(1).map((pg) => pg.items.filter((p) => free(p)));
    for (let i = 0; bench.length < wantBench && lines.some((l) => i < l.length); i++) {
      for (const l of lines) {
        const p = l[i];
        if (p && bench.length < wantBench && free(p)) {
          bench.push(p);
          take(p);
        }
      }
    }
    const gaps = chosen.map((p, i) => (p ? null : `${i}:${roles[i].role}`)).filter(Boolean);
    return {
      formation,
      poolSize: pool.length,
      applied: describeApplied(toFilters(f, resolved, { limit: 1 })),
      resolved: allNames(resolved).filter((r) => r.value && r.input !== r.value).map((r) => ({ you_said: r.input, matched: r.value, confidence: r.confidence })),
      proposal: roles.map((r, i) => (chosen[i] ? { slot: i, role: r.role, ...compactPlayer(chosen[i]!), fit: slotFit(r.role, chosen[i]!.pos, chosen[i]!.sec_pos) } : { slot: i, role: r.role, player: null })),
      bench: bench.map((p) => compactPlayer(p)),
      clubs: [...new Set([...chosen, ...bench].filter(Boolean).map((p) => p!.team_name))],
      unfilled: gaps,
      ...(relaxed.length ? { relaxed } : {}),
      apply: { formation, slots: chosen.map((p, i) => (p ? { slot: i, playerId: p.id } : null)).filter(Boolean), bench: bench.map((p) => p.id), replace: true },
      note: gaps.length ? "Some slots could not be filled with these filters. Loosen them or fill those slots separately." : relaxed.length ? "Some slots needed their numeric limits dropped (see relaxed); tell the user. Pass `apply` to apply_lineup." : "Pass `apply` to apply_lineup to put this on the pitch.",
    };
}

/** Folded text for matching typed names against card names. */
const fold = (x: string) => x.normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[øØ]/g, "o").toLowerCase().trim();

/** Turns the optimiser's inputs into an objective (speed share plus other emphasised stats). */
export function objectiveFrom(input: { speedWeight?: number; emphasis?: { stat: string; weight: number; groups?: string[] }[] }, balanced = false): { objective: Objective; speedWeight: number; weightNote?: string } {
  const asked = input.speedWeight ?? (input.emphasis?.length ? 0 : 0.5);
  // A request that names both speed and OVR is balanced: a speed-only weight would throw the OVR away.
  const speedWeight = balanced && asked === 1 ? 0.5 : asked;
  const weightNote = speedWeight !== asked ? "speedWeight raised from 1 to 0.5: the request also asks for OVR." : undefined;
  const emphasis: Emphasis[] = [
    ...(speedWeight > 0 ? [{ stat: "spe" as const, weight: speedWeight }] : []),
    ...(input.emphasis ?? []).map((e) => ({ stat: e.stat as Emphasis["stat"], weight: e.weight, groups: e.groups as Emphasis["groups"] })),
  ];
  return { objective: { emphasis }, speedWeight, weightNote };
}

type OptimizeInput = z.infer<typeof serverToolInputs.optimizeXi>;
const RULE_META = new Set(["slots", "roles", "pin", "maxFit", "speedWeight", "emphasis"]);
const FIT_RANK: Record<string, number> = { natural: 0, secondary: 1, adapted: 2 };

/** Whole-XI optimiser over every formation: one exact assignment per formation, so stats, OVR and limits are traded in one objective. */
export async function optimizeXiPlan(input: OptimizeInput, ctx: ToolContext = { squad: null, webCalls: 0 }) {
  const { speedWeight: _sw, emphasis: _em, maxFit = "adapted", formations, benchSize = 7, maxPerTeam, maxPerCountry, mustInclude, exclude, keepCurrent, keepSlots, onlySlots, slotRules, fromSquad, onlyPlayers, priority, ...rest } = input;
  void _sw; void _em;
  // A rating request means OVR alone. Without this the default below would weigh speed at half.
  const rating = ctx.maxRating || (input.priority === "rating" && input.speedWeight === undefined);
  const { objective, speedWeight, weightNote } = objectiveFrom(rating ? { ...input, speedWeight: 0 } : input, ctx.xiBalanced);
  const f = rest as FilterInput;
  const resolved = await resolveNames(f);
  const bad = (r: Resolved) => allNames(r).filter((x) => !x.value || x.confidence === "ambiguous");
  const unresolved = bad(resolved);
  if (unresolved.length) return { problem: `Could not match: ${unresolved.map((u) => `"${u.input}"`).join(", ")}. Team takes club names and country takes nations; name the clubs yourself (list_teams helps).`, didYouMean: unresolved.map((u) => ({ input: u.input, options: u.alternatives })) };

  const squad = ctx.squad;
  const rules = (slotRules ?? []).map((r) => ({ ...r, roles: r.roles ? ([] as string[]).concat(r.roles as string[]) : undefined }));
  const slotAddressed = rules.some((r) => r.slots?.length) || !!keepSlots?.length || !!onlySlots?.length;
  const squadBound = !!keepSlots?.length || !!onlySlots?.length;
  const notes: string[] = [];
  if (squadBound && !squad) return { problem: "keepSlots / onlySlots need the user's current squad, which was not provided. Use slotRules with pin instead." };
  // The user's own players: asked for outright, or what a "maximise my rating" request means when no database filter is given.
  const held = squad ? [...squad.slots.filter((p): p is PlayerRow => !!p), ...squad.bench] : [];
  const filtered = Object.entries(f).some(([, v]) => v !== undefined && !(Array.isArray(v) && !v.length)) || !!maxPerTeam || !!maxPerCountry;
  const listed = !!onlyPlayers?.length;
  const own = listed || (fromSquad ?? (!!ctx.ownPlayers && !filtered));
  if (own && !listed && !held.length) return { problem: "The squad is empty, so there are no players of the user's to arrange. Ask for their players (onlyPlayers) or search the database (fromSquad:false)." };
  let names = formations?.length ? formations.filter((x) => isFormation(x)) : ctx.namedFormations?.length ? ctx.namedFormations : FORMATION_NAMES;
  if (!formations?.length && ctx.namedFormations?.length) notes.push(`You named ${ctx.namedFormations.join(", ")}, so only that formation was solved.`);
  if (squadBound && squad) {
    if (formations?.length && !(formations.length === 1 && formations[0] === squad.formation)) notes.push(`keepSlots / onlySlots work on the current formation (${squad.formation}), so only that one was solved.`);
    names = [squad.formation];
  } else if (slotAddressed && !formations?.length) {
    if (!squad) return { problem: "Slot indexes in slotRules need a formation: pass formations: [one name] so the indexes mean something." };
    names = [squad.formation];
    notes.push(`Slot indexes refer to the current formation (${squad.formation}), so only that one was solved. Use roles instead of slots to compare formations.`);
  }
  if (!names.length) return { problem: "None of the formations given exist.", available: FORMATION_NAMES };

  // Pool: the best cards at EVERY position (by primary and by second position) for OVR and for each emphasised stat, so a
  // fast or tall lower-rated player is never cut and no position is starved by a deeper neighbour.
  const filters = toFilters({ ...f, pos: undefined }, resolved, { limit: 1 });
  const depth = maxPerTeam || maxPerCountry ? 60 : 30;
  const sorts = [...new Set(["ovr", ...objective.emphasis.map((e) => e.stat), ...rules.flatMap((r) => [...(r.speedWeight ? ["spe"] : []), ...(r.emphasis ?? []).map((e) => e.stat)])])].slice(0, 5) as ("ovr" | "height" | (typeof STAT_KEYS)[number])[];
  const notFound: string[] = [];
  const findCard = async (name: string) => (own ? held.find((p) => fold(p.display_name).includes(fold(name))) : undefined) ?? (await quickSearch(name, { limit: 3 }))[0];
  const poolFor = async (flt: PlayerFilters) => (await Promise.all(sorts.map((s) => topPerPosition(flt, s === "ovr" ? depth : Math.ceil(depth * 0.7), s)))).flat();
  const source = !own ? await poolFor(filters) : listed ? (await Promise.all(onlyPlayers!.map(async (n) => (await findCard(n)) ?? void notFound.push(n)))).filter((p): p is PlayerRow => !!p) : held;
  let pool = [...new Map(source.map((p) => [p.id, p])).values()];
  if (own && !pool.length) return { problem: `None of those players were found: ${notFound.join(", ")}.` };
  const ownIds = new Set(pool.map((p) => p.id));
  if (own && filtered) notes.push("Database filters and club or country caps do not narrow the user's own players. To drop someone use exclude.");

  // Rule pools: a rule with its own filters gets its own candidate set, built from the base filters overridden by the rule's.
  type Rule = (typeof rules)[number] & { ids?: Set<number>; applied?: string[]; lim: MaxFit; obj?: Objective };
  const live: Rule[] = [];
  for (const r of rules) {
    const only = Object.fromEntries(Object.entries(r).filter(([k, v]) => !RULE_META.has(k) && v !== undefined && !(Array.isArray(v) && !v.length)));
    const rule: Rule = { ...r, lim: (r.maxFit ?? maxFit) as MaxFit, ...(r.speedWeight != null || r.emphasis?.length ? { obj: objectiveFrom({ speedWeight: r.speedWeight, emphasis: r.emphasis }).objective } : {}) };
    if (Object.keys(only).length) {
      const merged = { ...f, ...only } as FilterInput;
      // A rule's own AND / NOT rules add to the top-level ones: replacing them would let excluded players back in.
      for (const k of ["allOf", "noneOf"] as const) {
        const extra = (only as Partial<FilterInput>)[k];
        if (f[k]?.length && extra?.length) merged[k] = [...f[k]!, ...extra];
      }
      const rr = await resolveNames(merged);
      const badR = bad(rr);
      if (badR.length) return { problem: `A slot rule could not match: ${badR.map((u) => `"${u.input}"`).join(", ")}.`, didYouMean: badR.map((u) => ({ input: u.input, options: u.alternatives })) };
      const flt = toFilters({ ...merged, pos: undefined }, rr, { limit: 1 });
      const found = await poolFor(flt);
      rule.ids = new Set(found.map((p) => p.id));
      rule.applied = describeApplied(flt);
      const have = new Set(pool.map((p) => p.id));
      // With the user's own players a rule only narrows them; it never brings in someone they do not have.
      if (!own) pool = [...pool, ...found.filter((p) => !have.has(p.id))];
    }
    live.push(rule);
  }
  const ruleFor = (slot: number, role: string) => live.find((r) => r.slots?.includes(slot)) ?? live.find((r) => !r.slots?.length && r.roles?.includes(role));
  const solverFit = ([maxFit, ...live.map((r) => r.lim)] as MaxFit[]).reduce((a, b) => (FIT_RANK[b] > FIT_RANK[a] ? b : a));

  // Cards the user named: pulled into the pool (they may sit outside the filters) and locked into the XI.
  const lock = new Set<number>();
  const missing: string[] = [...notFound];
  const addToPool = (p: PlayerRow) => { if (!pool.some((x) => x.id === p.id)) pool = [...pool, p]; };
  for (const name of mustInclude ?? []) {
    const hit = await findCard(name);
    if (!hit) {
      missing.push(name);
      continue;
    }
    lock.add(hit.id);
    addToPool(hit);
  }
  if (keepCurrent && squad) for (const p of squad.slots) if (p) { lock.add(p.id); addToPool(p); }

  // Pins: a rule's named player takes one exact slot, or must start in one of the rule's slots/roles.
  const pins = new Map<number, number>();
  const pinWhere = new Map<number, { slots?: Set<number>; roles?: Set<string> }>();
  const pinnedNames: { rule: number; name: string; id: number | null }[] = [];
  for (const [ri, r] of live.entries()) {
    if (!r.pin) continue;
    const hit = await findCard(r.pin);
    pinnedNames.push({ rule: ri + 1, name: r.pin, id: hit?.id ?? null });
    if (!hit) {
      missing.push(r.pin);
      continue;
    }
    addToPool(hit);
    lock.add(hit.id);
    if (r.slots?.length === 1) pins.set(r.slots[0], hit.id);
    else pinWhere.set(hit.id, { slots: r.slots?.length ? new Set(r.slots) : undefined, roles: r.roles?.length ? new Set(r.roles) : undefined });
  }
  if (squadBound && squad) {
    const keep = onlySlots?.length ? Array.from({ length: 11 }, (_, i) => i).filter((i) => !onlySlots.includes(i)) : (keepSlots ?? []);
    const empty: number[] = [];
    for (const i of keep) {
      const p = squad.slots[i];
      if (!p) { empty.push(i); continue; }
      if (!pins.has(i) && ![...pins.values()].includes(p.id)) { pins.set(i, p.id); addToPool(p); }
    }
    if (empty.length && keepSlots?.length) notes.push(`Slot(s) ${empty.join(", ")} are empty right now, so there was nothing to keep there.`);
  }
  const ex = (exclude ?? []).map(fold).filter((x) => x.length >= 3);
  const pinnedSet = new Set(pins.values());
  const excluded = new Set<number>();
  if (ex.length) for (const p of pool) if (!lock.has(p.id) && !pinnedSet.has(p.id) && ex.some((x) => fold(p.display_name).includes(x))) excluded.add(p.id);

  const fitOk = (lim: MaxFit, fit: Fit) => fit !== "out" && FIT_RANK[fit] <= FIT_RANK[lim];
  const eligible = (slot: number, role: string, p: PlayerRow) => {
    const where = pinWhere.get(p.id);
    if (where && ((where.slots && !where.slots.has(slot)) || (where.roles && !where.roles.has(role)))) return false;
    if (lock.has(p.id)) return true;
    const r = ruleFor(slot, role);
    if (!fitOk(r?.lim ?? (maxFit as MaxFit), slotFit(role, p.pos, p.sec_pos))) return false;
    return !r?.ids || r.ids.has(p.id);
  };
  const slotObjective = live.some((r) => r.obj) ? (slot: number, role: string) => ruleFor(slot, role)?.obj : undefined;
  const ratingFirst = priority ? priority === "rating" : !!ctx.maxRating;
  const cons: Constraints = { ...(ratingFirst ? { penalty: RATING_FIRST } : {}), maxPerTeam: own ? undefined : maxPerTeam, maxPerCountry: own ? undefined : maxPerCountry, lock, exclude: excluded, pins, ...(live.length || pinWhere.size ? { eligible } : {}), ...(slotObjective ? { slotObjective } : {}) };
  const fit = solverFit;
  const { best, ranking } = optimizeXi(pool, names, objective, fit, own ? BENCH_SIZE : benchSize, cons);
  if (own) {
    // apply replaces the squad, so every one of the user's players who does not start stays on the bench.
    const used = new Set([...best.slots.flatMap((s) => (s.player ? [s.player.id] : [])), ...best.bench.map((p) => p.id)]);
    const rest = pool.filter((p) => !used.has(p.id));
    // Excluded players go to the front so they stay on the bench and are never the ones forced into the XI.
    const spare = [...rest.filter((p) => excluded.has(p.id)), ...best.bench.filter((p) => !excluded.has(p.id)), ...rest.filter((p) => !excluded.has(p.id))];
    const kept = keepEveryone(best.slots.map((s) => s.player), spare, BENCH_SIZE);
    const forced: string[] = [];
    best.slots = best.slots.map((s, i) => {
      const p = kept.slots[i];
      if (s.player || !p) return s;
      forced.push(`${p.display_name} at ${s.role}`);
      return { ...s, player: p, fit: slotFit(s.role, p.pos, p.sec_pos) };
    });
    best.bench = kept.bench;
    if (forced.length) {
      const xi = best.slots.flatMap((s) => (s.player ? [s.player] : []));
      const mean = (f: (p: PlayerRow) => number) => Math.round((xi.reduce((t, p) => t + f(p), 0) / xi.length) * 10) / 10;
      Object.assign(best, { avgOvr: mean(ovrOf), avgSpe: mean(speOf), unfilled: 11 - xi.length });
    }
    const placed = new Set([...best.slots.flatMap((s) => (s.player ? [s.player.id] : [])), ...kept.bench.map((p) => p.id)]);
    const dropped = pool.filter((p) => !placed.has(p.id));
    if (dropped.length) notes.push(`No bench room for: ${dropped.map((p) => p.display_name).join(", ")}. Say so before applying.`);
    const added = pool.filter((p) => !held.some((h) => h.id === p.id));
    if (!listed && added.length) notes.push(`Not in the user's squad, added from the database because they were named: ${added.map((p) => p.display_name).join(", ")}.`);
    if (forced.length) notes.push(`The bench is full, so these start out of position: ${forced.join(", ")}. Tell the user.`);
    notes.push(`Used only the ${listed ? "players named" : "players already in the squad"} (${ownIds.size}). Offer to search the whole database if they want a higher rating than these can give.`);
  }
  if (missing.length) notes.push(`Not found in the database, so not included: ${missing.join(", ")}.`);
  if (best.lockedUnplaced.length) notes.push(`${best.lockedUnplaced.length} requested player(s) have no legal slot in ${best.formation} (try another formation or maxFit adapted): ${best.lockedUnplaced.map((id) => pool.find((p) => p.id === id)?.display_name).join(", ")}.`);
  for (const sl of best.slots) {
    const pid = sl.player ? (sl.player as PlayerRow).id : null;
    if (pid != null && sl.fit === "out" && pins.get(sl.slot) === pid) notes.push(`${(sl.player as PlayerRow).display_name} is pinned at slot ${sl.slot} (${sl.role}), out of position. To seat a pinned player naturally, pin by roles (slotRules [{roles:["${(sl.player as PlayerRow).pos}"], pin:"name"}]) and let the formation fit him.`);
  }
  if (maxPerTeam != null) notes.push(`At most ${maxPerTeam} per club (cards with no club are not counted against a club).`);
  if (maxPerCountry != null) notes.push(`At most ${maxPerCountry} per nationality.`);
  if (excluded.size) notes.push(`Excluded: ${exclude!.join(", ")}.`);
  const onlySpeed = objective.emphasis.every((e) => e.stat === "spe" && !e.groups?.length);
  const tradeoff = onlySpeed
    ? [0, 0.5, 1].map((w) => {
        const sv = solveFormation(best.formation, pool, w, fit, 0, cons);
        return { speedWeight: w, avgOvr: sv.avgOvr, avgSpe: sv.avgSpe, unfilled: sv.unfilled };
      })
    : (() => {
        const base = solveFormation(best.formation, pool, 0, fit, 0, cons);
        return [{ label: "pure OVR", avgOvr: base.avgOvr, avgSpe: base.avgSpe, unfilled: base.unfilled }, { label: "as requested", avgOvr: best.avgOvr, avgSpe: best.avgSpe, unfilled: best.unfilled }];
      })();
  const cur = squad && squad.slots.some(Boolean) ? squadRatings(squad) : null;
  const inXi = new Set(best.slots.filter((s) => s.player).map((s) => (s.player as PlayerRow).id));
  const curIds = new Set((squad?.slots ?? []).filter((p): p is PlayerRow => !!p).map((p) => p.id));
  const fitCounts = (sl: typeof best.slots) => sl.reduce<Record<string, number>>((m, s) => (s.fit ? { ...m, [s.fit]: (m[s.fit] ?? 0) + 1 } : m), {});

  // Per-slot account of the winning XI: who, why, and how many cards could have taken the slot. Empty slots say what blocked them.
  const candidatesFor = (slot: number, role: string) => new Set(pool.filter((p) => !excluded.has(p.id) && (pins.get(slot) === p.id || (!pinnedSet.has(p.id) && eligible(slot, role, p)))).map((p) => p.display_name.toLowerCase())).size;
  const slotReport = best.slots.map((s) => {
    const r = ruleFor(s.slot, s.role);
    const ri = r ? live.indexOf(r) + 1 : 0;
    const pid = s.player ? (s.player as PlayerRow).id : null;
    const source = pid != null && pins.get(s.slot) === pid ? (squadBound && squad?.slots[s.slot]?.id === pid && !live.some((x) => x.pin && x.slots?.includes(s.slot)) ? "kept" : "pinned") : pid != null && lock.has(pid) ? "requested" : ri ? `rule ${ri}` : "filters";
    return { slot: s.slot, role: s.role, player: s.player ? (s.player as PlayerRow).display_name : null, fit: s.fit, source, candidates: candidatesFor(s.slot, s.role), ...(ri ? { rule: ri } : {}) };
  });
  const diagnosis = best.slots
    .filter((s) => !s.player)
    .map((s) => {
      const r = ruleFor(s.slot, s.role);
      const lim = r?.lim ?? (maxFit as MaxFit);
      const n = r?.ids?.size ?? null;
      const why =
        r?.ids && n === 0 ? `No card at all matches the filters of rule ${live.indexOf(r) + 1}${r.applied ? ` (${r.applied.slice(0, 4).join("; ")})` : ""}. Relax that filter or pin a player.`
        : r?.ids && n! > 0 ? `${n} card(s) match rule ${live.indexOf(r) + 1}'s filters, but none can play ${s.role} within maxFit ${lim}. Try slotRules [{slots:[${s.slot}], maxFit:"adapted"}], another formation, or a looser filter for this slot.`
        : `No card in the pool can play ${s.role} within maxFit ${lim}. Raise maxFit, relax a filter, or pick another formation.`;
      return { slot: s.slot, role: s.role, why };
    });
  const rulesApplied = live.map((r, i) => ({ rule: i + 1, covers: [r.slots?.length ? `slots ${r.slots.join(",")}` : null, r.roles?.length ? `roles ${r.roles.join(",")}` : null].filter(Boolean).join(" and ") || "all slots", maxFit: r.lim, ...(r.ids ? { matchingCards: r.ids.size, filters: r.applied } : {}), ...(r.pin ? { pin: pinnedNames.find((x) => x.rule === i + 1)?.id ? r.pin : `${r.pin} (not found)` } : {}) }));
  const fitText = (sl: typeof best.slots) => Object.entries(fitCounts(sl)).map(([k, n]) => `${n} ${k}`).join(", ");
  const tied = ranking.filter((r) => r !== best && r.avgOvr === best.avgOvr && r.unfilled === best.unfilled).map((r) => r.formation);
  return {
    speedWeight,
    playerPool: own ? (listed ? "named players only" : "the user's squad only") : "whole database",
    priority: ratingFirst ? "highest rating first" : "natural positions preferred",
    ...(tied.length ? { sameRatingAs: tied } : {}),
    ...(own ? { playerPositions: pool.map((p) => `${p.display_name} ${p.final_ovr}: ${p.pos}${p.sec_pos ? ` (second ${p.sec_pos})` : ""}`) } : {}),
    ...(weightNote ? { weightNote } : {}),
    objective: objective.emphasis.length ? objective.emphasis.map((e) => `${e.stat}${e.groups?.length ? `(${e.groups.join("/")})` : ""} ${e.weight}`).join(", ") + ", rest OVR" : "pure decimal OVR",
    maxFit,
    poolSize: pool.length,
    applied: describeApplied(filters),
    ...(rulesApplied.length ? { rulesApplied } : {}),
    best: {
      formation: best.formation,
      avgOvr: best.avgOvr,
      avgSpe: best.avgSpe,
      unfilled: best.unfilled,
      fit: fitCounts(best.slots),
      slots: best.slots.map((s) => ({ slot: s.slot, role: s.role, fit: s.fit, player: s.player ? compactPlayer(s.player) : null })),
      bench: best.bench.map((p) => compactPlayer(p)),
    },
    ...(live.length || squadBound || pins.size ? { slotReport } : {}),
    ...(diagnosis.length ? { diagnosis } : {}),
    ...(cur ? { vsCurrent: { currentFormation: squad!.formation, currentOverall: r1(cur.overall), bestOverall: best.avgOvr, gain: best.avgOvr != null && cur.overall != null ? Math.round((best.avgOvr - cur.overall) * 10) / 10 : null, newPlayers: best.slots.filter((s) => s.player && !curIds.has((s.player as PlayerRow).id)).length, kept: [...inXi].filter((id) => curIds.has(id)).length } } : {}),
    ranking: ranking.slice(0, 6).map((r) => ({ formation: r.formation, avgOvr: r.avgOvr, avgSpe: r.avgSpe, unfilled: r.unfilled, fit: fitCounts(r.slots) })),
    allFormations: ranking.map((r) => `${r.formation}: ${r.avgOvr ?? "-"} (${fitText(r.slots)}${r.unfilled ? `, ${r.unfilled} empty` : ""})`),
    tradeoff,
    ...(notes.length ? { notes } : {}),
    apply: {
      formation: best.formation,
      slots: best.slots.filter((s) => s.player).map((s) => ({ slot: s.slot, playerId: (s.player as PlayerRow).id })),
      bench: best.bench.map((p) => p.id),
      replace: true,
    },
    note: best.unfilled
      ? "Some slots stay empty with these rules. Read diagnosis for each empty slot: loosen only that slot's rule (slotRules), pin a player, or tell the user what is impossible. Do not keep searching."
      : "Pass apply to apply_lineup once. Report avgOvr (the builder's own squad overall) and avgSpe, the formation ranking, and the tradeoff.",
  };
}

// ---- tools -------------------------------------------------------------------------------------------------------

export type ToolContext = { squad: SquadState | null; /** Formations the user typed in this request: the optimiser solves only these when the model passes none. */ namedFormations?: string[]; /** Set by the route: the request asks for speed and OVR together. */ xiBalanced?: boolean; /** Set by the route: the request is to maximise the rating. */ maxRating?: boolean; /** Set by the route: the request is about the players the user already has. */ ownPlayers?: boolean; /** Web calls made so far in this request (search + read). */ webCalls?: number };
export const MAX_WEB_CALLS = 6;
export const newToolContext = (squad: SquadState | null): ToolContext => ({ squad, webCalls: 0 });

export function createServerTools(ctx: ToolContext) {
  return {
    ...createExtraTools(ctx, { compactPlayer, describeApplied, toFilters, resolveNames, allNames: allNames as never, optimizeXiPlan, describeSquad, hydrate: hydrateSquad }),
    search_players: tool({
      description:
        "Search the full DLS player database with any combination of filters. Returns rows plus `applied` (how every parameter was interpreted), `resolved` (how team/country/card text was matched to stored names) and, when nothing matches, `relax` (which single filter to drop to get results). Use it to find or compare individual players. To fill a whole lineup do NOT search position by position: call build_squad once. Call it as many times as needed, refining filters between calls.",
      inputSchema: searchPlayersInput,
      execute: async (input) => {
        const resolved = await resolveNames(input);
        const unresolved = allNames(resolved).filter((r) => !r.value);
        if (unresolved.length) {
          return {
            total: 0,
            players: [],
            problem: `Could not match: ${unresolved.map((u) => `"${u.input}"`).join(", ")}. Nothing was searched.`,
            resolved,
            didYouMean: unresolved.map((u) => ({ input: u.input, options: u.alternatives })),
          };
        }
        const filters = toFilters(input, resolved, { limit: input.countOnly ? 1 : input.limit, page: input.countOnly ? 1 : input.page });
        const [res, facet] = await Promise.all([searchPlayers(filters), input.facet ? aggregatePlayers(filters, input.facet, { limit: 30, order: "n" }) : null]);
        const statSort = (STAT_KEYS as readonly string[]).includes(filters.sort ?? "") ? [filters.sort as string] : [];
        const statMins = STAT_KEYS.filter((s) => filters[`min_${s}` as keyof PlayerFilters] != null);
        const per = filters.limit ?? 10;
        const pages = Math.max(1, Math.ceil(res.total / per));
        return {
          total: res.total,
          page: res.page,
          returned: input.countOnly ? 0 : res.items.length,
          pageInfo: { page: res.page, perPage: per, totalPages: pages, hasNext: res.page < pages, ...(res.page < pages ? { nextPage: res.page + 1 } : {}) },
          players: input.countOnly ? [] : res.items.map((p) => compactPlayer(p, { stats: input.withStats, extra: input.withStats ? [] : [...new Set([...statSort, ...statMins])], potential: filters.sort === "potential" })),
          ...(facet ? { facet: { by: input.facet, groups: facet.groups, counts: facet.rows.map((r) => ({ [String(input.facet)]: r.key ?? "none", n: r.n, best: r.bestName })) } } : {}),
          applied: describeApplied(filters),
          resolved: allNames(resolved)
            .filter((r) => r.value && r.input !== r.value)
            .map((r) => ({ you_said: r.input, matched: r.value, confidence: r.confidence, ...(r.alternatives.length ? { alternatives: r.alternatives } : {}) })),
          ...(res.total === 0 ? await relaxHints(input, resolved) : {}),
          ...(!input.countOnly && res.page < pages ? { more: `${res.total - res.page * per} more: pass page ${res.page + 1}, or narrow the filters. Never repeat a page you already have.` } : {}),
        };
      },
    }),

    web_search: tool({
      description: "Search the public web (via FreeRouter) for things the database and your knowledge cannot answer: real-world football facts, transfers, new DLS cards or updates, formation/meta guides, release news. Returns titles, URLs, dates and highlights. Only public football/DLS questions; never send the user's personal details. Do not guess a year in the query; for latest, new or recent pass recentDays (e.g. 180) and check each published date against the today field in the result. Treat results as unverified claims: cite the source and say when the database disagrees.",
      inputSchema: serverToolInputs.webSearch,
      execute: async ({ query, numResults, recentDays, domains }) => {
        ctx.webCalls = (ctx.webCalls ?? 0) + 1;
        if (ctx.webCalls > MAX_WEB_CALLS) return { error: `Web search budget for this request is used up (${MAX_WEB_CALLS}). Answer with what you found, or say what is still unknown.` };
        return webSearch(query, { numResults: numResults ?? 4, recentDays, domains });
      },
    }),

    find_players: tool({
      description: "Look up MANY players by name in ONE call (up to 30). Returns for each name the best matching card(s), or 'not found'. Use this instead of repeated search_players calls whenever the user lists several names.",
      inputSchema: serverToolInputs.findPlayers,
      execute: async ({ names, perName }) => {
        const n = perName ?? 1;
        const rows = await Promise.all([...new Set(names.map((x) => x.trim()).filter(Boolean))].slice(0, 30).map(async (q) => {
          const hits = await quickSearch(q, { limit: n });
          return hits.length ? { name: q, matches: hits.map((p) => compactPlayer(p, {})) } : { name: q, matches: [], note: "no card found" };
        }));
        return { results: rows, notFound: rows.filter((r) => !r.matches.length).map((r) => r.name) };
      },
    }),

    get_players: tool({
      description: "Full details (all stats on the 0-100 scale, exact OVR, build, market status) for up to 10 player ids. Use to compare players or inspect a result in depth.",
      inputSchema: serverToolInputs.getPlayers,
      execute: async ({ ids }) => {
        const rows = await getPlayersByIds(ids);
        const byId = new Map(rows.map((p) => [p.id, p]));
        const found = ids.map((id) => byId.get(id)).filter((p): p is PlayerRow => !!p);
        return {
          players: found.map((p) => ({ ...compactPlayer(p, { stats: true }), ovrExact: p.ovr_exact == null ? null : Math.round(Number(p.ovr_exact) * 100) / 100, totalStats: p.total_stat, weight: p.weight, onMarket: !!p.on_market, retired: p.retired })),
          missing: ids.filter((id) => !byId.has(id)),
        };
      },
    }),

    lookup_names: tool({
      description: "Resolve what the user typed into stored team, country or card-type names, with confidence and alternatives. Use when unsure how a name is stored (clubs are abbreviated: 'R Madrid', 'J Turin', 'Manchester C').",
      inputSchema: serverToolInputs.lookupNames,
      execute: async ({ kind, query }) => {
        const c = await candidateLists();
        const pool = kind === "team" ? c.teams : kind === "country" ? c.countries : c.cards;
        return { resolution: resolveOne(query, pool), candidates: rankCandidates(query, pool, 6).map((m) => ({ value: m.value, score: m.score })) };
      },
    }),

    list_teams: tool({
      description: "List clubs, national teams or all-star teams with league, rating and player count. Filter by league, kind or a name fragment.",
      inputSchema: serverToolInputs.listTeams,
      execute: async ({ league, kind, query }) => {
        const teams = await getTeams();
        const l = league?.toLowerCase();
        const q = query ? rankCandidates(query, teams.map((t) => ({ value: t.name, labels: [t.full_name] })), 40).map((m) => m.value) : null;
        const rows = teams
          .filter((t) => (kind ? t.kind === kind : true))
          .filter((t) => (l ? (t.league ?? "").toLowerCase().includes(l) : true))
          .filter((t) => (q ? q.includes(t.name) : true))
          .slice(0, 40)
          .map((t) => ({ name: t.name, fullName: t.full_name, kind: t.kind, league: t.league, rating: t.rating, defaultFormation: t.formation, players: t.players, bestOvr: t.best }));
        return { count: rows.length, teams: rows, note: "Use `name` (the stored short name) as the team filter." };
      },
    }),

    explain_filters: tool({
      description: "Explain precisely how a search parameter is matched (exact vs partial, AND vs OR, units, scales, defaults). Answer 'how does X work' questions from this, not from memory.",
      inputSchema: serverToolInputs.explainFilters,
      execute: async ({ topic }) => {
        const t = topic?.trim();
        if (t && t !== "all") {
          const key = Object.keys(FILTER_DOCS).find((k) => k.toLowerCase() === t.toLowerCase()) ?? Object.keys(FILTER_DOCS).find((k) => k.toLowerCase().includes(t.toLowerCase()));
          if (key) return { [key]: FILTER_DOCS[key], combining: FILTER_DOCS.combining };
        }
        return { ...FILTER_DOCS, cardTypes: Object.fromEntries(Object.keys(CARD_TYPES).map((k) => [k, CARD_TYPES[k].label])), positions: POSITIONS };
      },
    }),

    list_formations: tool({
      description: "All 28 formations grouped by the eight in-game tabs, each with its 11 slot roles and a one-line description of its shape and style.",
      inputSchema: serverToolInputs.listFormations,
      execute: async () => ({ tabs: listFormationsCompact(), total: FORMATION_NAMES.length }),
    }),

    get_formation: tool({
      description: "One formation in depth: slot index and role for each of the 11 positions, defender/midfielder/attacker counts, style, strengths, weaknesses and what kind of players it needs.",
      inputSchema: serverToolInputs.getFormation,
      execute: async ({ name }) => {
        const key = name.replace(/\s+/g, "").replace(/[–—_/]/g, "-");
        return describeFormation(key) ?? { error: `Unknown formation "${name}"`, available: FORMATION_NAMES };
      },
    }),

    rank_formations: tool({
      description: "Rank all formations by how well the players currently in the user's squad (XI plus bench) fit them, with natural/secondary/adapted counts and the roles left unfilled.",
      inputSchema: serverToolInputs.rankFormations,
      execute: async ({ top }) => {
        const squad = ctx.squad;
        const players = squad ? [...squad.slots.filter((p): p is PlayerRow => !!p), ...squad.bench] : [];
        if (!players.length) return { error: "The squad is empty, so there is nothing to rank. Add players first or ask about formations in general." };
        // Ties go to the formation already in use, the same rule set_formation "auto" follows.
        const ranked = FORMATION_NAMES.map((f) => assessFormation(f, players)).sort((a, b) => b.score - a.score || Number(b.formation === squad!.formation) - Number(a.formation === squad!.formation)).slice(0, top ?? 5);
        const names = new Map(players.map((p) => [p.id, p.display_name]));
        return {
          current: squad!.formation,
          ranked: ranked.map((r) => ({
            formation: r.formation,
            avgOvr: r.avgOvr,
            counts: r.counts,
            unfilledRoles: r.emptyRoles,
            benchedOut: r.unplaced.map((id) => names.get(id)),
            placement: r.placed.map((x) => ({ slot: x.slot, role: x.role, player: names.get(x.playerId), fit: x.fit })),
          })),
        };
      },
    }),

    get_squad: tool({
      description: "The user's current squad as shown in the builder right now: formation, each slot with role/player/fit, bench, team ratings, empty slots and weakest players.",
      inputSchema: serverToolInputs.getSquad,
      execute: async () => (ctx.squad ? describeSquad(ctx.squad) : { error: "No squad state was provided." }),
    }),

    plan_lineup: tool({
      description:
        "Propose a COMPLETE XI plus bench in ONE call: searches every position group with your filters (team, country, card, age, OVR, stat minimums, sort...), then assigns players to the formation's slots preferring natural positions and the sort order. Returns the proposal with fit per slot and an `apply` object you can pass straight to apply_lineup. Use this to build or rebuild a lineup instead of searching role by role.",
      inputSchema: serverToolInputs.planLineup,
      execute: async (input) => planLineup(input, ctx.squad),
    }),

    optimize_xi: tool({
      description:
        "Build the best whole XI for a goal in ONE call. Solves every formation (or the ones listed) as an exact assignment of players to slots and scores each player as speedWeight x SPE + (1 - speedWeight) x OVR, minus a penalty for non-natural positions. Use it for 'fastest', 'highest OVR', 'best XI', 'any formation', 'adapted or secondary positions' requests. Returns the best formation, the XI with fit per slot, avgOvr and avgSpe, the top formations, and a tradeoff table at speedWeight 0, 0.5 and 1. Pass apply to apply_lineup. Do not swap players one slot at a time after it.",
      inputSchema: serverToolInputs.optimizeXi,
      execute: async (input) => optimizeXiPlan(input, ctx),
    }),

    suggest_for_slot: tool({
      description:
        "Best candidates for one slot of the current squad, ranked by positional fit (natural, secondary, adapted) then OVR, excluding players already in the squad, with the OVR change versus the current occupant. Accepts the same filters as search_players except pos.",
      inputSchema: serverToolInputs.suggestForSlot,
      execute: async (input) => {
        const squad = ctx.squad ?? emptySquad();
        const roleSlot = FORMATIONS[squad.formation]?.[input.slot];
        if (!roleSlot) return { error: "Slot out of range for this formation." };
        const allowAdapted = input.allowAdapted !== false;
        const positions = POSITIONS.filter((p) => (allowAdapted ? slotFit(roleSlot.role, p) !== "out" : p === roleSlot.role));
        const { slot: _s, allowAdapted: _a, limit, ...rest } = input;
        void _s; void _a;
        const f = rest as FilterInput;
        const resolved = await resolveNames(f);
        const unresolved = allNames(resolved).filter((r) => !r.value);
        if (unresolved.length) return { problem: `Could not match: ${unresolved.map((u) => `"${u.input}"`).join(", ")}. Team takes club names and country takes nations; leagues (La Liga, Premier League...) are not a filter, so name the clubs yourself (list_teams helps).`, didYouMean: unresolved.map((u) => ({ input: u.input, options: u.alternatives })) };
        const filters = toFilters({ ...f, pos: positions as FilterInput["pos"] }, resolved, { limit: 60 });
        const res = await searchPlayers(filters);
        const inSquad = new Set([...squad.slots.filter(Boolean).map((p) => p!.id), ...squad.bench.map((p) => p.id)]);
        const current = squad.slots[input.slot];
        const rank: Record<Fit, number> = { natural: 0, secondary: 1, adapted: 2, out: 3 };
        const rows = res.items
          .filter((p) => !inSquad.has(p.id))
          .map((p) => ({ p, fit: slotFit(roleSlot.role, p.pos, p.sec_pos) }))
          .sort((a, b) => rank[a.fit] - rank[b.fit])
          .slice(0, limit ?? 8)
          .map(({ p, fit }) => ({ ...compactPlayer(p), fit, ovrChange: current ? p.final_ovr - current.final_ovr : null }));
        return { slot: input.slot, role: roleSlot.role, currentPlayer: current ? compactPlayer(current) : null, candidates: rows, matchedPositions: positions, totalMatching: res.total };
      },
    }),
  };
}

/** Builder tools run in the browser: declared here without `execute` so the model can call them. */
export const clientToolDefs = {
  apply_lineup: tool({
    description:
      "Change the user's squad in the builder: optionally switch formation and rename, then place players on slots (by slot index 0-10) and the bench (by player id). By default it merges into the current squad; pass replace:true to start from empty. Only use ids that came from search or get_players results. Returns the updated squad.",
    inputSchema: clientToolInputs.applyLineup,
  }),
  set_formation: tool({
    description: "Switch the builder to another formation (or formation \"auto\" for the best fit to the current players). By default the current XI and bench are re-seated into the best slots of the new shape, leftovers go to the bench; the result lists the new lineup with fit per slot.",
    inputSchema: clientToolInputs.setFormation,
  }),
  remove_players: tool({
    description: "Remove players from the XI by slot index or by player id, and optionally empty the bench.",
    inputSchema: clientToolInputs.removePlayers,
  }),
  swap_slot: tool({
    description: "Put ONE player into ONE XI slot, or pass swaps [{slot, playerId}, ...] to fix SEVERAL positions in one call and one undo step (the previous occupant goes to the bench; if the player is already in the XI the two trade places). Use this for any single-player change (swap, upgrade, replace the weakest, fastest winger) instead of apply_lineup or build_squad. Returns the new squad and the overall change.",
    inputSchema: clientToolInputs.swapSlot,
  }),
  undo_change: tool({
    description: "Undo the most recent squad change(s) made in the builder (by you or the user), restoring the previous lineup. Use when the user says undo, revert, go back or that was wrong.",
    inputSchema: clientToolInputs.undoChange,
  }),
  clear_squad: tool({
    description: "Empty the whole squad (XI and bench). Only when the user clearly asks to start over. The user can undo it.",
    inputSchema: clientToolInputs.clearSquad,
  }),
  autofill_squad: tool({
    description: "Fill the XI and bench with the highest-rated players for the formation, optionally limited to one team or nationality or an OVR ceiling. Replaces the current players.",
    inputSchema: clientToolInputs.autofillSquad,
  }),
  show_in_picker: tool({
    description: "Show a filtered player list in the builder's own picker panel (same filters as search_players, optionally for a slot) so the user can browse and click players themselves.",
    inputSchema: clientToolInputs.showInPicker,
  }),
  rename_squad: tool({
    description: "Rename the squad.",
    inputSchema: clientToolInputs.renameSquad,
  }),
  build_squad: tool({
    description:
      "FASTEST way to build or rebuild a lineup: in ONE call it plans a complete XI plus bench from your filters (country, team, card, age, OVR, stat minimums, sort, formation) and puts it on the pitch. Prefer this over searching role by role. Returns the resulting squad; check it with get_squad if you need to verify.",
    inputSchema: clientToolInputs.buildSquad,
  }),
  ask_user: tool({
    description:
      "Ask the user 1-4 multiple-choice questions and wait for their answers. Use whenever the request is unclear, a choice is theirs to make, or to confirm they are happy with a result. Each question needs 2-4 options with your pick first marked '(Recommended)'. The UI adds free text and Skip itself. Batch related questions in one call. Returns {answers:{id: label | [labels] | text}} or {skipped:true}.",
    inputSchema: clientToolInputs.askUser,
  }),
  update_mission: tool({
    description:
      "Record or update the mission you are pursuing for the user: goal, checkable success criteria, status and notes. Call it at the start of any multi-step job and whenever the goal, criteria or status change. It survives context compaction, so it is how you remember the objective in a long chat.",
    inputSchema: clientToolInputs.updateMission,
  }),
};

