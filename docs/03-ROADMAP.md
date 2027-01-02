# 03 — Roadmap (Lombard)

Work one milestone at a time. Each has a definition of done. Update the status line as you go.

## M0 — Skeleton (status: done Nov 5, 2026; phone check passed: 60 fps, occasional dips to 58–59)

Goal: a page loads on a phone and shows the shop.

- Vite + TS + Three.js project with the folder layout from `02-ARCHITECTURE.md`.
- ESLint, Vitest, `deploy.yml` GitHub Actions deploy to Pages on push to `main`.
- Build number (short SHA + date) shown small in a screen corner.
- `npm run shots` (Playwright screenshots at phone/landscape/desktop sizes) for self-review before every push.
- Placeholder shop: a boxy room built from primitives, a counter, env map lighting from a Poly Haven HDRI.
- Counter camera with idle sway. Quality tier benchmark stub.
- `GameState` type, reducer skeleton, seeded RNG with tests.
- Portrait HTML overlay with a dialogue strip and three buttons that dispatch actions.

Done when: deployed URL loads on a phone at 30+ fps with the perf overlay visible.

## M1 — The counter loop, ugly (status: built; awaiting the 5-day phone playtest)

Goal: play one day with placeholder art.

- Item definitions: 10 items across 3 categories (gold jewelry, Soviet watches, phones), each with tells and at least one fake profile. Item models are primitives or Kenney-style placeholders.
- Inspect view: orbit, zoom, 3 tools (loupe, scale, magnet), findings cards.
- Offer view: estimate entry, offer number pad, buy / pass.
- Haggle state machine with temperaments, approaches, tests under fixed seeds.
- Walk-in customer generator (no regulars yet), 8 customers per day, queue patience.
- Day end ledger, autosave to IndexedDB, continue career.
- Save code: copy and load in settings, with migrations and a size test.

Done when: a tester can play 5 days on a phone, lose money on fakes, and make money on real gold.

## M2 — Shop and economy (status: built; simulator criteria met, awaiting phone playtest)

- Display slots, drag items into cases, tag pricing, walk-in buyers who haggle.
- Pawn loans with interest and redemption.
- Rent, expenses, first upgrades (acid kit, reference book tiers, better case).
- Specialist retainers: 2 specialists (jeweler, watchmaker) with accuracy, honesty, relationship, call allowance.
- Career start: name-your-shop screen (default Lombard No. 7), short intro scene, leftover inventory from the previous owner.
- 30 item definitions across 6 categories. Demand by season.
- Headless simulator and first tuning pass.
- News screen at day start (demand hints only).

Done when: the simulator shows a careful policy growing ~15%/month and a careless one busting by day 40.

## M3 — Real art pass (status: in progress. Task 1, the bake pipeline, is done: Kelbo triggered bake #5 from the GitHub app and it deployed as build 6c45ea1. The 30 item models are done (PRs #7–#12). Room layout locked Nov 5 (layout v2: glass counter and cases, back room). Shop dressed and lit (option B, full bake). Next: the customer A/B test, audio, quality tiers)

- **First task: bake pipeline end to end on a grey box.** `bake/layout.json` with the placeholder room, `bake/bake.py`, and `.github/workflows/bake.yml` (download + cache Blender, preview and full quality, gltf-transform optimize, commit outputs). Wire the lightmap into `scene.ts` on `uv1`. Done when a preview bake triggered from the GitHub mobile app lands in the deployed build. ✅ Done (bake #5 → 6c45ea1).
- Lock the room layout with Kelbo from preview-bake screenshots before dressing it (layout changes after this mean rebakes). ✅ Locked Nov 5 with Kelbo's changes: glass showcase counter, a low glass case behind it to the player's right, a freestanding glass case on the floor, and a storeroom off the wall to the player's left (see 05).
- Head look at the counter (Kelbo, Nov 5): drag to turn the head while the eye stays put (full yaw, pitch −55°…+50°); double tap, a new customer, inspect and the portrait offer view recentre it; reduce motion = no inertia and an instant recentre; `?look=<yaw>,<pitch>` for review. Tapping the item on the mat now opens inspect too. ✅ Done.
- Canal view through the window and door (Kelbo asked for a better river): scripted Cycles render from the eye on a lens-matched plane, moving water, day-clock tint. ✅ Done.
- Life outside the window (Kelbo: "animated and more alive"): passers-by, traffic on the far road, a boat with a wake, pigeons (one lands on the sill), drifting clouds, lamps and windows at dusk by season, seeded daily weather (rain on the glass, snow, a frozen canal). ✅ Done (Nov 6).
- Dress the shop: CC0 props, Poly Haven / ambientCG materials, deliberate clutter and slight misalignment (scripted jitter) so it doesn't look procedurally tidy. Surface textures ✅ (ambientCG colour maps on the room's surfaces). Props ✅ first pass (22 Poly Haven models, lighting baked per vertex). Clutter ✅ (a second wave of 29 props replacing the placeholder boxes).
- Lighting pass with Kelbo on preview bakes (warmth, window light, dark corners), then one full bake. ✅ Kelbo picked option B (warm evening, lit wall cases) on Nov 5; full bake run. Glass cases, shelves, lamp, window with a canal backdrop card.
- First 30 items as real models, Draco + KTX2 pipeline. Decided Nov 5: scripted in Blender (`art/items/`), since CC0 sources had almost nothing usable. **Done:** all 30 defs have a scripted glb (coins #7, gold #8, watches #9, militaria #10, phones #11, cameras #12). Review any one on the phone with `?gallery=1&item=<id>`.
- Customer representation decided (Plan A rigged models vs Plan B portrait cards) after a 1-day test of what CC0 humanoids look like in-scene on phone. ✅ Kelbo picked Plan A with Microsoft Rocketbox (Nov 5); a 25-person cast now plays the walk-ins.
- Audio: ambience, door, counter, tools. ✅ 13 CC0 sounds from OpenGameArt (Kenney, rubberduck, laleksic, ignasd, randommind, LEGIT Audio) plus two generated tones, ~387 KB, plain WebAudio keyed to state changes, Sound on/off and an ambience level in Settings.
- Shop life (Kelbo, Nov 6: make the store feel alive): wall clock on shop time, window light that moves with the day (passers-by, cloud), dust, a flickering storeroom tube, steaming tea on the counter. ✅ Done (`src/render/life/`, `?life=0` to compare, `?time=HH:MM` to set the room's time).
- Quality tiers wired and measured on a real mid-range Android. Tiers ✅ wired (Settings → Graphics, Auto, `?perf=1` readout). Kelbo's phone: a smooth 60 fps (Nov 6), so the tiers were raised (High = native resolution) and customers now walk in and out, with pauses between them.

Done when: screenshots look like a real shop and the phone still holds 30 fps.

## M4 — People and story (status: done Nov 6. 20 regulars on their own schedules; story engine with the Medals, Dubai Rolex Guy, Student's Laptop and Protection (first half) arcs and the five specialists' small arcs; reputation by group, shoplifting and security; title screen and career slots; on the Kelbo.Website hub)

- 20 regulars with schedules, memory, and dialogue. Ordinary regulars ✅ (Nov 6): Zinaida plus 15 more on their own schedules (see 05); the arc characters come with their arcs.
- Remaining 3 specialists (militaria, antiques, electronics) with their small arcs. Specialists ✅ (Nov 6): Gennady Shurygin (militaria), Stanislav Lyubimov (antiques, icons, instruments), Zhenya Kroshkina (phones, cameras, electronics) are in the Office next to Faina and Ilya. Arcs ✅ (Nov 6): all five small arcs run on the story engine (`src/data/stories/{faina,ilya,gennady,stanislav,zhenya}.ts`), with phone-call and morning-paper beats, retained-months and call-event conditions, specialist effects in `tuning.specialistArcs`, and the released-specialist rule (see 05). Stanislav's fourth beat (the icon through your books) waits for Volkova in M5.
- Story engine and 4 arcs: Grandmother's Medals, Dubai Rolex Guy, The Student's Laptop, Protection (first half). Dubai Rolex Guy ✅ (Nov 6): Edik Sorokin, three Dubai fakes, then Ramil's real Rolland to pawn; how you treated him decides whether he asks you to look properly or you can wave it away (see 05). The Student's Laptop ✅ (Nov 6): Fedya Ryabov pawns the same Tosaki three times, redeems twice, and asks to renew the third; renew → graduation and he sells it to you, refuse → forfeited to the safe. Engine: `same` items, redeem plans, the `pledge` condition, the `renew` effect, save v6 (see 05). Protection (first half) ✅ (Nov 6): Zhora asks for the previous owner (Gusev) and his IOU in week 1, Eduard Lvovich offers "insurance" in weeks 2–3 (accept, haggle, refuse); paying adds a monthly Insurance expense (10%/8% of the till's net takings, 4,000 ₽ minimum); refusing brings glue in the lock and then the bakery fire story. It ends on a cliffhanger either way (the box off the books, or "next month I'll ask you properly"). `?scenario=protection` shows the offer. See 05.
- Reputation by group. Shoplifting and security upgrades. ✅ Done: five groups (neighbourhood, youth, police, mob, specialists) in `src/game/reputation.ts`, shown in the ledger as vague lines; shoplifting off open shelves from day 8; door chime, convex mirror, lockable wall case and security camera in the Office (see 05).
- Title screen, career slots, settings (motion, text size), Longlight-branded menu. ✅ Done: title screen at boot over the dimmed shop, Continue, 3 slots (play, new career → intro, delete with confirm), Load save code / backup file into a chosen slot (replace confirm), device settings from the title, Settings → Main menu in game, the backup reminder, a "More from Longlight" link. The pre-M4 autosave migrates into slot 1. `?seed=N` skips the title. Loading screen ✅ (Nov 6): a pawn-ticket card with a real progress bar paints before any JavaScript, fades out when the first screen is ready, and shows a Reload button if boot fails (see 05).
- Add to Kelbo.Website hub. ✅ Lombard is on the hub's Games page (`projects.json`: play link, code link, cover).

Done when: a 30-day playthrough has recurring characters the tester can name.

## M5 — Crime layer (status: done, Nov 6. Save v8: heat, Volkova, the fence, the bulletin and crime events, the ending axes and endCareer)

- Heat and Volkova visits, stolen bulletin, cooperate / lie / bribe branches. ✅ (Nov 6): heat from bulletin pieces, flagged sellers (Margarita) and stolen pieces' trails, × 1.5 without a passport in the book (a 2 s pill in the inspect header); a boxed РОЗЫСК bulletin in some mornings' paper whose pieces walk in days later; Detective Volkova comes once heat or a trail makes her interested, then about weekly, and asks about specific pieces: hand it over, lie (caught through the bulletin, the camera tape, your own book or a second visit) or an envelope (refused more often each time); high heat brings a raid (seizure, a fine; a second one shuts the shop). The ledger has a Police section. A careful shop stays healthy and is almost never visited; one that lies to her gets raided. `?scenario=volkova`, `bulletin`, `raid`. See 05.
- Pressure and the full Protection arc, vandalism events, mob fenced goods. ✅ (Nov 6): refusers climb a ladder on the pressure dial: Eduard Lvovich "asks properly" a month after the bakery story, and a no brings a brick through the counter case that night (the morning paper, at most one piece gone, others marked, the case open to shoplifters until the glazier's 2,500 ₽ two days on), then the window, then the ultimatum (pay three months' back pay, or no); a week after the last no, either the street stands with you (neighbourhood standing) and he gives up, or the landlord ends the lease and the career ends, pushed out. Stanislav's word holds the ladder for a month. Payers see a third of the shoplifting, and Zhora brings the crew's own stolen goods opening at half the usual ask (heat, the clean axis); the box can be kept (dirty, heat, 5,000 ₽) or refused. Paying counts dirty, refusing clean. The sim's careful refuser takes the brick in nearly every run and still grows; a mob-friendly policy pays, buys and ends dirty and noticed. `?scenario=brick`, `?scenario=delivery`. The mob played against the police waits for Volkova. See 05.
- Fence character and relationship. ✅ (Nov 6): Venya Mostovoy, the night man on the Kupetsky drawbridge, who bought from Gusev on Tuesdays. Meets you from day 12, then rings to buy your stolen pieces and drops in with cheap goods of his own every 6–10 days; deals feed heat, dirty the shop and nudge mob standing, and every no goes in his notebook (dearer goods, meaner offers, rarer calls, a sore voice; a notebook call and a standing offer). A fence-heavy sim policy grows faster and runs hotter than the careful one, which says no without a bust. `?scenario=fence`. See 05.
- Endings system: the four hidden axes, forced endings (eviction, raid, mob), Retire option from day 90, ending titles, newspaper epilogue, per-character epilogue cards; career summary screen. ✅ (Nov 6): Retire at the foot of the ledger from day 90 (with a confirmation); eviction after a landlord's final notice and a second rent night under water; a title from 19, picked once at the end from wealth, clean, heart and standing (forced endings get their own); the last newspaper, a card for each regular, specialist, Volkova and Venya you met, and the career's final ledger. An ended career is locked, its slot shows its title and reopens the summary, and "New career" replaces it. The raid and the mob call `endCareer` and get all of this. `?scenario=ending&kind=…`, `?scenario=retire`. See 05.
- The Collector and Volkova arcs. Collector ✅ (Nov 6): Leopold Germanovich Bessmertny, of the Bessmertny Foundation for Domestic Beauty, asks after one icon from day 18 and offers 350,000 ₽; days later Seryozha the roofer brings her in cheap ("my gran's"), stolen from the Church of the Intercession during the roof repairs (the loupe finds a parish number on the back; the paper names the church the next morning; Stanislav rings if he's on retainer). Hold her and he comes with the hatbox: sell (rich, dirty, heat, the police cooler), return her to the church (heart, clean, the street warmer) or hand her to the police (clean, heat down). The paper follows each answer, and he has an epilogue card. A story-only item (never in the walk-in pool). `?scenario=collector`, `?scenario=collector-offer`. See 05. Volkova's arc: separate PR. Volkova ✅ (Nov 6): her courtesy call in every career (days 8–20, hot or not) and her own arc (`src/data/stories/volkova.ts`): her father's Pobeda for his boat motor (a fair price rings back warm, a lowball cold), then one second half by how you've treated her: honest (her source; you stall a man with a hot bracelet and ring her; a patrol car on your corner; her bayan recital), bought (she's short for the motor; internal security asks about her; tell, and she's docked pay and cold, or keep quiet and keep her evidence bag), or lied to (off duty, the ex-husband in Tver: come clean, or a grudge with a fire inspection and her car outside). Stanislav routes an icon through your books (pay, refuse or tell the police) and Volkova asks about it. Informing on Eduard Lvovich's crew jumps pressure; then either the crew finds out (a brick; likelier if she takes envelopes) or her crackdown eases them off. `?scenario=volkova-intro` and `volkova-*` / `stanislav-icon`. See 05.

Done when: a clean run, a mob-friendly run, and a fence-heavy run all play differently and all can end. ✅ (Nov 6, `npm run sim -- --days 100 --seeds 10`):
- **careful:** retires every run, 11.6%/month; one Volkova visit; takes the brick and stays clean. Titles: honest, neighbourhood, banker.
- **mob-friendly:** retires every run, 13.9%/month; pays insurance (about 14.7k ₽) and takes the crew's deliveries; Volkova about twice, seizures. Titles: pawnbroker, front, got-out-clean.
- **fence-heavy:** 14.7%/month, with seizures; pushed out in 3 of 10 runs (days 69–83), the rest retire. Titles: neighbourhood, honest, pushed-out-stood.
- **careless:** evicted in every run, on day 60.

## M6 — Launch polish (status: done; 1.0.0.0 released on GitHub Pages Nov 6, the hub link is still to add)

- 120 items, 40 regulars, 8 arcs, 3 seasons of news.
  - Items wave B (done, Nov 6): +44 defs in the existing categories plus the new vinyl & media category (32 → 76 with wave B alone; 120 with wave A), every one with a scripted model. See 05.
  - Items, wave A (built, Nov 6): 76 items. 44 new in four new categories: instruments, tools, silver & jewellery, household antiques (11 each); 14 of them CC0 Poly Haven models, 30 code-drawn. Wave B (existing categories, vinyl and media) is separate.
  - 40 regulars: done (Nov 6). Twenty more, each with a schedule, memory, a 2–4 beat thread (`src/data/stories/threads`), their own lines and an epilogue card; looks from the Rocketbox Adults pool (7 new faces, 13 recoloured relatives). See 05.
  - 3 seasons of news: done. Four seasons of city life (13–14 stories each, dealt from a per-season deck), five seasonal market notes per season that match `tuning.demand.seasons`, more Victory Day / school / New Year stories and four news-only city days (`src/data/newsSeasons.ts`).
  - The Flood is the seventh arc (with its follow-ups in `flood_talk`).
- The Flood event, The Appraiser hire (a visible employee who walks between the back room, the counter and the floor; see 05).
  - The Flood: done (`src/game/city/flood.ts`, `src/data/flood.ts`, `src/data/stories/flood.ts`, `tuning.flood`; dev `?scenario=flood-warning|flood|flood-after`, `?scenario=paper&on=MM-DD`).
  - The Appraiser: done (Nov 6): the second counter (an upgrade from day 21, 18,000 ₽) lets you hire Lev Andreyevich Sablin (7,000 ₽ a month, paid with the rent, prorated; let him go from the office, final). He takes the overflow (the walk-in closest to giving up, while three or more wait; never the first in line, a regular, a story, a buyer or a pawner coming back) or only the categories you pick, serves them at the island case and his deals land in your books; a fake he misses is named in the ledger at closing ("his mistake, your money"), a lowball slip insults the seller. A staff-only Rocketbox look on a walk graph (storeroom bench and shelves, behind the counter, the shelves, the wall cases, the second counter). His arc (9 beats, `src/data/stories/appraiser.ts`): he is Yuri Gusev's younger brother, paying the debt to Zhora, and he knows about the biscuit tin under the storeroom floor; it branches on his trust in you (Zhora's visit, your wages) and on what you do with the tin (the crew, Volkova, half each), and he has an epilogue card. `?scenario=appraiser` and `appraiser-*`. See 05.
- Desktop layout pass (landscape, mouse hotspots, keyboard shortcuts). ✅ (Nov 6): landscape and desktop put the dialogue and actions in a right-hand column with the counter view slid left of it; desktop offer bubble above the pad; hover states and keycap hints on a fine pointer only; one key map in `src/input/keymap.ts` (1–9, Enter, Esc, arrows / A D, + −, Y, S, O, L). See 05.
- Save migrations tested across all milestone versions. ✅ (Nov 6): a mid-career fixture per state version, v1–v9, each made by the last build of that version (`tests/fixtures/saves`: the autosave record and the save code), migrated, schema-checked, played five days on and round-tripped (`tests/saveFixtures.test.ts`). Found and fixed: since v4 a save with a story scene in the line or at the counter read as damaged. The rule (bump, migration, fixture) is in 02 § Save.
- Localization-ready strings (English only shipped). ✅ (Nov 6): every player-facing UI string is in `src/data/strings/en.ts` (453 keys) behind a typed `t(key, params?)` with `{name}` holes and `Intl.PluralRules` plurals (one/few/many ready for Russian). An unknown key or a missing param fails lint. Numbers, money and dates go through `src/ui/format.ts` (Intl). Guards: `tests/uiStrings.test.ts` (no hard-coded English in `src/ui/`) and `tests/contentStrings.test.ts` (content uses only `{name}` holes). The findings stack says "click" under a mouse. Content stays in `src/data/`; how to translate it, and what stays English for now (game-produced text, five content spots that build sentences in code), is in 05.
- Performance final pass; first-load under 15 MB.
  - Done (Nov 6): measured 13.9 MiB to the first customer at the counter (12.1 MiB on the wire), 43–51 draw calls, under 100k triangles, 35–37 MB textures on every tier. JS split into `index` / `three` / `content` / `vendor` chunks, dev scenarios lazy, and `scripts/check-bundle.mjs` fails the build over 15 MiB. Avatar KTX2, a smaller HDRI and an ETC1S lightmap are parked. See 05.

Done when: it ships on the hub as 1.0.

## After launch (parked, see 05)

More categories, a second shop district, Steam build via Electron/Tauri, achievements, seasonal events.

- Items wave C (1.1.0.0, built Nov 7): 120 → 141 defs. The new sports category (11, Gennady the militaria collector takes it; Vitya Gruzdev brings it), electronics +6, phones +2, cameras +2, every one with a scripted model (`box_c.py`). Sim neutral. See 05.
- Three new items (1.4.0.0, built Nov 10): 141 → 144 defs, each with a scripted Blender model: army 8×30 field binoculars (militaria), a Mostpribor ship's aneroid barometer (antiques) and a Priboy PM-61 programmable calculator (electronics). Two fake profiles each.
- Playtest fixes (1.4.1.0, Nov 10): dealer price shown with a confirm tap, tool costs in shop-clock minutes plus an intro card on queue patience, the shop sheet holds the door, a reference-book nudge on the estimate pad, portrait face framing. See 05.
- Longlight Passport stamp (1.5.0.0, Dec 1): Settings → Add to Longlight Passport; the stamp is kept under `lombard.passport` on every save for the studio's Passport page.
- Support Longlight link (1.5.1.0, Dec 8): a quiet link to the studio's tip page under the career's final ledger and at the foot of Settings.
- Save safety (1.9.0.1, Dec 10, from the red-team round of Dec 9): a save code, backup file or cloud copy could be accepted and then stop every later launch at "The shop could not open". The reader (`GameStateShape`, `src/game/save/migrations.ts`) now asks for a customer on every visit, real numbers in a buyer's haggle, one of the four ending kinds, a full `story` and records in the history and crime lists; a save it refuses shows as "This save can't be read" with Delete. Behind it: a slot card that will not draw becomes that same card (`safeCard`), a failed launch with a career behind the title tries once more without it (`lombard.safeTitle`, session only), a sale with an offer that is not a number is refused, a career whose cash is not a number is never autosaved, and a forged cloud key no longer stops the launch. A new part of the state the title or the first frame reads needs a line in `GameStateShape`.
- Look and words (1.12.0.0, Dec 22): the "Pawn ticket" look on every menu, new start screen, app icon and link preview, shorter menu text. See 05 and CLAUDE.md, Look.
- How it plays (1.13.0.0, Dec 22): a guided first deal (`src/ui/guide.ts`), a free price hint with Low, Middle and High until the first buy, a line under every stamp saying what the deal leaves you, a shake, sound and buzz sized to the moment, markers on the far side of an item that turn it when tapped, sounds kept on the phone (`lombard-sounds`) and a shorter wait between customers on day 1. See 05.
- Sideways fix (1.13.0.1, Dec 22): the Back button on the offer screen shows its whole word when the phone is held sideways.
- Proof counts at any offer (1.13.1.0, Dec 22): a flaw or fake you point out lowers the price even when your offer insults the seller.
- Five at the counter (1.14.0.0, Dec 25): the daily challenge, on the start screen. `src/game/daily.ts`, `src/persist/daily.ts`, `src/ui/screens/daily.ts`. See 05.
- The first daily is Dec 24 (1.14.0.1, Dec 25): it went out while the prairies were still on the 24th, where the button said to check the date.
- Bug round 1 (1.15.1.0, Dec 26): saves, cloud backup, buyers' tags, haggled loans, the day's ledger, and small and sideways screens. See 05.
- No buyer pays more than about 3 times what a piece is worth, whatever the tag (1.15.2.0, Dec 26). See 05.
- Two phones saving in the same moment can't replace each other's cloud copy (1.15.3.0, Dec 27). See 05.
- Easier to read and lighter on the battery: no text under 12 px, readable greyed buttons, and the 3D shop drawn half or a quarter as often when nothing needs it (1.16.0.0, Jan 2). See 05.
- `?fps=1` shows the frame rate and tier in a corner, and the play counts say whether the shop ran smooth, okay or slow, and on which tier (1.16.1.0, Jan 2). See 05.
