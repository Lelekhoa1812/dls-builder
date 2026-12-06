# Architecture

## Data source and how it was reverse-engineered

The reference site (`dls-hung1001.io.vn`) is a Next.js app. Its client bundle ships a Supabase client that points at `https://api.dls-hung1001.io.vn`, along with the public `anon` key. PostgREST exposes an OpenAPI description at `/rest/v1/`. It lists 14 tables and 22 RPCs.

`scripts/extract-source.mjs` pages through every public table, 1,000 rows at a time, with polite delays. The tables extracted are:

| Table | Rows | Use |
| --- | ---: | --- |
| players | 15,483 | Current cards with stats on a 0–1000 scale |
| player_versions | 91,772 | Per-version snapshots (DLS 17 → DLS 27) |
| player_version_changes | 2,701 | OVR and stat deltas between versions |
| player_version_new | 1,096 | Cards new in a version |
| game_versions | 15 | Version metadata |
| seasons, events, drafts, classic_tours, special_offers | — | In-game event metadata |

Three datasets are embedded in the bundle itself and were decoded into `data/source/embedded_*.json`:

- 270 teams, with league, formation and ATT/MID/DEF ratings
- 690 in-game display-name overrides
- photo version keys

`player_version_decimal_checks` (622k rows) and the user tables (`player_builds`, `build_likes`) are not mirrored. The first is an audit log of the source's verification work. The user tables are empty for anonymous users.

### Rating model (from the bundle)

```
outfield OVR = (4,163,817 + Σ round(stat) × w) / 1e6
  w: spe 15731, acc 12609, sta 5413, str 15288, con 21112, pas 10066, sho 9913, tac 9870
GK OVR = (4,165,000 + 500·(str+sta+spe+con+sho+tac) + 1000·(acc+pas) + 45600·gkh + 49400·gkr) / 1e6
card OVR = floor(exact OVR)
```

Applied to all 15,483 cards, this reproduces 15,436 of the published ratings (99.7%). The 47 mismatches are manual overrides in the source data. The app always shows the published `final_ovr` and uses the exact value for sorting and decimals.

The development model comes from the upgrade simulator module. Each card has 100 points. Raising a stat by +1.0 costs `coefficient` points:

| Stat | SPE | ACC | STA | STR | CON | PAS | SHO | TAC | GKR | GKH |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Cost | 1.576 | 1.2641 | 0.5389 | 1.5298 | 2.1145 | 1.0077 | 0.9892 | 0.9866 | 4.9476 | 4.5596 |

Weight divided by cost is about 10,000 for every stat. So one development point buys about 0.1 OVR wherever it goes, and the stat cap of 100 is the only real constraint. The Upgrade page says this in its copy.

## Request path

```
Browser ──▶ Vercel (cle1) ──▶ Next.js server components / route handlers
                               │
                               ├─ L1 in-memory LRU (per warm instance, ≤10 min)
                               ├─ L2 Upstash Redis (shared tier only)
                               └─ Neon Postgres (HTTP driver, us-east-2)
Images ──▶ /api/photo/[id] ──▶ Neon bucket `media` ─(miss)─▶ CDN fallback
          (edge-cached 30 days, immutable)
```

## Caching

These latencies were measured from production in `cle1`:

| Service | Latency |
| --- | --- |
| Neon | about 7 ms per query |
| Upstash | about 190 ms per command (the Redis database is in another region) |

A Redis read therefore costs more than the indexed Postgres queries it would replace. `cached(key, ttl, loader, tier)` follows from that:

- **`memory` (default)**: used for cheap indexed reads such as search, player pages and rosters. This tier is L1 only.
- **`shared`**: used for expensive aggregates such as facets, team and nation summaries, version counts, best XI autofill and similar players. These go through L1 and then Redis.

Redis writes happen after the response via `after()`, and Redis failures fall back to the loader. Every key is namespaced by `DATA_VERSION`, so bumping that value invalidates everything after a re-seed.

If the Upstash database is recreated in `us-east-1` or `us-east-2`, Redis drops to single-digit milliseconds. More reads could then move to the shared tier.

## Database

`db/schema.sql` is idempotent. The main points:

- Stats are denormalised into columns (`spe` … `gkh`) so stat filters and sorts use plain b-tree comparisons.
- `search_text` holds an accent-folded, lower-case string with a `pg_trgm` GIN index. It makes "odegaard" match "Ødegaard".
- User-generated tables (`squads`, `player_reviews`) are kept apart from reference data. The seed never touches them.

## Security

- Every write endpoint validates input with zod and is rate limited per IP with Upstash.
- Reviews are stored per player against a hashed IP + user agent, with no raw IP kept. A repeat post from the same client replaces the earlier review.
- Vercel only gets the object-storage endpoint (public read). The S3 write credentials stay out of the runtime.
- Security headers are set in `next.config.ts`.
