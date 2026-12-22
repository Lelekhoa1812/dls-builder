"use client";

import { useId, useMemo, useState } from "react";
import Link from "next/link";
import { GLOSSARY_GROUPS, groupId, type GlossaryEntry } from "@/lib/dls/glossary";

export function GlossaryFilter({ entries }: { entries: GlossaryEntry[] }) {
  const [query, setQuery] = useState("");
  const inputId = useId();
  const q = query.trim().toLowerCase();

  const matches = useMemo(
    () => (q ? entries.filter((e) => e.term.toLowerCase().includes(q) || e.short.toLowerCase().includes(q)) : entries),
    [entries, q],
  );
  const visibleIds = useMemo(() => new Set(matches.map((e) => e.id)), [matches]);
  const termById = useMemo(() => new Map(entries.map((e) => [e.id, e.term])), [entries]);
  const groups = GLOSSARY_GROUPS.map((g) => ({ group: g, items: matches.filter((e) => e.group === g) })).filter((x) => x.items.length > 0);

  return (
    <div>
      <div className="sticky top-14 z-10 -mx-4 bg-bg/95 px-4 pb-4 pt-1 backdrop-blur lg:static lg:mx-0 lg:bg-transparent lg:p-0">
        <label htmlFor={inputId} className="sr-only">Search the glossary</label>
        <input
          id={inputId}
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Search terms"
          autoComplete="off"
          className="w-full max-w-[70ch] rounded-lg border border-line-strong bg-panel px-3.5 py-2.5 text-ink placeholder:text-ink-3 focus:border-accent focus:outline-none"
        />
        <p aria-live="polite" className="mt-2 text-sm tabular text-ink-3">
          {matches.length === entries.length ? `${entries.length} terms` : `${matches.length} of ${entries.length} terms`}
        </p>
      </div>

      {groups.length === 0 ? (
        <p className="mt-6 max-w-[70ch] text-ink-2">No terms match &ldquo;{query.trim()}&rdquo;. Try a shorter word, or clear the search to see every term.</p>
      ) : (
        groups.map(({ group, items }) => (
          <section key={group} id={groupId(group)} className="scroll-mt-24 pt-8 first:pt-2">
            <h2 className="font-display text-2xl font-bold uppercase tracking-wide">{group}</h2>
            <div className="mt-2">
              {items.map((e) => {
                const related = (e.related ?? []).filter((id) => termById.has(id) && (!q || visibleIds.has(id)));
                return (
                  <section key={e.id} id={e.id} className="scroll-mt-24 border-t border-line py-5">
                    <h3 className="font-display text-xl font-bold uppercase tracking-wide">{e.term}</h3>
                    <p className="mt-1 max-w-[70ch] font-medium text-ink">{e.short}</p>
                    <p className="mt-2 max-w-[70ch] text-ink-2">{e.body}</p>
                    {(related.length > 0 || e.href) && (
                      <p className="mt-3 flex max-w-[70ch] flex-wrap gap-x-4 gap-y-1 text-sm text-ink-3">
                        {related.length > 0 && (
                          <span>
                            Related:{" "}
                            {related.map((id, i) => (
                              <span key={id}>
                                {i > 0 && ", "}
                                <a href={`#${id}`} className="text-ink-2 underline decoration-line-strong underline-offset-4 hover:text-accent">
                                  {termById.get(id)}
                                </a>
                              </span>
                            ))}
                          </span>
                        )}
                        {e.href && (
                          <Link href={e.href} className="pointer-coarse:inline-flex pointer-coarse:min-h-11 pointer-coarse:items-center text-ink-2 underline decoration-line-strong underline-offset-4 hover:text-accent">
                            Open on the site
                          </Link>
                        )}
                      </p>
                    )}
                  </section>
                );
              })}
            </div>
          </section>
        ))
      )}
    </div>
  );
}
