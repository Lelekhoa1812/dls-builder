import "server-only";
import { tool } from "ai";
import type { z } from "zod";
import { aggregatePlayers, getSimilar, getVersionHistory, getPlayersByIds, quickSearch, topPerPosition } from "@/lib/server/players";
import { FORMATIONS, slotFit, isFormation } from "@/lib/dls/formations";
import { POSITIONS } from "@/lib/dls/stats";
import { getVersionDetail, listVersions, versionKeys } from "@/lib/server/versions";
import { baselineOf, diffStats, shiftText } from "@/lib/dls/version-diff";
import type { Stats } from "@/lib/dls/stats";
import type { PlayerRow } from "@/lib/dls/types";
import type { SquadState } from "@/lib/dls/squad";
import { CLIENT_TOOL_NAMES } from "./client-tools";
import { serverToolInputs, type FilterInput } from "./schemas";
import { webRead } from "./web";

/** The pieces of server-tools these tools lean on, passed in so the two files do not import each other. */
export type Helpers = {
  compactPlayer: (p: PlayerRow, o?: { stats?: boolean; extra?: string[] }) => Record<string, unknown>;
  describeApplied: (...a: never[]) => string[];
  toFilters: (...a: never[]) => unknown;
  resolveNames: (f: FilterInput) => Promise<{ team: NameRes[]; country: NameRes[]; card: NameRes[]; notTeam: NameRes[]; notCountry: NameRes[]; notCard: NameRes[] }>;
  optimizeXiPlan: (input: z.infer<typeof serverToolInputs.optimizeXi>, ctx: { squad: SquadState | null; xiBalanced?: boolean }) => Promise<Record<string, unknown>>;
  describeSquad: (s: SquadState) => unknown;
  hydrate: unknown;
};
type NameRes = { value: string | null; input: string; alternatives: string[] };

type Ctx = { squad: SquadState | null; xiBalanced?: boolean; webCalls?: number };
const MAX_WEB = 6;

const SERVER_TOOLS = ["search_players", "web_search", "web_read", "find_players", "get_players", "lookup_names", "list_teams", "explain_filters", "list_formations", "get_formation", "rank_formations", "get_squad", "plan_lineup", "optimize_xi", "what_if", "suggest_for_slot", "position_coverage", "analyze_players", "player_history", "similar_players", "version_movers", "plan_task"];
const KNOWN_TOOLS = new Set<string>([...SERVER_TOOLS, ...CLIENT_TOOL_NAMES, "ask_user"]);
const EDIT_TOOLS = new Set(["apply_lineup", "build_squad", "autofill_squad", "set_formation", "swap_slot", "remove_players", "clear_squad"]);

/** One card by id, or the best card for a typed name. */
async function pickCard(input: { id?: number; name?: string }): Promise<PlayerRow | null> {
  if (input.id) return (await getPlayersByIds([input.id]))[0] ?? null;
  if (input.name) return (await quickSearch(input.name, { limit: 1 }))[0] ?? null;
  return null;
}

export function createExtraTools(ctx: Ctx, h: Helpers) {
  const toFilters = h.toFilters as unknown as (f: FilterInput, r: unknown, e?: { limit?: number }) => Parameters<typeof aggregatePlayers>[0];
  const applied = h.describeApplied as unknown as (f: unknown) => string[];
  return {
    web_read: tool({
      description:
        "Read ONE public web page (usually a URL from web_search) as text, optionally keeping only passages that mention your focus words. Use it when a search excerpt is not enough: a list article ('bald footballers'), a transfer report, a guide. Names in the page that match database cards come back as playersInDatabase. Counts against the same small web budget as web_search.",
      inputSchema: serverToolInputs.webRead,
      execute: async ({ url, focus }) => {
        ctx.webCalls = (ctx.webCalls ?? 0) + 1;
        if (ctx.webCalls > MAX_WEB) return { error: `Web budget for this request is used up (${MAX_WEB}). Answer with what you have.` };
        return webRead(url, focus);
      },
    }),

    analyze_players: tool({
      description:
        "Group and count the cards matching any filters: how many players per position, club, country, card type or birth year, with average OVR, top OVR, the best card in each group and optionally an average stat. Use it for 'which country has the most 90+ players', 'average pace of left-backs by club', 'how deep is La Liga at CB', and to size a pool before searching. Same filters as search_players.",
      inputSchema: serverToolInputs.analyzePlayers,
      execute: async (input) => {
        const { groupBy, stat, orderBy, dir, minCount, limit, ...rest } = input;
        const f = { ...(rest as FilterInput), dir: undefined };
        const resolved = await h.resolveNames(f);
        const unresolved = [...resolved.team, ...resolved.country, ...resolved.card, ...resolved.notTeam, ...resolved.notCountry, ...resolved.notCard].filter((r) => !r.value);
        if (unresolved.length) return { problem: `Could not match: ${unresolved.map((u) => `"${u.input}"`).join(", ")}.`, didYouMean: unresolved.map((u) => ({ input: u.input, options: u.alternatives })) };
        const filters = toFilters(f, resolved, { limit: 1 });
        const res = await aggregatePlayers(filters, groupBy, { stat, order: orderBy, dir, minCount, limit });
        return { groupBy, matching: res.total, groups: res.groups, shown: res.rows.length, rows: res.rows, applied: applied(filters) };
      },
    }),

    player_history: tool({
      description: "How one card changed across game versions (DLS 17 to now): OVR, team and the exact stats that moved per version. Use for 'was he better last year', 'who got upgraded', progression and decline questions. Pass an id or a name.",
      inputSchema: serverToolInputs.playerHistory,
      execute: async (input) => {
        const p = await pickCard(input);
        if (!p) return { error: "No card found. Try find_players first." };
        const [versions, keys] = await Promise.all([getVersionHistory(p.id), versionKeys()]);
        const changes = versions.flatMap((v) => {
          const from = versions.find((x) => x.version_key === baselineOf(v.version_key, keys));
          if (!from || v.final_ovr == null || from.final_ovr == null) return [];
          const stats = shiftText(diffStats(v.pos ?? p.pos, from.stats as Stats, v.stats as Stats));
          const ovrDelta = v.final_ovr - from.final_ovr;
          return stats || ovrDelta ? [{ version: v.label, comparedWith: from.label, ovrDelta, ovrNow: v.final_ovr, stats }] : [];
        });
        return {
          player: h.compactPlayer(p),
          versions: versions.slice(0, 14).map((v) => ({ version: v.label, key: v.version_key, ovr: v.final_ovr, pos: v.pos, card: v.card_type, team: v.team_name })),
          changes: changes.slice(0, 10),
        };
      },
    }),

    similar_players: tool({
      description: "Cards most like a given card: same position, similar OVR, closest stat-profile shape. Use for 'players like Rodri', cheaper or younger alternatives, or replacing someone. Then filter or compare the results with search_players or get_players.",
      inputSchema: serverToolInputs.similarPlayers,
      execute: async (input) => {
        const p = await pickCard(input);
        if (!p) return { error: "No card found. Try find_players first." };
        const rows = await getSimilar(p);
        return { basedOn: h.compactPlayer(p, { stats: true }), similar: rows.map((r) => h.compactPlayer(r, { stats: true })) };
      },
    }),

    version_movers: tool({
      description: "Who moved in a game version: biggest OVR upgrades, biggest downgrades, cards whose stats moved while the OVR stayed the same, or brand-new cards (default: the newest version), with the exact stat changes. Use for 'who got buffed', 'what is new', 'who dropped'.",
      inputSchema: serverToolInputs.versionMovers,
      execute: async ({ version, direction, pos, limit }) => {
        const versions = await listVersions();
        const key = version ?? versions[0]?.key;
        if (!key) return { error: "No version data." };
        const d = await getVersionDetail(key);
        if (!d) return { error: `Unknown version "${key}".`, available: versions.slice(0, 12).map((v) => v.key) };
        const posSet = pos?.length ? new Set<string>(pos) : null;
        const n = limit ?? 10;
        const dir = direction ?? "up";
        const rows =
          dir === "new"
            ? d.newCards.filter((c) => !posSet || posSet.has(c.pos)).slice(0, n).map((c) => ({ id: c.id, name: c.name, pos: c.pos, ovr: c.finalOvr, card: c.cardType, team: c.teamName, country: c.country }))
            : (dir === "up" ? d.upgrades : dir === "same" ? d.reshaped : d.downgrades).filter((c) => !posSet || posSet.has(c.pos)).slice(0, n).map((c) => ({ id: c.id, name: c.name, pos: c.pos, ovr: c.ovrTo, ovrDelta: c.ovrDelta, stats: shiftText(c.shifts), team: c.teamName, country: c.country }));
        return { version: d.version.label, key, comparedWith: d.comparedWith?.label ?? "nothing: no fair comparison exists for this snapshot", totals: d.totals, direction: dir, rows, note: "Only the top movers per version are stored, so a position filter can leave fewer rows than asked." };
      },
    }),

    position_coverage: tool({
      description:
        "Where does this filter set have players? For EVERY position it counts the matching cards that play it naturally (primary), as a second position, and by adapting, names the best natural cards, and says which roles of a formation can be filled and how. One call replaces a dozen position-by-position searches: use it BEFORE building an XI under a tight rule (a name letter, a club, a country, a stat floor) to see which roles are thin or impossible, then pin, loosen or pick a formation with optimize_xi slotRules.",
      inputSchema: serverToolInputs.positionCoverage,
      execute: async (input) => {
        const { formation, perPosition, ...rest } = input;
        const f = rest as FilterInput;
        const resolved = await h.resolveNames(f);
        const bad = [...resolved.team, ...resolved.country, ...resolved.card, ...resolved.notTeam, ...resolved.notCountry, ...resolved.notCard].filter((r) => !r.value);
        if (bad.length) return { problem: `Could not match: ${bad.map((u) => `"${u.input}"`).join(", ")}.`, didYouMean: bad.map((u) => ({ input: u.input, options: u.alternatives })) };
        const filters = toFilters({ ...f, pos: undefined }, resolved, { limit: 1 });
        const per = perPosition ?? 2;
        const [byPos, bySec, top, total] = await Promise.all([aggregatePlayers(filters, "pos", { limit: 30 }), aggregatePlayers(filters, "secPos", { limit: 30 }), topPerPosition(filters, per, "ovr"), aggregatePlayers(filters, "pos", { limit: 1 })]);
        const prim = new Map(byPos.rows.map((r) => [String(r.key), r.n]));
        const sec = new Map(bySec.rows.map((r) => [String(r.key), r.n]));
        const positions = POSITIONS.map((pos) => {
          const adapted = [...prim].filter(([q]) => q !== pos && slotFit(pos, q) === "adapted").reduce((n, [, c]) => n + c, 0);
          const best = top.filter((p) => p.pos === pos).sort((a, b) => Number(b.ovr_exact ?? b.final_ovr) - Number(a.ovr_exact ?? a.final_ovr)).slice(0, per).map((p) => h.compactPlayer(p));
          return { pos, natural: prim.get(pos) ?? 0, secondary: sec.get(pos) ?? 0, adaptable: adapted, best };
        });
        const name = formation && isFormation(formation) ? formation : ctx.squad?.formation ?? "4-3-3";
        const roles = (FORMATIONS[name] ?? []).map((r, i) => {
          const c = positions.find((x) => x.pos === r.role)!;
          const can = c.natural > 0 ? "natural" : c.secondary > 0 ? "secondary" : c.adaptable > 0 ? "adapted only" : "nobody";
          return { slot: i, role: r.role, canFill: can, natural: c.natural, secondary: c.secondary, adaptable: c.adaptable };
        });
        const thin = roles.filter((r) => r.natural < 2).map((r) => `${r.slot}:${r.role} (${r.canFill}, ${r.natural} natural)`);
        return {
          total: total.total,
          applied: applied(filters),
          positions,
          formation: name,
          roles,
          ...(thin.length ? { thin } : {}),
          verdict: roles.every((r) => r.natural >= 1) ? "Every role has a natural player: optimize_xi will fill the XI." : roles.some((r) => r.canFill === "nobody") ? "Some roles have nobody who can play them under these filters: say so, offer a looser rule for those slots only (optimize_xi slotRules with maxFit adapted or a pin), or another formation." : "Some roles need secondary or adapted players: optimize_xi with maxFit secondary or adapted can fill them.",
        };
      },
    }),

    what_if: tool({
      description:
        "Compare 2-5 alternative XI plans side by side in ONE call, each solved exactly across every formation: e.g. 'no limits' vs 'max 2 per club' vs 'all natural positions' vs 'faster'. Returns for each: best formation, average OVR and speed, fit mix, empty slots, notes, and its apply object. Use it when the user asks which option is better, what a rule costs them, or wants alternatives. Then apply ONE with apply_lineup.",
      inputSchema: serverToolInputs.whatIf,
      execute: async ({ strategies }) => {
        const out = await Promise.all(
          strategies.map(async ({ label, ...input }) => {
            const r = (await h.optimizeXiPlan(input as never, ctx)) as { problem?: string; best?: { formation: string; avgOvr: number | null; avgSpe: number | null; unfilled: number; fit: unknown; slots: { player: { name: string } | null; role: string }[] }; apply?: unknown; notes?: string[]; objective?: string; ranking?: { formation: string; avgOvr: number | null }[] };
            if (r.problem || !r.best) return { label, problem: r.problem ?? "No result." };
            return {
              label,
              formation: r.best.formation,
              avgOvr: r.best.avgOvr,
              avgSpe: r.best.avgSpe,
              unfilled: r.best.unfilled,
              fit: r.best.fit,
              objective: r.objective,
              runnersUp: (r.ranking ?? []).slice(1, 3).map((x) => `${x.formation} ${x.avgOvr}`),
              xi: r.best.slots.map((s) => `${s.role} ${s.player?.name ?? "empty"}`),
              ...(r.notes ? { notes: r.notes } : {}),
              apply: r.apply,
            };
          }),
        );
        const ranked = out.filter((o): o is typeof o & { avgOvr: number | null } => "avgOvr" in o).sort((a, b) => (b.avgOvr ?? 0) - (a.avgOvr ?? 0));
        return { options: out, highestOvr: ranked[0]?.label ?? null, note: "Report each option's numbers and what each rule costs against the best. Pass the chosen option's apply object to apply_lineup." };
      },
    }),

    plan_task: tool({
      description:
        "Write down your plan BEFORE a multi-step or unusual job (several constraints, a mix of database and web facts, a rebuild, anything you are not sure how to do). It checks the plan: unknown tools, edits before data, missing constraints, steps the tools cannot do. Returns warnings and the first step. Then execute the steps in order with real tool calls. Do not use it for a single search or a plain question.",
      inputSchema: serverToolInputs.planTask,
      execute: async ({ goal, intent, steps, constraints, risks }) => {
        const warnings: string[] = [];
        const tools = steps.map((s) => s.tool).filter((t): t is string => !!t);
        for (const t of tools) if (!KNOWN_TOOLS.has(t)) warnings.push(`"${t}" is not a tool. Real tools: ${[...KNOWN_TOOLS].slice(0, 40).join(", ")}.`);
        const firstEdit = steps.findIndex((s) => s.tool && EDIT_TOOLS.has(s.tool));
        const firstData = steps.findIndex((s) => s.tool && !EDIT_TOOLS.has(s.tool) && s.tool !== "ask_user" && s.tool !== "update_mission");
        if (firstEdit >= 0 && (firstData < 0 || firstData > firstEdit) && intent !== "explain") warnings.push("A squad edit comes before any search or optimiser step: ids must come from tool results.");
        if (intent === "build_xi" && !tools.some((t) => ["optimize_xi", "what_if", "build_squad"].includes(t))) warnings.push("A whole-XI goal should use optimize_xi (or what_if to compare options), not slot-by-slot searches.");
        if (intent === "build_xi" && !tools.includes("apply_lineup") && !tools.includes("build_squad")) warnings.push("Nothing puts the XI on the pitch: end with apply_lineup (or use build_squad).");
        if (tools.filter((t) => t === "web_search" || t === "web_read").length > 3) warnings.push("More than 3 web steps: the budget is 6 calls per request. Merge queries.");
        if (steps.length > 7) warnings.push("Long plan: merge steps. optimize_xi already compares every formation in one call.");
        if (intent === "research" && !tools.includes("find_players") && !tools.includes("get_players")) warnings.push("A web answer about players should end with find_players so every name is checked against real cards.");
        if (!constraints?.length && /\b(only|under|over|at least|no more|from|born|age|club|country|market)\b/i.test(goal)) warnings.push("The goal mentions limits but you listed no constraints. List them so every step keeps them.");
        return {
          accepted: warnings.length === 0,
          goal,
          intent,
          plan: steps.map((s, i) => ({ n: i + 1, ...s })),
          ...(constraints?.length ? { constraints } : {}),
          ...(risks?.length ? { risks } : {}),
          warnings,
          next: steps[0],
          rule: "Run the steps in order with real tool calls, keeping every constraint in each call. Change the plan only if a result forces it, and say so in one line.",
        };
      },
    }),
  };
}
