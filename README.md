# DLS Builder

A Dream League Soccer player database and squad builder. Production: https://dls-builder-xi.vercel.app

- **Player database**: all 15,483 cards. You can filter by position, overall, card type, club, nation, height, age, foot, market availability and minimum per-stat values. Every filter lives in the URL, so any search can be shared.
- **Player pages**: show the exact (decimal) overall, an attribute radar, rating history across game versions, similar players and community reviews.
- **Upgrade**: plans a standard card's 100 development points for a chosen playing style. It says which coaches to use (Physical/Fitness, Technical or Goalkeeping) and what to aim for, accepts the stats of a part-upgraded card, compares a pinned plan and shares it by link. Sliders are there for manual what-ifs, and a coach chat can ask questions and set the plan up.
- **Builder**: 28 formations on a scaled pitch. You can drag and drop players, and each one shows how well they fit their position. Every change can be undone and redone, changing formation moves the same eleven to the roles that suit them, and opening a link never overwrites your own draft. Team ratings are split into ATT, MID, DEF and GK. The builder can fill a best XI automatically or prefill a club's squad. Squads can be shared with a saved link or a stateless link, or exported as a PNG.
- **Compare**: up to four players side by side, or two squads with line ratings, average stats and every position head to head.
- **Upgrade coach**: a second, smaller agent for the Upgrade page. The planner does every number; the model only picks the goal and explains it.
- **Squad assistant**: a chat that searches players and edits the squad. FreeRouter answers first; if it fails, other providers take over (see Local development).
- **Community**: signed-in players can publish a full XI, and anyone can search, like, compare or report squads. Saved squads get an Open Graph preview card.
- **Accounts**: optional username and password (scrypt hashes, hashed session tokens in an httpOnly cookie). Accounts have a public name (an email is never shown), password change, sign-out everywhere, a data download and deletion. Without an account the squad draft and favourites stay in the browser's localStorage, and guests can still save squads as share links.
- **Moderation**: reviews with links or contact details are held for review, obvious junk is rejected, and three distinct reports hide a review or a published squad until a moderator decides. Moderators work from `/admin/reviews`.
- **Favourites**: a shortlist that follows your account (or stays on the device for guests), with a feed of rating changes between game versions.
- **Public data**: the read-only player API is described in `/openapi.json`, and `/llms.txt` introduces the site to AI agents.
- **Other pages**: clubs, nations and a game-version changelog (risers, fallers and new cards).

## Stack

| Layer | Choice | Why |
| --- | --- | --- |
| App | Next.js 16 (App Router, React 19), TypeScript, Tailwind v4 | Server components render data-heavy pages with little client JavaScript |
| Database | Neon Postgres (`@neondatabase/serverless`, HTTP driver) | One round trip per query suits serverless functions. `pg_trgm` and indexes handle search |
| Cache | In-memory L1 per instance, plus Upstash Redis L2 for expensive aggregates | See [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md#caching) |
| Rate limiting | `@upstash/ratelimit` (sliding window) | Applied to every write, sign-in and the assistant. If Redis is down, an in-memory limit takes over |
| Media | Neon Object Storage bucket `media` (public read), served through `/api/photo/[id]` and `/api/crest/[id]` | Photos and crests have their own copy. If an object is missing, the routes fall back to the CDN |
| Hosting | Vercel, functions pinned to `cle1` (next to Neon us-east-2) | Pushing to `main` deploys automatically |

## Local development

```bash
pnpm install
```

```bash
pnpm dev
```

`.env` needs `DATABASE_URL`, `DATABASE_URL_UNPOOLED`, `UPSTASH_REDIS_REST_URL`, `UPSTASH_REDIS_REST_TOKEN` and the `AWS_*` variables that `neon deploy` writes for object storage. Set `ADMIN_USERNAMES` (comma-separated usernames) to give accounts access to `/admin/reviews`, `FINGERPRINT_SALT` to a long random value (it protects the hashes that identify guests), and `NEXT_PUBLIC_SITE_URL` to the public address. Apply schema changes with `pnpm db:migrate`.

The squad assistant uses these. Each key list is comma-separated, and only the ones you set are used:

| Variable | Use |
| --- | --- |
| `FREEROUTER_API_KEY` | First choice for chat and web search |
| `NVIDIA_NIM_API_KEYS`, `GEMINI_API_KEYS`, `OPENROUTER_API_KEYS`, `MISTRAL_API_KEYS`, `GROQ_API_KEYS` | Chat fallbacks, tried in this order |
| `TAVILY_API_KEYS` | Web search fallback |
| `FALLBACK_MODELS_<NAME>` | Optional: replaces one provider's model list, for example `FALLBACK_MODELS_NIM` |

A provider that fails rests for 30 seconds, doubling up to 5 minutes. Switching only happens before the first word of an answer. See `src/lib/chat/failover.ts`.

## Data pipeline

```bash
pnpm db:extract
```

This pulls every public table into `data/source/*.json.gz`.

```bash
pnpm db:seed
```

This applies `db/schema.sql`, which is idempotent, loads the snapshot into a separate `sync_stage` schema and then swaps it in with one transaction, so visitors never see a half-loaded database. It never touches user tables (squads, reviews).

The import refuses to run when a table's download is empty or more than 10% smaller than the live table, or when over 1% of cards no longer match the overall formula. If the shrink is real, run it with `ALLOW_SHRINK=1`.

```bash
pnpm media:mirror
```

This copies crests and player photos into the Neon bucket. It can be resumed if interrupted, and it fails when the host refuses many files instead of treating them as missing.

See [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) for how the source was reverse-engineered, the rating model and the caching design.

## Quality gates

```bash
pnpm lint
```

```bash
pnpm typecheck
```

```bash
pnpm test:unit
```

`pnpm test` also runs `tests/tools.test.ts`, which reads the live database.

```bash
pnpm build
```

`GET /api/health` checks Postgres, Redis and object storage end to end.
