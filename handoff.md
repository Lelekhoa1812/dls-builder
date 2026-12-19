# Handoff: DLS squad-builder chat assistant

_Written: 2026-12-19. Focus for next session: general continuation, with the open defects in section 4._

**Start here:** Everything is committed and deployed. HEAD is `5aea88f` on `main`, and production (`https://dls-builder-xi.vercel.app`) serves the deployment `dls-builder-k92ifpia1` (Ready, checked 200). The first action is to decide with the user which open defect to fix next (section 5). Nothing is half-done.

## 1. Goal & Scope
- Objective: keep improving the DLS Builder's AI squad assistant (`/squad-builder`, chat panel) so that filters shown in the picker match what the assistant searched, and so that whole-XI requests are built correctly in one pass.
- In scope: `src/lib/chat/*`, `src/components/squad/ai/ai-chat.tsx`, `src/components/squad/squad-builder.tsx`, `src/app/api/chat/route.ts`, tests in `tests/`.
- Out of scope: the player database, pricing, anything in another repo.
- Constraints from the user: Australian English. Confirm before commit, push or deploy. Do not change the user's real squad or chat in their Chrome without asking. Local QA uses the isolated browser pane. Attribution: the harness asked for a Haiku co-author trailer on commits; a later user skill said never to add one. The recent commits carry the trailer. Confirm which rule the user wants.

## 2. Current State & Changes Made
- Commits this session, newest first:
  - `5aea88f` optimize_xi tool, route phase gate, ordered picker mirror, empty apply guard, prompt trim.
  - `dfdf2a9` mirror `plan_lineup` and `build_squad` filters into the picker.
  - `c3e4428` rewind and edit restore the picker filters; failed searches leave the picker alone.
  - `f5c66b1` mirror the assistant's search filters into the picker (earlier in the session).
  - `a183421` copy buttons; `02e4fc2` rewind and edit.
- New files: `src/lib/chat/optimize.ts` (Hungarian assignment, `solveFormation`, `optimizeXi`, `namesSpeedAndOvr`), `tests/optimize.test.ts`.
- Key edits:
  - `src/lib/chat/server-tools.ts`: `optimizeXiPlan` (builds the pool with OVR and SPE sorts per position group, dedupes by person), `optimize_xi` tool, `ToolContext.xiBalanced`.
  - `src/app/api/chat/route.ts`: `xiPhase()` gate (after `optimize_xi`, only `apply_lineup`; after that, `toolChoice: none`), sets `toolCtx.xiBalanced`.
  - `src/components/squad/ai/ai-chat.tsx`: `MIRRORED_TOOLS` set, `serialQueue` for picker updates, rewind restores picker snapshots.
  - `src/lib/chat/client-tools.ts`: `serialQueue()`, `mirrorSearchToPicker` falls back when name lookup fails, `apply_lineup` refuses an empty call.
  - `src/lib/chat/prompt.ts`: XI rule (call `optimize_xi` once, then `apply_lineup`), post-build loop scoped to `build_squad`.
  - `src/lib/chat/schemas.ts`: `optimizeXi` input schema.
- Git/environment: branch `main`, clean tree at `5aea88f`, remote `origin` = `github.com/Lelekhoa1812/dls-builder`. Dev server was started with preview `dev` on port 3100 (stop it with preview_stop if no longer needed). Tests run with `npm test` (52 pass).


### Chat assistant hardening (uncommitted, this session)
- Filters: name starts/ends, name length, first/last name, weight, jersey, birth month, secondary position, max stats, weighted `mix` sort, exclusions (`notTeam/notCountry/notCard`), `onePerPlayer`.
- New tools: `web_read`, `analyze_players`, `player_history`, `similar_players`, `version_movers`, `what_if`, `plan_task`; `web_search` is budgeted (6 per context, 4 per request) and links names to DB cards (`src/lib/chat/web.ts`).
- Optimiser (`optimize.ts`): exact per-formation Hungarian plus min-cost flow for per-club/country caps; locks, excludes, emphasis stats; `optimize_xi` / `what_if` solve every formation. Default objective is speed/OVR balanced (0.5); pass `speedWeight: 0` for pure OVR (about 88.8 vs 88.2 balanced).
- Harness: playbooks (`playbooks.ts`), per-request tool gates (`gates.ts`: read-only asks withhold edit tools, solve/apply phases, web budget), plan progress hints.
- Known: after a client "[retry]" nudge the model can wander (swap_slot loops) because the XI phase resets; FreeRouter 429s under parallel load.

## 3. Key Decisions & Rationale
- Whole-XI builds use an exact assignment per formation, not greedy slot filling. Why: the greedy planner could not trade speed against OVR and could not compare formations. Source: `src/lib/chat/optimize.ts`, `tests/optimize.test.ts` (brute-force check of `assign`).
- The objective is `speedWeight x SPE + (1 - speedWeight) x OVR - fit penalty` (natural 0, secondary 2, adapted 5). Why: one linear objective makes the tradeoff table (weights 0, 0.5, 1) meaningful.
- SPE is stored ten times the displayed value. `speOf()` divides by 10 so it sits on the OVR scale. Source: `src/lib/chat/optimize.ts`, test "speedOf reads the stored SPE on the same scale as OVR".
- A request that names both speed and OVR forces `speedWeight` 0.5 in code, not only in the prompt. Why: the model chose 1 in two runs even after the prompt said otherwise. Source: `namesSpeedAndOvr` in `optimize.ts`, `ctx.xiBalanced` in `route.ts`.
- Picker mirror updates are serialised. Why: each mirror awaits a name lookup, so a slow earlier search could overwrite a later one. Source: `serialQueue` in `client-tools.ts`, used in `ai-chat.tsx`.
- Prompt length is guarded at 20,500 characters by `tests/chat.test.ts:124`. The prompt is at about 20,494. Any prompt addition must cut text elsewhere.

## 4. Failed Attempts & Gotchas
- A prompt-only fix for the speed weight failed: the model still chose 1 and then ran searches and `build_squad` after `optimize_xi`. The code gate in `route.ts` is what works. Do not rely on prompt wording for this.
- The first `optimize_xi` test fixture put SPE on the 0-100 scale, which hid the scale bug. Fixtures now store `spe * 10` (see `P()` in `tests/optimize.test.ts`).
- The picker's chat panel covers the picker's filter row at a 1383px window width. It looks like "filters not applied". Not fixed (see open defects).
- Local dev server logs once showed `namesSpeedAndOvr is not defined` and `optimize_xi` unavailable. Both came from a build before the import was added. Re-check the logs before you trust them.
- The isolated browser pane (`seed`/`tab-1`) keeps `dls:ai-chat:v1` and `dls:ai-chat-squads:v1` in localStorage. Clear both before each QA run. The user's own Chrome tab was used read-only for checks: no squad changes were made there.

**Open defects (confirmed, not fixed):**
1. The open chat panel covers the picker's filter row on narrow windows. Needs a layout decision from the user: move the chat left, or keep the picker visible.
2. A search with several positions (for example RB and LB) shows only the first position in the picker (`pickerParams` uses `input.pos?.[0]`, `src/lib/chat/client-tools.ts`).
3. Unmatched team or country names are dropped from the picker silently.
4. The squad summary can misstate roles: it said the GK was "the only filled outfield player". Prompt or summary wording, not data.
5. On an unknown club name, the assistant ran about 10 web searches and never finished (seen in the isolated pane on prod and local).
6. Unverified: the failed-search skip. Verified on prod for "Could not match" (picker unchanged) but the reply looped.
7. Not diagnosed: the duplicated RW-search user turn seen locally earlier; the s5 conflict check; a stale snapshot if a send fails.

## 5. Next Steps
1. Ask the user to choose the layout fix for defect 1 (chat left, or picker visible). Then implement in `src/components/squad/ai/ai-chat.tsx` and `src/components/squad/squad-builder.tsx`.
2. Fix defect 2 in `src/lib/chat/client-tools.ts` (`pickerParams`): support multiple positions in the picker, or show "first of several". Add a test next to `tests/chat.test.ts`.
3. Run the XI request again on prod in the isolated pane, after clearing localStorage. Confirm one `optimize_xi`, one `apply_lineup`, speedWeight 0.5 with `weightNote`.
4. Only then ask about deploy. Deploy with `npx vercel deploy --prod --yes`, and check status with `npx vercel ls dls-builder --environment production`.

Definition of done: `npm test` passes (52+), `npx tsc --noEmit -p .` and `npx eslint src/components/squad src/lib/chat src/app/api/chat` are clean, and the user has confirmed the picker and XI behaviour on prod.

## 6. Relevant Files & Skills
- Inspect first: `src/lib/chat/optimize.ts`, `src/app/api/chat/route.ts` (see `xiPhase`, `toolCtx`), `src/components/squad/ai/ai-chat.tsx` (the mirror effect, `MIRRORED_TOOLS`, `pickerQueue`).
- Config and guards: `src/lib/chat/prompt.ts`, `tests/chat.test.ts:124` (prompt length).
- Reference: `src/lib/dls/formations.ts` (`FORMATIONS`, `slotFit`), `src/lib/dls/stats.ts` (stat keys).
- Skills/tools to load: `vercel:deploy` for deploys only if the user asks; otherwise None needed.
