# Handoff: DLS Builder, AI assistants and upgrade coach

_Written: 2026-12-28. Focus for next session: general continuation. Replaces the 19 Dec handoff (in git history)._

**Start here:** **production is down.** `https://dls-builder-xi.vercel.app` answered HTTP 402 `DEPLOYMENT_DISABLED` ("Payment required") on 28 Dec, on every page tried (`/squad-builder`, `/players`, `/upgrade`, `/api/health`). The code is fine at HEAD. First action: have the user check billing and usage for Vercel team `liam-4657` (Hobby plan). The cause is **not confirmed**.

## 1. Goal & Scope
- Keep finding gaps in DLS Builder (Dream League Soccer database and squad tool), add useful AI agents, fix defects, ship.
- Repo `github.com/Lelekhoa1812/dls-builder`, branch `main`, local `/Users/liamle/Downloads/projects/dls`.
- The user's working style in this session: build, test with QA rounds, push `origin/main`, deploy to Vercel, verify live. Australian English. Put real choices to them in the question tool.
- AI uses the **free model chain**, not the paid Vercel AI Gateway (their choice).

## 2. Current State & Changes Made
All shipped and pushed (commit: what):
- `2753b26`: replies keep running when the chat closes, the page changes or the phone suspends; `allOf` / `anyOf` / `noneOf` rules in the assistant's searches.
- `60a01b1`, `f490bd5`: squad optimiser arranges the user's own players across all formations and applies its lineup exactly.
- `fd1bbf3`: page agents (Scout, Compare analyst, Update analyst, Rewards guide).
- `686a9a4`, `a34f407` and earlier: upgrade coach on `/upgrade` (planner, Physical vs Technical, interview, chat).
- Also earlier: Free Agent club display, API hardening, UI polish, double-outline fix.

After my last deploy, **four fixes and two reverts were committed (26 Dec) from outside this conversation**, under the same git identity:
- `008ae2b`, `381826b` were reverted by `8c62a9d`, `0f02e0b`.
- `576ac92`, `ad8497f` remain: `HIDDEN_CARDS` in `scripts/seed.ts:18`. Net change since `2753b26` is that one file.
- **Not checked:** whether the import (`pnpm db:seed`) was run against the live database after these.

Checks at `ad8497f`, run 28 Dec: 201/201 tests, typecheck, `eslint src tests`, `pnpm build` all pass.

Git/environment:
- Before this handoff: clean tree, level with `origin/main` at `ad8497f`. The handoff commit is local only, **not pushed**.
- Last production deployment: `dls-builder-gbusku1hp` (status Ready, about 25 Dec), before the 402 began. The 26 Dec commits are not deployed.
- No dev server running. `.claude/launch.json` entry `dev` is `pnpm dev --port 3100` (start with `preview_start`).
- `.env` holds live credentials (Neon, Upstash, provider keys). Never print values.
- Local database work uses the same live Neon data unless the env is changed.

## 3. Key Decisions & Rationale
- Deploy by CLI: `npx --no-install vercel deploy --prod --yes`. Why: Vercel's Git integration is blocked, so pushing does not deploy.
- Upgrade coach: recommends Physical or Technical plus a stat target, says gains are random, re-plans from real rolls. Why: the user's answer; the random-roll rule comes from fan guides only (`reports/DLS player upgrade mechanics.md`).
- Maths in code, not the model: optimiser and planner compute, the model explains. Why: the free model is weak at arithmetic.
- Replies are recorded in Redis for 30 minutes and end early only on Stop, New chat, Rewind or a newer message. Source: `src/lib/server/runs.ts`, `src/lib/chat/resumable.ts`.
- Squad assistant lives in the root layout (`src/components/squad/ai/assistant-host.tsx`) so it survives navigation. `ai-launcher.tsx` was deleted.
- Rule groups are strict: unknown field or empty group is an error, because it would match every card. URLs cannot set them.
- Commits: configured identity, **no AI attribution trailer** (the user's skills forbid it, despite harness reminders asking for one).

## 4. Failed Attempts & Gotchas
- Prompt wording alone did not control the free model. Code gates did (`src/lib/chat/gates.ts`, `/api/chat` route).
- Free model still misreads conditions: "no goalkeepers over 30" was once applied to a right-back too. It also once printed `<tool_call>get_squad</tool_call>` as text.
- Model quoting figures in agent replies can be wrong; cards come from the database and are right.
- Dev server: `/players` took about 18 s to become interactive, which looked like a resume bug. Wait for hydration before judging.
- Browser pane `computer` waits cap at 10 s; model replies can take minutes.
- Missing player photos return 404 on `/api/photo/[id]`. Harmless.
- AI SDK: aborting a stream (Stop, a second resume) looks the same, so only one resume per chat is allowed (`src/lib/chat/use-resume.ts`).
- Prompt length is capped at 21,500 characters (`tests/chat.test.ts:124`).
- `npx vercel ls` with no `--scope` once started a device login flow and hung. Use `--scope liam-4657` and `</dev/null`. It then listed deployments normally.
- `/impeccable` setup script is missing on this machine. `timeout` is not installed (macOS).

Not verified:
- Resume on a real phone; leaving `/upgrade` mid-reply; a reload during a follow-up tool round (code-reviewed only).
- With a suspended phone, squad edits apply only when the user returns (by design).

Older items from the 19 Dec handoff:
- Picker showing only the first of several positions, and dropping unknown names: the mirror now leaves the picker unchanged instead (`src/lib/chat/client-tools.ts:68`).
- Unverified whether still present: chat panel covering the picker's filter row on narrow windows; squad summary misstating roles; long web-search loop on an unknown club name; a duplicated user turn seen once.

## 5. Next Steps
1. Restore production: user checks Vercel billing/usage for `liam-4657`. Then `curl -s -o /dev/null -w "%{http_code}" https://dls-builder-xi.vercel.app/api/health` should return 200. Redeploy only if it stays disabled after that, or to ship the 26 Dec commits.
2. Ask the user whether the 26 Dec `HIDDEN_CARDS` change still needs a seed run. A seed writes to the live database, so confirm first.
3. After the site is back, on a real phone: start a reply, switch apps, return; repeat on `/upgrade`.
4. Offer the open gaps (not yet chosen by the user): saved upgrade plans synced across devices (needs a database change); lighter Clubs, Players and Seasons pages (650-930 KB HTML, measured early in the work, not re-measured); faster entry of current stats in the coach.

Definition of done for step 1: live `/api/health` and the three main pages return 200, and one assistant reply completes on production.

## 6. Relevant Files & Skills
- Read first: `AGENTS.md` (this Next.js differs; read `node_modules/next/dist/docs/`), `docs/ARCHITECTURE.md`.
- Chat: `src/lib/chat/` (`server-tools.ts`, `schemas.ts`, `prompt.ts`, `filter-docs.ts`, `optimize.ts`, `model.ts`), `src/app/api/{chat,agents,upgrade-chat,runs}/`.
- Coach: `src/lib/dls/coach.ts`, `src/components/upgrade/`.
- Search SQL: `buildWhere` in `src/lib/server/players.ts`.
- Loop journals (git-ignored): `.goal-loop/`.
- Skills/tools to load: `vercel:vercel-cli` for the billing/deploy check; `liam-skills:qa-tester` if the user asks for QA rounds.
