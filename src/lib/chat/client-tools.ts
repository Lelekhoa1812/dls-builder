import type { z } from "zod";
import { FORMATIONS, FORMATION_NAMES, slotFit, isFormation } from "@/lib/dls/formations";
import { assessFormation, keepEveryone } from "./formation-info";
import { BENCH_SIZE, emptySquad, squadRatings, type SquadState } from "@/lib/dls/squad";
import type { PlayerRow } from "@/lib/dls/types";
import { age } from "@/lib/utils";
import { clientToolInputs, type SquadSnapshot } from "./schemas";
import { loadMission, saveMission } from "./mission";

/** What the chat needs from the squad builder. The builder implements this against its own state. */
export type PickerState = { fp: Record<string, string>; q: string; pos?: string };

export type BuilderController = {
  getSquad(): SquadState;
  /** Replace the squad. Pushes an undo step labelled for the chat's Undo button. */
  setSquad(next: SquadState, label: string): void;
  /** Show a filtered list in the player picker. `fp` uses the picker's own parameter names. `keepTarget` sets only the filters, not the open slot or sheet. */
  showInPicker(opts: { fp: Record<string, string>; q?: string; pos?: string; slot?: number; keepTarget?: boolean }): void;
  /** The picker's current filters, so a rewind can put them back. Optional: a controller without a picker can leave these out. */
  getPicker?(): PickerState;
  setPicker?(state: PickerState): void;
  undo(): string | null;
  undoLabel(): string | null;
  undoDepth(): number;
  /** Calls back after any change, by hand or by the assistant, so an Undo button never shows a stale label. Returns the unsubscribe. */
  onHistory?(cb: () => void): () => void;
};

export const CLIENT_TOOL_NAMES = ["apply_lineup", "set_formation", "remove_players", "clear_squad", "autofill_squad", "show_in_picker", "rename_squad", "undo_change", "swap_slot", "update_mission", "build_squad"] as const;
export type ClientToolName = (typeof CLIENT_TOOL_NAMES)[number];
export const isClientTool = (n: string): n is ClientToolName => (CLIENT_TOOL_NAMES as readonly string[]).includes(n);

/** The filter fields the picker understands (the same fields search_players and suggest_for_slot take). */
export type PickerFilters = Omit<z.infer<typeof clientToolInputs.showInPicker>, "slot" | "reset">;

/** Maps filters to the picker's own parameters, resolving team, country and card names against the stored values. */
export async function pickerParams(input: PickerFilters): Promise<{ fp: Record<string, string>; pos?: string; unresolved: string[] }> {
  const res = await resolveStored({ team: input.team, country: input.country, card: input.card });
  const fp: Record<string, string> = {};
  const vals = (xs: { value: string | null }[]) => xs.map((x) => x.value).filter((v): v is string => !!v);
  if (vals(res.team).length) fp.team = vals(res.team).join(",");
  if (vals(res.country).length) fp.country = vals(res.country).join(",");
  if (vals(res.card).length) fp.card = vals(res.card).join(",");
  const unresolved = [...(input.team ?? []).filter((_, i) => !res.team[i]?.value), ...(input.country ?? []).filter((_, i) => !res.country[i]?.value), ...(input.card ?? []).filter((_, i) => !res.card[i]?.value)];
  for (const k of ["foot", "ovrMin", "ovrMax", "heightMin", "heightMax", "ageMin", "ageMax", "birthYearMin", "birthYearMax", "sort", "dir"] as const) if (input[k] !== undefined) fp[k] = String(input[k]);
  for (const k of ["market", "special", "retired", "exPlayers"] as const) if (input[k] !== undefined) fp[k] = input[k] ? "1" : "0";
  for (const k of ["secPos", "canPlay", "adaptable"] as const) if (input[k]?.length) fp[k] = input[k]!.join(",");
  for (const [s, v] of Object.entries(input.minStats ?? {})) if (typeof v === "number" && v > 0) fp[`min_${s}`] = String(v);
  return { fp, pos: input.pos?.[0], unresolved };
}

/** Filters the assistant can search by that the picker has no control for. Mirroring such a search would show a list that does not match. */
const PICKER_CANNOT_SHOW = ["nameStarts", "nameEnds", "firstStarts", "lastStarts", "nameNot", "nameLenMin", "nameLenMax", "weightMin", "weightMax", "jersey", "birthMonth", "hasSecPos", "maxStats", "mix", "retiredOnly", "notTeam", "notCountry", "notCard", "onePerPlayer", "emphasis", "maxPerTeam", "maxPerCountry", "mustInclude", "exclude", "keepCurrent", "slotRules", "keepSlots", "onlySlots", "countOnly", "facet", "allOf", "anyOf", "noneOf"] as const;
export const pickerCannotShow = (input: object) => PICKER_CANNOT_SHOW.some((k) => (input as Record<string, unknown>)[k] !== undefined);

/** Keeps the picker in step with a search the assistant ran on the server, so the UI shows the same filters. */
export async function mirrorSearchToPicker(input: PickerFilters, c: BuilderController, slot?: number): Promise<void> {
  // A search the picker cannot express is left out: the picker keeps the last list it can show, and the chat carries the results.
  if (pickerCannotShow(input)) return;
  // If the name lookup fails, still apply the filters that need no lookup, so the picker never keeps a stale set.
  let p: Awaited<ReturnType<typeof pickerParams>>;
  try {
    p = await pickerParams(input);
  } catch {
    p = await pickerParams({ ...input, team: undefined, country: undefined, card: undefined });
  }
  // The picker holds one position and only known names. Showing part of the search would look like all of it, so leave it alone.
  if ((slot === undefined && (input.pos?.length ?? 0) > 1) || p.unresolved.length) return;
  c.showInPicker({ fp: p.fp, q: input.q, pos: slot === undefined ? p.pos : undefined, slot, keepTarget: true });
}

/**
 * Runs tasks one after another, in the order they were queued, even when their awaits finish out of order.
 * The picker mirror awaits a name lookup, so without this a slow earlier search could land after a later one.
 */
export function serialQueue(): <T>(task: () => Promise<T>) => Promise<T> {
  let tail: Promise<unknown> = Promise.resolve();
  return <T,>(task: () => Promise<T>) => {
    const run = tail.then(task, task);
    tail = run.catch(() => undefined);
    return run;
  };
}

export function snapshotSquad(s: SquadState): SquadSnapshot {
  return { name: s.name, formation: s.formation, slots: s.slots.map((p) => p?.id ?? null), bench: s.bench.map((p) => p.id) };
}

const r1 = (n: number | null) => (n == null ? null : Math.round(n * 10) / 10);

/** Compact result returned to the model after a builder change, so it can verify what actually happened. */
export function summarise(s: SquadState) {
  const roles = FORMATIONS[s.formation];
  const rt = squadRatings(s);
  return {
    name: s.name,
    formation: s.formation,
    filled: rt.filled,
    slots: roles.map((r, i) => {
      const p = s.slots[i];
      return p ? `${i}:${r.role}=${p.display_name} (${p.pos}, ${p.final_ovr}, ${p.team_name}, ${p.country}, born ${p.birth_year ?? "?"} (age ${age(p) ?? "?"}), ${p.on_market ? "on market" : "not on market"}, ${slotFit(r.role, p.pos, p.sec_pos)})` : `${i}:${r.role}=empty`;
    }),
    bench: s.bench.map((p) => `${p.display_name} (${p.pos}, ${p.final_ovr}, ${p.team_name}, ${p.country}, born ${p.birth_year ?? "?"} (age ${age(p) ?? "?"}), ${p.on_market ? "on market" : "not on market"})`),
    ratings: { overall: r1(rt.overall), att: r1(rt.att), mid: r1(rt.mid), def: r1(rt.def), gk: r1(rt.gk) },
    outOfPosition: rt.fit.out,
  };
}

/** Longest a builder tool may wait for the server. Without it, a stuck request would leave the assistant "working" for good. */
const TOOL_MS = 30_000;

async function fetchPlayers(ids: number[]): Promise<Map<number, PlayerRow>> {
  const out = new Map<number, PlayerRow>();
  const unique = [...new Set(ids)];
  for (let i = 0; i < unique.length; i += 40) {
    const r = await fetch(`/api/players/batch?ids=${unique.slice(i, i + 40).join(",")}`, { signal: AbortSignal.timeout(TOOL_MS) });
    if (!r.ok) throw new Error("Could not load those players");
    const d = (await r.json()) as { items: PlayerRow[] };
    for (const p of d.items) out.set(p.id, p);
  }
  return out;
}

type Resolved = { team: { value: string | null }[]; country: { value: string | null }[]; card: { value: string | null }[] };
async function resolveStored(input: { team?: string[]; country?: string[]; card?: string[] }): Promise<Resolved> {
  if (!input.team?.length && !input.country?.length && !input.card?.length) return { team: [], country: [], card: [] };
  const r = await fetch("/api/chat/resolve", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(input), signal: AbortSignal.timeout(TOOL_MS) });
  if (!r.ok) throw new Error("Could not resolve those names");
  return r.json();
}

const withoutPlayer = (s: SquadState, id: number): SquadState => ({ ...s, slots: s.slots.map((x) => (x?.id === id ? null : x)), bench: s.bench.filter((x) => x.id !== id) });

type Apply = { formation?: string; slots?: { slot: number | string; playerId: number | string }[]; bench?: (number | string)[] };
type Part = { type: string; state?: string; output?: unknown };

/**
 * The model applies a solved lineup by retyping up to 19 card ids, and a weak model gets some wrong: a random card then
 * takes the slot. When what it sent is recognisably a plan the optimiser or planner returned this turn, apply that plan
 * itself. A lineup that differs in more than a few places is the model's own choice and is left alone.
 */
export function exactApply(input: unknown, messages: { role: string; parts: Part[] }[]): unknown {
  const asked = input as Apply | null;
  if (!asked?.slots?.length) return input;
  const since = messages.slice(messages.map((m) => m.role).lastIndexOf("user") + 1);
  const plans = since
    .flatMap((m) => m.parts)
    .filter((p) => /^tool-(optimize_xi|what_if|plan_lineup)$/.test(p.type))
    .flatMap((p) => {
      const o = p.output as { apply?: Apply; options?: { apply?: Apply }[] } | undefined;
      return [o?.apply, ...(o?.options ?? []).map((x) => x.apply)];
    })
    .filter((a): a is Apply => !!a?.slots?.length);
  const sent = new Set(asked.slots.map((x) => `${Number(x.slot)}:${Number(x.playerId)}`));
  const scored = plans
    .filter((a) => !asked.formation || a.formation === asked.formation)
    .map((a) => ({ a, same: a.slots!.filter((x) => sent.has(`${Number(x.slot)}:${Number(x.playerId)}`)).length }))
    // The newest plan wins a tie.
    .reverse()
    .sort((x, y) => y.same - x.same);
  const best = scored[0];
  return best && best.same >= Math.max(1, Math.ceil(best.a.slots!.length * 0.6)) ? { ...best.a, ...(asked as { name?: string }).name ? { name: (asked as { name?: string }).name } : {} } : input;
}

/** Executes one builder tool in the browser. Returns the model-facing result; throws on failure. */
/** Runs a builder tool and, when it changed the squad, adds the before/after overall so the model reports the real delta. */
export async function runClientTool(name: ClientToolName, rawInput: unknown, c: BuilderController): Promise<unknown> {
  const before = squadRatings(c.getSquad()).overall;
  const out = await runClientToolInner(name, rawInput, c);
  const o = out as { squad?: { ratings?: { overall?: number | null } }; change?: string } | null;
  const after = o?.squad?.ratings?.overall;
  if (o && typeof o === "object" && after != null && before != null && name !== "undo_change") {
    const d = Math.round((after - before) * 10) / 10;
    o.change = `overall ${r1(before)} -> ${after} (${d >= 0 ? "+" : ""}${d})`;
  }
  return out;
}

async function runClientToolInner(name: ClientToolName, rawInput: unknown, c: BuilderController): Promise<unknown> {
  switch (name) {
    case "apply_lineup": {
      const input = clientToolInputs.applyLineup.parse(rawInput);
      if (!input.formation && !input.name && !input.slots?.length && !input.bench?.length) return { ok: false, error: "Nothing to apply. Pass the apply object from optimize_xi, build_squad or plan_lineup (formation, slots, bench)." };
      if (input.formation && !isFormation(input.formation)) return { ok: false, error: `Unknown formation "${input.formation}"`, available: FORMATION_NAMES };
      const ids = [...(input.slots ?? []).map((x) => x.playerId), ...(input.bench ?? [])];
      // One player per slot: a repeated id would silently collapse the lineup, so reject it and let the model fix it.
      const seen = new Map<number, number[]>();
      for (const { slot, playerId } of input.slots ?? []) seen.set(playerId, [...(seen.get(playerId) ?? []), slot]);
      const dupes = [...seen].filter(([, sl]) => sl.length > 1);
      if (dupes.length) return { ok: false, error: `Nothing applied: the same player id was put in several slots (${dupes.map(([id, sl]) => `${id} in slots ${sl.join(",")}`).join("; ")}). Each slot needs a different player.` };
      const players = await fetchPlayers(ids);
      const missing = ids.filter((id) => !players.has(id));
      const notes: string[] = [];
      // Read the squad only once the cards have arrived, so a change the user made meanwhile is kept.
      let s = c.getSquad();
      if (input.replace) s = { ...emptySquad(input.formation ?? s.formation), name: s.name };
      else if (input.formation) s = { ...s, formation: input.formation };
      if (input.name) s = { ...s, name: input.name };
      for (const { slot, playerId } of input.slots ?? []) {
        const p = players.get(playerId);
        if (!p) continue;
        s = withoutPlayer(s, playerId);
        const slots = [...s.slots];
        slots[slot] = p;
        s = { ...s, slots };
        const role = FORMATIONS[s.formation][slot].role;
        const fit = slotFit(role, p.pos, p.sec_pos);
        if (fit === "out") notes.push(`${p.display_name} (${p.pos}) is out of position at ${role}`);
      }
      if (input.bench) {
        const benchPlayers = input.bench.map((id) => players.get(id)).filter((p): p is PlayerRow => !!p);
        for (const p of benchPlayers) s = withoutPlayer(s, p.id);
        s = { ...s, bench: benchPlayers.slice(0, BENCH_SIZE) };
      }
      const person = new Map<string, number>();
      for (const p of s.slots) if (p) person.set(p.display_name, (person.get(p.display_name) ?? 0) + 1);
      for (const [n, k] of person) if (k > 1) notes.push(`${n} is in the XI ${k} times (different cards of the same player)`);
      c.setSquad(s, "Updated lineup");
      return { ok: true, ...(missing.length ? { missingIds: missing } : {}), ...(notes.length ? { warnings: notes } : {}), squad: summarise(s) };
    }
    case "set_formation": {
      const { formation: asked, keepPlayers } = clientToolInputs.setFormation.parse(rawInput);
      const cur = c.getSquad();
      const have = [...cur.slots.filter((p): p is PlayerRow => !!p), ...cur.bench];
      let formation = asked;
      let auto: { formation: string; counts: unknown }[] | undefined;
      if (asked.toLowerCase() === "auto") {
        if (!have.length) return { ok: false, error: "The squad is empty, so there is nothing to fit a formation to. Ask for a formation by name or build a squad first." };
        const ranked = FORMATION_NAMES.map((f) => assessFormation(f, have)).sort((a, b) => b.score - a.score || Number(b.formation === cur.formation) - Number(a.formation === cur.formation));
        formation = ranked[0].formation;
        auto = ranked.slice(0, 3).map((r) => ({ formation: r.formation, counts: r.counts }));
      }
      if (!isFormation(formation)) return { ok: false, error: `Unknown formation "${formation}"`, available: FORMATION_NAMES };
      let s: SquadState = { ...cur, formation };
      if (keepPlayers !== false && have.length) {
        const a = assessFormation(formation, have);
        const byId = new Map(have.map((p) => [p.id, p]));
        const slots: (PlayerRow | null)[] = Array(11).fill(null);
        for (const x of a.placed) slots[x.slot] = byId.get(x.playerId) ?? null;
        const placedIds = new Set(a.placed.map((x) => x.playerId));
        s = { ...cur, formation, ...keepEveryone(slots, have.filter((p) => !placedIds.has(p.id)), BENCH_SIZE) };
      }
      c.setSquad(s, `Formation ${formation}`);
      return { ok: true, formation, ...(auto ? { pickedAutomatically: true, topCandidates: auto } : {}), squad: summarise(s) };
    }
    case "remove_players": {
      const input = clientToolInputs.removePlayers.parse(rawInput);
      let s = c.getSquad();
      const slots = [...s.slots];
      for (const i of input.slots ?? []) slots[i] = null;
      s = { ...s, slots };
      for (const id of input.playerIds ?? []) s = withoutPlayer(s, id);
      if (input.bench) s = { ...s, bench: [] };
      c.setSquad(s, "Removed players");
      return { ok: true, squad: summarise(s) };
    }
    case "swap_slot": {
      const inp = clientToolInputs.swapSlot.parse(rawInput);
      const list = inp.swaps?.length ? inp.swaps : [{ slot: inp.slot!, playerId: inp.playerId! }];
      const found = await fetchPlayers([...new Set(list.map((x) => x.playerId))]);
      const missing = list.filter((x) => !found.get(x.playerId));
      if (missing.length) return { ok: false, error: `Player ${missing.map((x) => x.playerId).join(", ")} was not found. Use ids from a search result. Nothing was changed.` };
      let s = c.getSquad();
      const notes: string[] = [];
      const done: { slot: number; role: string; placed: string; displaced: string | null; fit: string }[] = [];
      for (const { slot, playerId } of list) {
        const p = found.get(playerId)!;
        const displaced = s.slots[slot];
        const from = s.slots.findIndex((x) => x?.id === playerId);
        const slots = [...s.slots];
        let bench = s.bench.filter((x) => x.id !== playerId);
        if (from >= 0) slots[from] = displaced; // already in the XI: the two players trade places
        else if (displaced) {
          if (bench.length < BENCH_SIZE) bench = [...bench, displaced];
          else notes.push(`${displaced.display_name} left the squad (the bench is full)`);
        }
        slots[slot] = p;
        s = { ...s, slots, bench };
        const role = FORMATIONS[s.formation][slot].role;
        const fit = slotFit(role, p.pos, p.sec_pos);
        if (fit === "out") notes.push(`${p.display_name} (${p.pos}) is out of position at ${role}`);
        done.push({ slot, role, placed: p.display_name, displaced: displaced?.display_name ?? null, fit });
      }
      c.setSquad(s, done.length === 1 ? `Slot ${done[0].slot}: ${done[0].placed}` : `${done.length} slots changed`);
      const one = done[0];
      return { ok: true, ...(done.length === 1 ? { slot: one.slot, role: one.role, placed: one.placed, displaced: one.displaced, fit: one.fit } : { changes: done }), ...(notes.length ? { warnings: notes } : {}), squad: summarise(s) };
    }
    case "undo_change": {
      const { steps } = clientToolInputs.undoChange.parse(rawInput);
      const undone: string[] = [];
      for (let k = 0; k < (steps ?? 1); k++) {
        const label = c.undo();
        if (!label) break;
        undone.push(label);
      }
      if (!undone.length) return { ok: false, error: "Nothing to undo: no changes have been made in this builder session." };
      return { ok: true, undone, remaining: c.undoDepth(), squad: summarise(c.getSquad()) };
    }
    case "clear_squad": {
      clientToolInputs.clearSquad.parse(rawInput);
      const cur = c.getSquad();
      const s = { ...emptySquad(cur.formation), name: cur.name };
      c.setSquad(s, "Cleared squad");
      return { ok: true, squad: summarise(s) };
    }
    case "autofill_squad": {
      const input = clientToolInputs.autofillSquad.parse(rawInput);
      const cur = c.getSquad();
      const formation = input.formation ?? cur.formation;
      if (!isFormation(formation)) return { ok: false, error: `Unknown formation "${formation}"`, available: FORMATION_NAMES };
      const res = await resolveStored({ team: input.team ? [input.team] : [], country: input.country ? [input.country] : [] });
      const team = res.team[0]?.value;
      const country = res.country[0]?.value;
      if ((input.team && !team) || (input.country && !country)) return { ok: false, error: `Could not match ${!team && input.team ? `team "${input.team}"` : `country "${input.country}"`}. Use lookup_names to find the stored name.` };
      const p = new URLSearchParams({ formation });
      if (team) p.set("team", team);
      if (team && input.exPlayers) p.set("ex", "1");
      if (country) p.set("country", country);
      if (input.maxOvr) p.set("maxOvr", String(input.maxOvr));
      if (input.includeSpecial) p.set("special", "1");
      const r = await fetch(`/api/squads/autofill?${p}`, { signal: AbortSignal.timeout(TOOL_MS) });
      const d = await r.json();
      if (!r.ok) return { ok: false, error: d.error ?? "Autofill failed" };
      const s: SquadState = { ...c.getSquad(), formation, slots: d.slots, bench: (d.bench as PlayerRow[]).slice(0, BENCH_SIZE) };
      c.setSquad(s, "Best XI");
      return { ok: true, squad: summarise(s) };
    }
    case "show_in_picker": {
      const input = clientToolInputs.showInPicker.parse(rawInput);
      if (input.anyOf || input.allOf || input.noneOf) return { ok: false, error: "The picker cannot show OR or NOT rules. Use search_players to list these players." };
      const p = await pickerParams(input);
      c.showInPicker({ fp: p.fp, q: input.q, pos: input.slot === undefined ? p.pos : undefined, slot: input.slot });
      return {
        ok: true,
        shown: { filters: p.fp, q: input.q ?? null, position: p.pos ?? null },
        ...(input.pos && input.pos.length > 1 ? { note: `The picker takes one position at a time; showing ${p.pos}. Use search_players for several.` } : {}),
        ...(p.unresolved.length ? { unmatchedNames: p.unresolved } : {}),
      };
    }
    case "build_squad": {
      const input = clientToolInputs.buildSquad.parse(rawInput);
      const cur = c.getSquad();
      const r = await fetch("/api/chat/plan", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ input, squad: snapshotSquad(cur) }), signal: AbortSignal.timeout(TOOL_MS) });
      const plan = await r.json();
      if (!r.ok) return { ok: false, error: plan.error ?? "Planning failed" };
      if (plan.problem) return { ok: false, error: plan.problem, didYouMean: plan.didYouMean };
      const res = await runClientTool("apply_lineup", plan.apply, c);
      return { ...(res as object), ...(plan.unfilled?.length ? { unfilled: plan.unfilled } : {}), applied: plan.applied, resolved: plan.resolved, clubs: plan.clubs, ...(plan.relaxed ? { relaxed: plan.relaxed } : {}) };
    }
    case "update_mission": {
      const m = clientToolInputs.updateMission.parse(rawInput);
      const prev = loadMission();
      const next = { goal: m.goal ?? prev?.goal ?? "Build the best squad", criteria: m.criteria ?? prev?.criteria ?? [], status: m.status, notes: m.notes ?? prev?.notes, updatedAt: Date.now() };
      saveMission(next);
      window.dispatchEvent(new Event("dls:mission"));
      return { ok: true, mission: next };
    }
    case "rename_squad": {
      const { name: n } = clientToolInputs.renameSquad.parse(rawInput);
      const s = { ...c.getSquad(), name: n };
      c.setSquad(s, "Renamed squad");
      return { ok: true, squad: summarise(s) };
    }
  }
}

/** Quick add used by the "+" button on result rows: first free natural slot, else any free slot, else the bench. */
export async function addPlayerToSquad(id: number, c: BuilderController): Promise<string> {
  const p = (await fetchPlayers([id])).get(id);
  if (!p) return "Couldn't find that player.";
  const s = withoutPlayer(c.getSquad(), id);
  const roles = FORMATIONS[s.formation];
  const natural = s.slots.findIndex((x, i) => !x && slotFit(roles[i].role, p.pos, p.sec_pos) !== "out");
  const any = s.slots.findIndex((x) => !x);
  const idx = natural >= 0 ? natural : any;
  let next: SquadState;
  if (idx >= 0) next = { ...s, slots: s.slots.map((x, i) => (i === idx ? p : x)) };
  else if (s.bench.length < BENCH_SIZE) next = { ...s, bench: [...s.bench, p] };
  else return "The XI and bench are full. Remove someone first.";
  c.setSquad(next, `Added ${p.display_name}`);
  return idx >= 0 ? `Added ${p.display_name} at ${roles[idx].role}.` : `Added ${p.display_name} to the bench.`;
}
