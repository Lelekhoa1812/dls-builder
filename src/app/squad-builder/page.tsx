import type { Metadata } from "next";
import { SquadBuilder, type BuilderIntent } from "@/components/squad/squad-builder";
import { decodeSquadIds } from "@/lib/dls/squad";
import { FORMATION_NAMES, isFormation } from "@/lib/dls/formations";
import { getPlayer, getPlayersByIds, getTeamBySlug } from "@/lib/server/players";
import { toId } from "@/lib/ids";
import { autofill } from "@/lib/server/squads";

export const metadata: Metadata = {
  alternates: { canonical: "/squad-builder" },
  title: "Builder",
  description: `Build your Dream League Soccer XI on a real pitch: ${FORMATION_NAMES.length} formations, positional fit, team ratings, shareable links and PNG export.`,
};

async function resolveIntent(sp: Record<string, string | string[] | undefined>): Promise<BuilderIntent | null> {
  const one = (k: string) => (typeof sp[k] === "string" ? (sp[k] as string) : undefined);
  const code = decodeSquadIds(one("s"));
  if (code) {
    const players = await getPlayersByIds([...code.slots.filter((x): x is number => !!x), ...code.bench]);
    const byId = new Map(players.map((p) => [p.id, p]));
    return { kind: "open", squad: { name: code.name, formation: code.formation, slots: code.slots.map((id) => (id ? byId.get(id) ?? null : null)), bench: code.bench.map((id) => byId.get(id)).filter((p) => !!p) } };
  }
  const clubSlug = one("club");
  if (clubSlug) {
    const team = await getTeamBySlug(clubSlug);
    if (team) {
      const formation = team.formation && isFormation(team.formation) ? team.formation : "4-3-3";
      const xi = await autofill({ formation, team: team.name, includeSpecial: true });
      return { kind: "open", squad: { name: team.full_name, formation, slots: xi.slots, bench: xi.bench } };
    }
  }
  const add = toId(one("add"));
  const player = add ? await getPlayer(add) : null;
  if (player) return { kind: "add", player };
  return null;
}

export default async function SquadBuilderPage({ searchParams }: PageProps<"/squad-builder">) {
  const sp = await searchParams;
  const intent = await resolveIntent(sp);
  return (
    <div className="mx-auto max-w-[1440px] px-4 py-6 lg:px-6">
      <header className="mb-5">
        <h1 className="font-display text-4xl font-bold uppercase tracking-wide">Builder</h1>
        <p className="mt-1 text-ink-2">Pick a formation, fill each role and watch the ratings move. Fit dots show who is playing out of position.</p>
      </header>
      {/* A new link is a new arrival: remount, so it is acted on even when the builder is already open. */}
      <SquadBuilder key={intent ? JSON.stringify(sp) : "draft"} intent={intent} />
    </div>
  );
}
