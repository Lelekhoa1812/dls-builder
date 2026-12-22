import type { Metadata } from "next";
import { GLOSSARY, GLOSSARY_GROUPS, groupId } from "@/lib/dls/glossary";
import { GlossaryFilter } from "./glossary-filter";

export const metadata: Metadata = {
  alternates: { canonical: "/glossary" },
  title: "Glossary",
  description:
    "What the stats, positions, card types, ratings, development points, fit levels and site terms mean in this Dream League Soccer player database.",
};

export default function GlossaryPage() {
  return (
    <div className="mx-auto max-w-[1100px] px-4 py-6 lg:px-6">
      <header className="mb-6 max-w-[70ch]">
        <h1 className="font-display text-4xl font-bold uppercase tracking-wide">Glossary</h1>
        <p className="mt-2 text-ink-2">
          What each stat, position, card type and rating means on this site, and how the Upgrade page and Builder use them.
        </p>
      </header>

      <div className="lg:grid lg:grid-cols-[11rem_minmax(0,1fr)] lg:gap-10">
        <nav aria-label="Glossary groups" className="mb-6 lg:sticky lg:top-20 lg:mb-0 lg:self-start">
          <ul className="flex flex-wrap gap-x-4 gap-y-2 text-sm lg:flex-col lg:gap-2.5">
            {GLOSSARY_GROUPS.map((g) => (
              <li key={g}>
                <a href={`#${groupId(g)}`} className="text-ink-2 hover:text-accent">
                  {g} <span className="tabular text-ink-3">{GLOSSARY.filter((e) => e.group === g).length}</span>
                </a>
              </li>
            ))}
          </ul>
        </nav>

        <div className="min-w-0">
          <GlossaryFilter entries={GLOSSARY} />
        </div>
      </div>
    </div>
  );
}
