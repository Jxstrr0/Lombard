# CLAUDE.md — Lombard

A Longlight Interactive game. First-person pawn shop sim set in Mostograd, a fictional 2010s Russian river city. Player stands at the counter, inspects items customers bring in, decides what they're worth, haggles, and runs one long career. Tone: warm slice-of-life with dark-comedy edges. Full crime layer (fencing, bribes, mob).

Repo settings are documented in `docs/00-REPO-SETUP.md`; don't change them from code. Read `docs/01-GDD.md` before touching gameplay. Read `docs/02-ARCHITECTURE.md` before touching code structure. Work from `docs/03-ROADMAP.md` milestone by milestone; do not start a later milestone's features early.

## Stack (fixed, do not change without asking)

- TypeScript, Vite, Three.js (latest stable). No framework for the game loop; plain classes and modules.
- UI overlay: plain HTML/CSS (no React). Game state drives DOM via a small render function per screen.
- Physics: none. Item inspection is an orbit camera on a single mesh, not a physics object.
- Save: IndexedDB via `idb` for autosave (localStorage fallback for settings only), plus a copy-paste **save code** for moving careers between devices, plus an opt-in **cloud backup** (Kelbo, Dec 8, 2026: free cloud saves in every game). It is off until the player turns it on in Settings → Cloud backup; then the three slots' codes, joined by `$` (`src/game/save/cloudCopy.ts`), go to Longlight's shared saves Worker at `https://saves.longlight.games/v1/lombard/` (source and tests in `Jxstrr0/Kelbo.Website` `.github/worker/saves.js`), and Restore from cloud runs every slot through `decodeSaveCode`. The cloud code lives in `lombard.cloud` on this phone only: never in a save, a code or a request body (`src/persist/cloud.ts`). No accounts, no other sync.
- Assets: glTF (.glb) with Draco compression; textures KTX2 (Basis) where possible, otherwise WebP. HDRI environment from Poly Haven (small 1k version).
- Hosting: GitHub Pages at `https://lombard.longlight.games/` (the custom domain; the old `https://jxstrr0.github.io/Lombard/` address forwards there; Vite `base: './'`, relative, so the build works at any address), deployed by a GitHub Actions workflow using the official Pages deploy actions (Pages source = GitHub Actions). Static. No server, no API keys, no backend. All dialogue and content is authored data in `src/data/`.
- Tests: Vitest for pure logic (appraisal, haggling, economy, RNG). No tests for rendering.
- Shop lighting: Blender (headless, Python-scripted) bakes a Cycles lightmap in GitHub Actions. No one opens the Blender UI as part of the pipeline. See `docs/04-ASSETS.md` § Bake pipeline.

## Longlight Supporter perks (Kelbo, Dec 8, 2026)

`src/persist/supporter.ts` is the studio's Supporter check: it asks `https://account.longlight.games/api/me`, which answers only yes or no (never an email), and keeps a yes in `lombard.supporter` on this phone so the perks show offline (60 days while signed out, because Safari may end the sign-in after about a week; a signed-in "no" clears it). Never in a save, a code or the cloud copy. Supporters see a December wall calendar on the pier between the window and the door, a round "Спасибо! Thank you" sticker on the window and a brass service bell on the counter (`src/render/supporterProps.ts`, real-time objects over the bake, so the bake stays the same for everyone), plus a thank-you badge on the title and in Settings (`supporterBadge` and `supporterLine` in `src/ui/screens/title.ts`; the sign-in link is in Settings only). Everyone sees "Thanks to everyone who supports Longlight." Looks only: never gate anything that is free.

## Anonymous play counts (1.10.0.0, Kelbo, Dec 11, 2026: PostHog play counts in every Longlight game, the way Prairie Engine Works does it)

`src/persist/analytics.ts` sends short notes to PostHog in its cookieless mode (nothing stored on the phone for it, no id, IP thrown away; no SDK and no new dependency, the file builds each POST to `https://us.i.posthog.com/i/v0/e/` itself, a beacon when the page is hidden or closing): `$pageview`, `game_ready {load_s}` (the loading screen lifts off the title, `boot` in `src/main.ts`), `game_started {how, first}` (Continue, a new career or a loaded code from the title: `started` in `src/main.ts`), `day_closed {day, in_profit, fps, tier}` and `career_ended {how, fps, tier}` (the store subscriber in `src/main.ts`), `support_tapped {from}` (one capture-phase listener on the Support Longlight links) and `$pageleave {fps, tier}`, each with the version, seconds played and the base facts (address without query, browser and device kind, screen size, language, time zone, the page you came from). `cleanProps` lets through numbers, true or false and short plain words only: never send a save, a save or cloud code, the shop's name or anything typed, and never add an id. Batched 1.5 s after the first note, at most 400 a visit; offline or blocked notes are dropped, never kept. Sent only from lombard.longlight.games: off on itch.io (`onItch`), off on any other host (local, previews), and off when Settings › Help and about › Play counts is Off (`lombard.analytics`, "off" only; nothing stored while on). It is not a save key: careers live in IndexedDB and save codes, backup files and the cloud copy are built from the career alone. `fps` (1.16.1.0) is one word for how smoothly the shop ran, "smooth", "okay" or "slow": `Smoothness` in `src/render/pace.ts` counts the frames the draw loop drew anyway while a career or the daily is in play, a second at a time, against what the pacer was trying to draw then (60 a second at full speed, about 30 quiet, about 15 covered), and takes the middle second (85% or more is smooth, 55% okay, under that slow; left out under five seconds). On `day_closed` it is that day's, on `career_ended` and `$pageleave` the whole visit's so far. `tier` is the graphics tier, "low", "mid" or "high". Never a frame count or a device detail. No screen recordings, no autocapture, no person profiles. A new note or a new fact on one needs the studio's privacy page (`privacy.html` in `Jxstrr0/Kelbo.Website`) kept true. The numbers live in PostHog, never in this repo.

## Five at the counter, the daily (1.14.0.0, Kelbo, Dec 25, 2026)

Five sellers a day from the phone's calendar day, the same for everyone; day #1 is Dec 24, 2026. `src/game/daily.ts` (pure) builds the day, scores it and plays the "house" to beat; numbers are in `tuning.daily`. The day is a throwaway GameState marked `state.daily`, played on the ordinary reducer and counter screens with no active slot, so nothing is autosaved; `nextCustomer` starts each visit on its own seed. `src/ui/screens/daily.ts` is the card before and the sheet after. `src/persist/daily.ts` keeps `lombard.daily` on this phone only, always read through `tidyDaily`: results by day, and the first try under way as a list of actions that is played again on return. The first try counts; later ones are practice. Changing items, walk-ins, haggling or `tuning.daily` changes the day for everyone who hasn't finished it, so do it knowingly. Its only play count is `game_started` with `how` "daily". No leaderboard.

## Start screen (Kelbo, Dec 8, 2026: one start screen layout in every Longlight game, each keeping its own look)

`src/ui/screens/title.ts`: the brand, one big button (Continue with slot, shop and day, or Open the shop on a first visit, which starts a career in the first empty slot), Five at the counter and the three career slots (Lombard's own part), then the row every game shares, **Saves** (opens the title's Saves sheet: load a save code or backup file, cloud restore; a dot shows how safe the careers are, the same count as Settings' Saves badge, `savePlaces` in `settings.ts`), **Settings** and **Help** (how the shop works in four steps), in that order, and one studio line that links to longlight.games (with the Supporter badge above it for Supporters). Keep new title buttons out of the shared row.

## Target devices (priority order)

1. Phone, portrait, touch. Must run at 30+ fps on a mid-range Android (2021-era) in Chrome. This is the primary target.
2. Phone landscape.
3. Desktop browser, mouse + keyboard.

Design every screen portrait-first. Landscape and desktop adapt from the portrait layout, not the reverse.

## Performance budget (phone)

- Shop scene: under 150 draw calls, under 300k triangles visible, under 60 MB of textures decoded in memory.
- Lighting: one baked lightmap for the static shop plus one environment map. At most 2 real-time lights (counter lamp, window fill). No real-time shadows on phone; use baked shadows and contact-shadow decals.
- Items in inspect mode may use higher-res textures (loaded on demand, unloaded after).
- Total first load under 15 MB. Lazy-load item models per category.
- The 3D shop is drawn only as often as it needs to be, to spare the battery (1.16.0.0, `src/render/pace.ts`): every frame for a touch or someone walking, 30 a second when quiet, 15 behind the ledger, the paper, Settings or the shop sheet. Something new that moves the camera or an item by itself calls `stir()` in `src/main.ts`; a new screen that lies over the shop goes in `COVERED` there.
- Measure with `stats.js` in dev; a `?perf=1` query flag shows the overlay (frame rate, tier, draw calls, triangles, texture memory). `?fps=1`, the address every Longlight game shares, is its one-line form (frames a second, "resting" when the pacer draws less on purpose, and the tier), small enough to play with.

## Conventions

- `src/game/` is pure logic and must import nothing from `three` or the DOM. Everything in there is unit-testable.
- `src/render/` owns Three.js. `src/ui/` owns the DOM. They read from the game state and dispatch actions; they never mutate state directly.
- All gameplay numbers (prices, probabilities, reputation deltas) live in `src/data/tuning.ts`, never inline.
- RNG is seeded (`src/game/rng.ts`). Never call `Math.random()` in `src/game/`.
- Item, customer, and story content are JSON/TS data files in `src/data/`, validated by Zod schemas in `src/game/schema/`.
- Keep commits small and scoped to one roadmap task. Commit message format: `M2: add haggling state machine`.
- After every milestone, update `docs/03-ROADMAP.md` status and add any new decisions to `docs/05-OPEN-DECISIONS.md` (resolved or open).

## Versions

- The game version has four numbers, Major.Minor.Patch.Build (for example `0.1.0.0`), the same scheme as every Longlight game. It lives in the `VERSION` file at the repo root; `vite.config.ts` reads it as `__GAME_VERSION__` and the build fails if it isn't four numbers.
- It shows in the corner build number (`v0.1.0.0 · <sha> · <date>`) and in the Settings footer. The short commit hash and date stay so a fresh deploy is easy to spot.
- Bump rule: **Major** = overhaul, **Minor** = a milestone or feature batch, **Patch** = a fix, **Build** = a republish with no gameplay change. Bump `VERSION` in the PR that makes the change.
- `.github/workflows/publish-release.yml` publishes a GitHub Release (`v<version>`) whenever `VERSION` changes on `main`; the studio site reads that release for this game's version number and "what's new" line. Free, no keys, and it doesn't touch the deploy.
- `package.json` keeps a three-part semver (`0.1.0`, npm requires it); it isn't shown to players and doesn't need to track `VERSION`.

## Look (1.12.0.0, Kelbo, Dec 22, 2026: he picked "Pawn ticket" of three mock-ups)

Every menu, sheet and button is the shop's own paperwork: ticket paper, red stamp ink, ruled lines, square corners. Every colour is a variable at the top of `src/style.css`:

- **On paper:** `--paper` `#FBF7EC` (cards, buttons, fields), `--stock` `#EFE7D4` (sheets and the start screen's ticket), `--manila`, `--rule` (hairlines), `--ink` `#2A241C` (text), `--ink-soft` (quiet text), `--ink-red` `#9E2B1F` (main buttons, section labels, warnings), `--ink-green` (safe, sold).
- **Straight on the 3D shop:** `--on-scene`, `--on-scene-soft`, `--on-scene-warn`. Never ink text on the scene, and never on-scene text on paper.
- **Fonts, self-hosted from Fontsource:** Bitter 800 (`--slab`: the name, sheet headings, main buttons), PT Sans (`--font`: everything else) and PT Mono (`--mono`: tickets, prices, codes). All three have Cyrillic.
- No text under 0.75rem (12 px), and sizes in rem so they follow the text size setting (`tests/textSize.test.ts`). A disabled button stays readable: tan with a dashed edge, never faded. Anything to tap is at least 44 px.
- Corners are 3 px; no pills, gradients or glows on paper. One red button per screen.
- **Longlight's own colours** (clay `#D97757`, purple `#7B3FC4`, `--studio`) are for studio pieces only: the Supporter badge and sign-in, the Support Longlight link and the logo.
- The app icon (`public/icons/icon.svg`, then `node scripts/make-icons.mjs`) is the ticket with the pawnbroker's three balls.
- Write player text plainly and short, without em-dashes.

## Content rules

- Fictional city, fictional businesses, fictional people. No real brand names on items; use plausible invented ones (see `docs/01-GDD.md` § Brands).
- Crime content is allowed (stolen goods, bribes, organized crime pressure, fencing) and should feel like real consequences, not a power fantasy.
- No sexual content. No real-world political figures. Violence stays off-screen (threats, aftermath, news).
- Every third-party asset goes in `ATTRIBUTION.md` with source, author, license, and URL, even for CC0. See `docs/04-ASSETS.md`.

## Commands

- `npm run dev` — Vite dev server
- `npm run build` — production build to `dist/`
- `npm run test` — Vitest
- `npm run lint` — ESLint + typecheck
- `npm run shots` — headless build + Playwright screenshots (portrait phone, landscape, desktop) into `shots/` for self-review before pushing
- Bake (from M3): the `bake` GitHub Actions workflow, `workflow_dispatch` with input `quality: preview | full`; also runs on changes to `bake/`

## Workflow rules

- Kelbo reviews on a phone via GitHub Pages and does not run anything locally. Every change must be reviewable from the deployed build.
- Before pushing, run `npm run test`, `npm run lint`, and `npm run shots`, and look at the screenshots yourself. Don't push a build you haven't seen.
- The build number (short commit hash + date) is shown small in a screen corner so Kelbo can tell a fresh deploy from a cached one.
- **Merging on green is allowed** (Kelbo, 2026-11-18). Work on a branch and open a pull request into `main`; once the `deploy` workflow's check on the pull request is green and you have looked at the screenshots, merge it yourself without asking (squash is fine), then check the deploy to Pages went green and the live build number changed.

## Things not to do

- Do not add a backend, ads, payments, accounts, or external API calls. Lombard is free forever. The exceptions are Cloudflare Web Analytics (Kelbo, Nov 12, 2026): the cookieless beacon at the end of `index.html` counts visits and load speed, the anonymous PostHog play counts above (Kelbo, Dec 11, 2026), the opt-in cloud backup above (Kelbo, Dec 8, 2026), and the Longlight Supporter check above (Kelbo, Dec 8, 2026). Add no other analytics.
- Do not introduce a UI framework.
- Do not use real-time shadows or post-processing on the phone path without a perf measurement showing it's affordable.
- Do not invent item values or probabilities inline; add them to data/tuning files.
- Do not expand scope beyond the current milestone. Park ideas in `docs/05-OPEN-DECISIONS.md` § Parked.

## Studio catalogue

`LONGLIGHT-STUDIO.md` (repo root) covers every Longlight game: looks, names
already taken, storage and cache prefixes (kept from the shared-origin days), a reuse map and
improvement ideas. Read it before pitching new ideas, names or looks, and
before building a system another Longlight game may already have. This file
wins where the two disagree. Don't edit the copy here: the master is
`.github/LONGLIGHT-STUDIO.md` in Jxstrr0/Kelbo.Website; it gets recopied.

## Reuse first, keep it lean

A preference, not a hard rule (Kelbo, 20 December 2026: fewer tokens spent and less code to look after).

- Before writing something new, look for what the repo already has: an existing helper, table or module, the language's standard library, or a built-in browser or platform feature.
- Add no new dependency, package, CDN script or outside service without a reason written in the PR.
- Make the smallest change that does the job. Don't refactor or tidy beyond the task.
- For bigger changes (a new feature, or edits across several files, not a one-liner), run `/simplify` on the diff before opening the PR.
