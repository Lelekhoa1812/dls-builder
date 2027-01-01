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

Public pages without personal content are cached as HTML as well: home, clubs, nations, versions and player pages for an hour, seasons for ten minutes. Posting or moderating a review, renaming and deleting an account call `revalidatePath` for the player pages they change. The cache uses its own Redis client, because the rate limiter's `no-store` requests would otherwise make every page dynamic.

If the Upstash database is recreated in `us-east-1` or `us-east-2`, Redis drops to single-digit milliseconds. More reads could then move to the shared tier.

## Database

`db/schema.sql` is idempotent. The main points:

- Stats are denormalised into columns (`spe` … `gkh`) so stat filters and sorts use plain b-tree comparisons.
- `search_text` holds an accent-folded, lower-case string with a `pg_trgm` GIN index. It makes "odegaard" match "Ødegaard".
- User-generated tables (`squads`, `player_reviews`) are kept apart from reference data. The seed never touches them.

## Version changes

Stat changes are calculated from the stored snapshots (`player_versions`), not from the source's change table, which only covers the newest version. `src/lib/dls/version-diff.ts` holds the one rule for what may be compared: each complete snapshot is measured against the last complete one before it. Partial and whole-number lists are never compared, because rounding would look like changes. A new version needs no setup, but a new partial list must be added to `PARTIAL`.

## Season rewards

`src/lib/dls/rewards.ts` decodes the game's own reward data for passes, events and drafts. Three-slot arrays are counts of common, rare and legendary items; this was checked against the source's readable labels for every event that has them. Medal rewards are stored bronze first. Events need a final, points, a streak or wins depending on their type, but every draft counts wins, cups included. Unknown entry rules show as "Another rule shown in the game" rather than being dropped.

## Upgrade coach

`src/lib/dls/coach.ts` is the planner: targets first, then the rest of the budget in proportion to the chosen style's weights. The plan is drawn from the base card so that following it does not move its targets, and a target overall stops the spending there. `comparePaths` plans the same goal with each single coach and picks by targets met, then how many of the coach's four stats the style uses, then overall. The page and the chat both call it. `/api/upgrade-chat` runs a `ToolLoopAgent` (at most 8 steps) with `find_player`, `plan_upgrade` and `ask_user`; the browser applies each returned plan to the page, with Undo. The card's real stats and current plan are put in the instructions on every request, and `statedStats` drops any "current stat" the user did not name and type, because a small model was seen inventing both. `statedGoal` does the same for targets and the coach path, `heardStats` reads plain "speed is 92" statements itself, and a reply stops calling tools after two plans. The greeting and the suggested replies under each answer are built in the browser from the last plan, so they cost no model call and are always things the tool can do. When one card matches a name, `find_player` studies it: the page opens it, the chat shows a read built by `adviceFor`, and the page then asks its interview questions itself (the free model does not honour a forced tool call).

Coach groups and the random stat pick come from community guides, not from the publisher.

## Club shown on special cards

The source gives some special cards no club. `players.base_club` holds the club of the same person's standard card (same name, nation and birth date). It changes what is shown, not the club filters, so a squad is never filled with two cards of one player.

## Security

- Every write endpoint validates input with zod and is rate limited per IP with Upstash.
- Reviews are stored per player against a hashed IP + user agent, with no raw IP kept. A repeat post from the same client replaces the earlier review.
- Vercel only gets the object-storage endpoint (public read). The S3 write credentials stay out of the runtime.
- Security headers are set in `next.config.ts`.

## Squad assistant (AI chat)

The sparkle button on the Builder opens a chat that can search the whole database and edit the squad.

```
Browser (useChat) ──POST /api/chat──▶ ToolLoopAgent (AI SDK 7) ──▶ FreeRouter (OpenAI-compatible) ──▶ model
   │   ▲                                   │ server tools run here: search_players, get_players, lookup_names,
   │   └── streamed parts + tool calls ────┘ list_teams, explain_filters, list/get_formation, rank_formations,
   │                                          get_squad, suggest_for_slot
   └── client tools run in the browser against the live builder: apply_lineup, set_formation, remove_players,
       clear_squad, autofill_squad, show_in_picker, rename_squad, update_mission, and ask_user (interactive questions)
```

- **Provider**: `FREEROUTER_API_KEY` (required), `FREEROUTER_BASE_URL` (default `https://free-router-mauve.vercel.app/v1`), `FREEROUTER_MODEL`. Without a key `/api/chat` answers 503 and the chat says so.
- **Loop**: up to 12 model steps per request. Client tools have no server `execute`, so the request pauses, the browser runs the tool, then the chat resubmits automatically (capped at 36 tool calls per user turn, 40 enforced again on the server).
- **Mission**: `update_mission` stores the goal, success criteria and status in the browser. The agent checks its work with `get_squad`, then asks the user (`ask_user`) whether they are happy, and keeps going on their feedback until the status is `satisfied`.
- **Prompt cache friendliness**: the system prompt and tool list are constants. Per-request state (squad, mission) rides in a `[builder state]` block on the user's message, so the history is append-only and the provider can reuse its cached prefix on every request and step. Per-step usage, including cached tokens, is logged as `chat step`.
- **Context management**: the screen and the device keep the whole conversation. The copy sent to the model (`modelHistory`) folds old turns into a deterministic `[conversation summary]` (goals, answers, tool facts, squad changes) once it passes about 6.5k tokens, always at the same points, so later requests only append. Inside a tool loop, `prepareStep` shrinks all but the newest two tool results when the loop passes about 9k tokens. Stored and sent history is bounded (300 stored, fewer if the browser storage is full; 40 sent).
- **Durability**: the conversation and mission live in `localStorage` (`dls:ai-chat:v1`, `dls:ai-mission:v1`) and are repaired on load (interrupted tool calls become errors). "New chat" clears them.
- **Bounds**: 2,000 characters per message, 24 requests per minute per IP (Upstash), 55 s total per request, 1,800 output tokens per step.
- **Name matching**: clubs are stored abbreviated, so team, country and card names are fuzzily resolved (`src/lib/chat/match.ts`) and every search reports how each parameter was applied and resolved, plus which filter to drop when nothing matches.
- **Tests**: `pnpm test` runs unit tests and live-database tool tests (needs `DATABASE_URL`). Set `CHAT_MOCK=1` (never honoured in production) to drive the UI with a scripted stand-in model.

## Squad assistant: the user's own players

`optimize_xi` has three player pools: the whole database, `fromSquad` (only the XI and bench on the pitch) and `onlyPlayers` (names the user typed). The own-player pools solve all formations exactly and keep every player who does not start on the bench. `priority: "rating"` reduces the position-fit penalty to a tie-break, because the builder's squad overall is a plain mean of OVR. The route turns both on from the typed text (`aboutOwnPlayers`, `wantsMaxRating`) when at least 11 cards are on the pitch and no database filter is given. `rank_formations` and `set_formation auto` use the same exact assignment.

## Replies that outlive the page

All three chats keep working when their panel closes, the user moves page, or a phone suspends the browser. The chat routes record each reply's events in a Redis list (`src/lib/server/runs.ts`, kept 30 minutes) and no longer abort when the client disconnects; `GET /api/runs/{id}?from=N` replays and follows a reply, and `DELETE` stops it. The browser stores the run id before sending (`src/lib/chat/resumable.ts`) and picks the reply up on reload, on return to the page or when the network is back. Only Stop, New chat, Rewind and a newer message end a run early. Steps that run in the browser (changing the squad) wait until the page is running again, and are remembered so a replay does not repeat them. Without Redis, a disconnect ends the reply as before.

## OR and NOT in the assistant's searches

Plain filters are ANDed. `allOf`, `anyOf` and `noneOf` add groups of the same filters, one level of nesting deep, built into parameterised SQL by `buildWhere`. Groups are strict: an unknown field or an empty group is an error, because it would silently match every card. Page URLs cannot set them.

## Self-hosting behind a Cloudflare quick tunnel

`scripts/selfhost.sh restart` rebuilds and swaps only the app, so the address stays the same (the site is down for about a minute). `scripts/selfhost.sh start` builds the site, serves it on 127.0.0.1:3200, opens a free `trycloudflare.com` tunnel and keeps the Mac awake; `stop` and `status` do the rest. The address changes on every start, and nothing restarts after a reboot. Do not run `pnpm build` while it is serving: it replaces the files in use.

When `SITE_PASSCODE` is set (in the git-ignored `.env.tunnel`), `src/proxy.ts` puts an 8-digit passcode in front of every page and API except card images. "Forgot or reset" emails a random code to `SITE_RESET_EMAIL` over SMTP; using it replaces the passcode and signs other devices out. State (hashes and the cookie key) is in `.data/gate.json`; deleting it returns to `SITE_PASSCODE`.

A quick tunnel delivers a response only once it has ended, so on that host the chats follow the recorded reply with short requests (`polled` in `src/lib/chat/resumable.ts`) instead of a stream.

## Extra positions and former clubs

`data/enrichment/players.json` holds, per person (name and date of birth), the positions they have started in at least five times and the clubs they have played for. `scripts/seed.ts` merges it into the cards on every import: `sec_pos` becomes a comma-separated list and `past_teams` backs "Including ex-players". Keeper cards are never changed. `data/enrichment/legends.json` adds hand-researched positions, with sources, for special-card players the line-up data does not cover.

To rebuild it, download `players`, `transfers`, `game_lineups` and `clubs` `.csv.gz` from [transfermarkt-datasets](https://github.com/dcaribou/transfermarkt-datasets) (CC0) into a folder, then run `python3 -I scripts/enrich/build.py <folder>`, `python3 -I scripts/enrich/wikidata.py <folder>` (Wikidata, CC0, for people the dataset lacks) and `build.py` once more.

## Page agents

Scout (players, clubs, nations), Compare analyst, Update analyst (versions) and Rewards guide (seasons) share one route, `/api/agents/[agent]`, and one panel, `src/components/agents/agent-dock.tsx`. Each agent is a file in `src/lib/agents/` with instructions, tools and a page context; `meta.ts` says which paths it serves.

- Tools return an `AgentView` (players, figures, link, suggested replies) built from the database. The panel draws it, so names and numbers never depend on the model.
- The free model is weak at arithmetic and at tool input, so tools hand it finished figures and tolerate mangled arguments.
- To add an agent: add its entry to `meta.ts`, its file to `src/lib/agents/`, and register it in `registry.ts`.
- Limits: 30 messages a minute and 300 a day per IP, six steps and three tool calls per reply.
