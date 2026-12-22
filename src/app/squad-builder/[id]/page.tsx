import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { SquadBuilder } from "@/components/squad/squad-builder";
import { getPlayersByIds } from "@/lib/server/players";
import { getSavedSquad } from "@/lib/server/squads";
import { squadRatings } from "@/lib/dls/squad";

async function load(id: string) {
  if (!/^[a-z0-9]{6,12}$/.test(id)) return null;
  return getSavedSquad(id);
}

export async function generateMetadata({ params }: PageProps<"/squad-builder/[id]">): Promise<Metadata> {
  const s = await load((await params).id);
  return s ? { alternates: { canonical: `/squad-builder/${s.id}` }, title: `${s.name} (${s.formation})`, description: `A ${s.formation} Dream League Soccer squad. Open it to remix.`, openGraph: { title: `${s.name} (${s.formation})` } } : { title: "Squad not found" };
}

export default async function SavedSquadPage({ params }: PageProps<"/squad-builder/[id]">) {
  const { id } = await params;
  const s = await load(id);
  if (!s) notFound();
  const players = await getPlayersByIds([...s.payload.slots.filter((x): x is number => !!x), ...s.payload.bench]);
  const byId = new Map(players.map((p) => [p.id, p]));
  const initial = {
    name: s.name,
    formation: s.formation,
    slots: s.payload.slots.map((pid) => (pid ? byId.get(pid) ?? null : null)),
    bench: s.payload.bench.map((pid) => byId.get(pid)).filter((p) => !!p),
  };
  const avg = squadRatings({ name: initial.name, formation: initial.formation, slots: initial.slots, bench: [] }).overall;
  const created = new Intl.DateTimeFormat("en-AU", { dateStyle: "medium", timeZone: "Australia/Sydney" }).format(new Date(s.created_at));
  return (
    <div className="mx-auto max-w-[1440px] px-4 py-6 lg:px-6">
      <header className="mb-5">
        <h1 className="font-display text-4xl font-bold uppercase tracking-wide">{s.name}</h1>
        <p className="mt-1 text-ink-2">Shared squad · {s.formation}{avg != null ? ` · ${avg.toFixed(1)} avg` : ""} · saved {created}. Changes you make here stay on your device until you save your own copy.</p>
      </header>
      <SquadBuilder initial={initial} savedId={s.id} />
    </div>
  );
}
