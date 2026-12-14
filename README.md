# DLS Builder

A Dream League Soccer player database and squad builder. Production: https://dls-builder-xi.vercel.app

- **Player database**: all 15,483 cards. You can filter by position, overall, card type, club, nation, height, age, foot, market availability and minimum per-stat values. Every filter lives in the URL, so any search can be shared.
- **Player pages**: show the exact (decimal) overall, an attribute radar, rating history across game versions, similar players and community reviews.
- **Upgrade**: simulates spending the 100 development points, using the game's per-stat costs.
- **Builder**: 14 formations on a scaled pitch. You can drag and drop players, and each one shows how well they fit their position. Team ratings are split into ATT, MID, DEF and GK. The builder can fill a best XI automatically or prefill a club's squad. Squads can be shared with a saved link or a stateless link, or exported as a PNG.
- **Compare**: up to four players side by side.
- **Community**: signed-in players can publish a full XI, and anyone can like squads. Saved squads get an Open Graph preview card.
- **Accounts**: optional username and password (scrypt hashes, hashed session tokens in an httpOnly cookie). Without an account the squad draft and favourites stay in the browser's localStorage, and guests can still save squads as share links.
- **Moderation**: reviews with links or contact details are held for review, obvious junk is rejected, and three distinct reports hide a review. Moderators work from `/admin/reviews`.
- **Favourites**: a device-local shortlist with a feed of rating changes between game versions.
- **Other pages**: clubs, nations and a game-version changelog (risers, fallers and new cards).

## Stack

| Layer | Choice | Why |
| --- | --- | --- |
| App | Next.js 16 (App Router, React 19), TypeScript, Tailwind v4 | Server components render data-heavy pages with little client JavaScript |
| Database | Neon Postgres (`@neondatabase/serverless`, HTTP driver) | One round trip per query suits serverless functions. `pg_trgm` and indexes handle search |
| Cache | In-memory L1 per instance, plus Upstash Redis L2 for expensive aggregates | See [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md#caching) |
| Rate limiting | `@upstash/ratelimit` (sliding window) | Applied to review posts and squad saves |
| Media | Neon Object Storage bucket `media` (public read), served through `/api/photo/[id]` and `/api/crest/[id]` | Photos and crests have their own copy. If an object is missing, the routes fall back to the CDN |
| Hosting | Vercel, functions pinned to `cle1` (next to Neon us-east-2) | Pushing to `main` deploys automatically |

## Local development

```bash
pnpm install
```

```bash
pnpm dev
```

`.env` needs `DATABASE_URL`, `DATABASE_URL_UNPOOLED`, `UPSTASH_REDIS_REST_URL`, `UPSTASH_REDIS_REST_TOKEN` and the `AWS_*` variables that `neon deploy` writes for object storage. Set `ADMIN_USERNAMES` (comma-separated usernames) to give accounts access to `/admin/reviews`. Apply schema changes with `pnpm db:migrate`.

## Data pipeline

```bash
pnpm db:extract
```

This pulls every public table into `data/source/*.json.gz`.

```bash
pnpm db:seed
```

This applies `db/schema.sql`, which is idempotent, and upserts everything. It never touches user tables (squads, reviews).

```bash
pnpm media:mirror
```

This copies crests and player photos into the Neon bucket. It can be resumed if interrupted.

See [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) for how the source was reverse-engineered, the rating model and the caching design.

## Quality gates

```bash
pnpm lint
```

```bash
pnpm typecheck
```

```bash
pnpm build
```

`GET /api/health` checks Postgres, Redis and object storage end to end.
