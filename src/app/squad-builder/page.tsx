import type { Metadata } from "next";
import { SquadBuilder } from "@/components/squad/squad-builder";
import { decodeSquadIds, type SquadState } from "@/lib/dls/squad";
import { FORMATIONS, FORMATION_NAMES, slotFit } from "@/lib/dls/formations";
import { getPlayer, getPlayersByIds, getTeamBySlug } from "@/lib/server/players";
import { autofill } from "@/lib/server/squads";

export const metadata: Metadata = {
  title: "Builder",
  description: `Build your Dream League Soccer XI on a real pitch: ${FORMATION_NAMES.length} formations, positional fit, team ratings, shareable links and PNG export.`,
};

async function resolveInitial(sp: Record<string, string | string[] | undefined>): Promise<SquadState | null> {
  const one = (k: string) => (typeof sp[k] === "string" ? (sp[k] as string) : undefined);
  const code = decodeSquadIds(one("s"));
  if (code) {
    const players = await getPlayersByIds([...code.slots.filter((x): x is number => !!x), ...code.bench]);
    const byId = new Map(players.map((p) => [p.id, p]));
    return { name: code.name, formation: code.formation, slots: code.slots.map((id) => (id ? byId.get(id) ?? null : null)), bench: code.bench.map((id) => byId.get(id)).filter((p) => !!p) };
  }
  const clubSlug = one("club");
  if (clubSlug) {
    const team = await getTeamBySlug(clubSlug);
    if (team) {
      const formation = team.formation && team.formation in FORMATIONS ? team.formation : "4-3-3";
      const xi = await autofill({ formation, team: team.name, includeSpecial: true });
      return { name: team.full_name, formation, slots: xi.slots, bench: xi.bench };
    }
  }
  const add = Number(one("add"));
  if (Number.isInteger(add) && add > 0) {
    const p = await getPlayer(add);
    if (p) {
      const formation = "4-3-3";
      const slots: SquadState["slots"] = Array(11).fill(null);
      const idx = FORMATIONS[formation].findIndex((s) => slotFit(s.role, p.pos, p.sec_pos) !== "out");
      if (idx >= 0) slots[idx] = p;
      return { name: "My XI", formation, slots, bench: idx >= 0 ? [] : [p] };
    }
  }
  return null;
}

export default async function SquadBuilderPage({ searchParams }: PageProps<"/squad-builder">) {
  const initial = await resolveInitial(await searchParams);
  return (
    <div className="mx-auto max-w-[1440px] px-4 py-6 lg:px-6">
      <header className="mb-5">
        <h1 className="font-display text-4xl font-bold uppercase tracking-wide">Builder</h1>
        <p className="mt-1 text-ink-2">Pick a formation, fill each role and watch the ratings move. Fit dots show who is playing out of position.</p>
      </header>
      <SquadBuilder initial={initial} />
    </div>
  );
}
