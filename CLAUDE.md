# Edge Occupancy 3D – instructions for Claude Code

## What this is

A portfolio project by Q: an interactive 3D view of **simulated** desk occupancy in a model of The Edge
(Amsterdam). Static web app (Vite, React 19, TypeScript, three.js), hosted on Vercel (`vercel.json`).

Status and next steps live in `docs/ROADMAP.md` only. Read it first; do not repeat status here.
Also read `docs/DATA_CONTRACT.md` before touching data, `docs/VIEWER.md` before touching `src/viewer/`,
and `model/README.md` before touching `model/`.

## Hard rules

1. **Nothing from any employer.** No company names, internal ids, colours, floor plans, figures or code from
   a workplace. This repository is built from open data and invented data only. If Q pastes something that
   looks like workplace material, say so and do not commit it.
2. **Keep the "simulated data" notice** visible in the header and the attribution in the footer. No logos,
   no trademarks, no wording that suggests a link to the building's owner or tenants.
3. **No third-party photos, drawings or aerial images in the repo.** `model/Referenz/` and `model/notizen/`
   are git-ignored; keep it so.
4. **Never commit secrets.** No API keys, no `.env` with real values.
5. **Do not edit `public/edge.glb` or `public/manifest.json` by hand.** They are written by the Blender
   scripts in `model/` (`export_glb.py`). If the app needs a model change, add a line to
   `docs/MODEL_REQUESTS.md` and tell Q.
6. **`main` changes only through pull requests.** Never commit on `main`, never push to `main`, never merge a
   pull request. Push a branch or open a pull request only when Q says so. Repository name, visibility and
   licence are Q's decisions.
7. Every occupancy value must be synthetic and reproducible from a fixed seed. Invented numbers live in
   `tools/assumptions.ts`; the only real-world input is the derived time-of-day summary in
   `tools/calibration.json` (LBNL Building 59, CC0). Never commit the raw Building 59 data.

Rules 5 and 6 are enforced by `.claude/hooks/guard.mjs`. If it blocks you, do not work around it; tell Q.

## How we work

Every change goes through the same four steps, all in one session: one roadmap step (or one change) per session,
from spec to pull request. Start a fresh session for the next one. Do not start extra sessions for parts of the same
change; use agents in this session for independent reading and reviewing.

1. **Explore** – read the relevant code and docs, change nothing.
2. **Spec and plan** – `/spec <idea>` interviews Q, creates the branch `<type>/<slug>` (`feat`, `fix`, `chore`,
   `docs`, `model`) from `origin/main` and commits `docs/specs/<date>-<slug>.md` there. Wait for Q's OK. Skip the
   spec only if the whole diff fits in one sentence; then state the plan in chat and wait.
3. **Implement** – `/implement <spec>` on the same branch; spec and code go into one pull request.
   The Stop hook runs typecheck and tests whenever code changed; a turn cannot end while they fail.
4. **Review and pull request** – `/review-branch <spec>` in the same session: several agents that see only the
   spec and the diff check it independently, and one more agent tries to refute each finding. Then `/open-pr` when
   Q says so. Q merges on GitHub.

## Commands

```bash
npm install
npm run dev         # runs `generate` first, then http://localhost:5173
npm run typecheck   # app (tsconfig.json) and tools (tools/tsconfig.json); must pass
npm test            # Vitest: KPI maths, derivation rules, Parquet round trip, sun position, generator patterns, actions, disturbances, the fixed rule, AI operator and recordings, temperature and energy, legal page, the twin
npm run build       # runs `generate` and `typecheck` first; static output in dist/
npm run generate    # writes the Parquet tables, meta.json, run-figures.json and twin.json to public/data/ (git-ignored, deterministic)
npm run energy      # rewrites public/energy.json from the recordings (free, half a minute); after every change of the climate assumptions
npm run scene       # rewrites src/scene/day.json and model/Daten/scene_floors.json from the simulation and the catalogue (cooling.html; tests compare them)
npm run calibrate -- <occ.csv>   # only to redo tools/calibration.json from the Building 59 download
npm run operate -- --trial | --record [--disturbances]   # AI operator: says what it would do and cost; --go sends it (COSTS MONEY: only with Q's OK)
```

Node 22.18 to 26 (Vercel and CI build with 26; scripts in `tools/` are TypeScript run directly by Node: use `.ts` import extensions,
`import type` for types, no enums/namespaces). TypeScript is strict with `noUncheckedIndexedAccess`.
No linter yet. CI (`.github/workflows/ci.yml`) runs typecheck, tests and build on every pull request.

## Layout

```
public/            edge.glb, manifest.json (written by model/), ai-runs.json and ai-runs-<disturbance>.json (AI recordings, written by tools/operate.ts, committed), energy.json (electricity of all runs, written by tools/energy.ts, committed), data/*.parquet + meta.json + run-figures.json (from tools/, git-ignored),
                   og-twin.jpg, og-start.jpg, og-image.jpg (link previews of the pages; the last is also explore.html's no-WebGL picture, see docs/VIEWER.md)
tools/             generate.ts (CLI) · simulate.ts (the simulation, one day at a time, optionally with actions → tables, pure)
                   assumptions.ts (all invented numbers)
                   twinPlan.ts (what the twin starts from: ways, who comes when, who meets whom; its own layer, changes no table)
                   operate.ts (records the AI operator, the only file that calls an API) · operator.ts (one day with the AI, pure)
                   energy.ts (writes public/energy.json) · energyRuns.ts (the 1,260 runs behind it)
                   operator-instruction.md (what the AI is told) · budget.ts (spending limit) · replay.ts (runs outside the browser)
                   parquet.ts (writer) · calendar.ts · daypattern.ts · random.ts (seeded) · calibrate.ts + calibration.json
src/data/          tables.ts (THE schema: table/column specs, row types, Parquet reader) · derive.ts (events → half-hour
                   states, the rules) · load.ts (app loader) · occupancy.ts (KPIs, type-only imports so Node can run it)
                   floorsNeeded.ts (how many floors would be enough) · types.ts · manifest.ts (parser, knows the German keys)
                   disturbances.ts (what can go wrong on a day, what rule and AI are told) · actions.ts (close/open a floor) · whatIf.ts (a day recalculated in the browser with tools/simulate.ts)
                   snapshot.ts (what the building knows at a minute, never the future; read by the rule and the AI)
                   runs.ts (who runs the building: all open, fixed rule, AI recording, the visitor's own changes; their four figures)
                   recordings.ts (format and parser of public/ai-runs.json) · allDays.ts (sums over all days, who did better)
                   weather.ts (invented weather) · climate.ts (temperature and electricity of a finished day) · energyFile.ts (public/energy.json)
src/viewer/        EdgeScene.ts (all three.js, imperative) · EdgeViewer.tsx (thin React wrapper, no-WebGL fallback) · sun.ts
                   (sun position, daylight) · look.ts (backdrop, lamp pools, post-processing) · quality.ts (frame-rate probe)
                   labels.ts (floor labels in the exploded view, pure geometry) · heatView.ts, heat.ts (temperature view and its colour scale)
src/App.tsx        state, UI, wiring · src/useRuns.ts (the runs of the selected day, which one is shown)
                   src/ui/ (Disturbance, RunComparison, AiDecisions, FloorList, Temperature, CalculationPanel, EnergyExplained, format) · src/styles.css
cooling.html       "two cooling units failed, what would you do?" with one building in 3D (docs/specs/2026-12-24-start-page-you-decide.md);
                   scripted, no AI; plain TypeScript, no React
index.html         the start page: a simulated digital twin one can change: stop a lift, break a pump, close a floor, change the weather (docs/specs/2026-12-25-twin-you-can-change.md, -weather-and-sun.md); no AI; plain TypeScript, no React
explore.html       the app with everything else (src/main.tsx, src/App.tsx)
src/scene/         model.ts (the calculation) · choices.ts (switches and clock, pure) · SceneView.ts (three.js) · kit.ts (the things and materials all floors share) · ground.ts (floor and walls) ·
                   FarFloor.ts (a floor in the whole building) · NearFloor.ts (the floor looked at, full quality) · placements.ts (what stands where, also for Blender) · people.ts (who they are, how they move) ·
                   ramp.ts (temperature colours) · curve.ts (the chart line) · walls.ts, shapes.ts, views.ts · page.ts, scene.css · day.json (from tools/scene.ts) · assets/ (written by model/Skripte/build_kit.py, never by hand; only still.webp is our own screenshot)
src/twin/          pure, Node runs them too (no parameter properties): plan.ts (entrance, lifts, canteen, what one can walk on) · ways.ts · format.ts (public/data/twin.json, changes) · climate.ts · sim.ts (the day with changes) ·
                   track.ts (its record) · course.ts (clock) · story.ts (cause and effect in words); three.js: TwinView.ts, FloorView.ts, crowd.ts, Streams.ts, Machines.ts, Facade.ts (blinds, sunlight), Sky.ts (sun, clouds, rain, shadow) · engine.ts, worker.ts · page.ts, weatherCard.ts, twin.css · assets/pump.glb (our own design)
legal.html         legal notice + privacy policy; src/legal/imprint.ts fills in IMPRINT_* at build time (never commit them)
docs/              ROADMAP (status) · DATA_CONTRACT · VIEWER (how the 3D view works) · MODEL_REQUESTS · specs/ · screenshots
model/             Blender/Python sources and open input data for the 3D model (German identifiers), see model/README.md
vercel.json        hosting: install/build commands, output folder, caching; vite.config.ts and src/legal/preview.ts add the link-preview URLs
.claude/           settings.json (hooks) · hooks/ · skills/ (spec, implement, review-branch, open-pr) · agents/reviewer.md
```

## Working with Q

- Talk to Q in **German**, short and plain, no jargon. Lead with the result.
- The repository (code, comments, README, UI text, specs) is **English**.
- Q wants working results, not mock-ups. Finish a step so it runs in the browser before reporting.
- For design questions make a concrete proposal instead of asking what he wants. For decisions that are his
  (naming, licence, publishing, anything that costs money) ask first.
- After a change: open the app, look at it, and say what you checked and what you did not.
- Keep `README.md`, `docs/ROADMAP.md`, `docs/DATA_CONTRACT.md` and `docs/VIEWER.md` true when behaviour changes.
- If you correct the same mistake twice, add one line here so it does not happen a third time.

## Known rough edges

- The twin (`index.html`) counts people in meetings, the tables do not: its numbers differ from `explore.html` on purpose (docs/DATA_CONTRACT.md).
- On levels 4 and 8 the only way into the east wing is a gap of 0.6 m between two rooms; people squeeze through.
- The per-slot no-show rate includes lunch breaks and late arrivals (sensor view); whole-day no-shows are
  about 12% of desk bookings. "How this is calculated" shows both for the selected day.
- The drawn day turns away people without a booking whose own floor is full; they do not look on other floors (21
  people on three Tuesdays). "Without a desk" does not count them; it is the same in every run (docs/DATA_CONTRACT.md).
- A desk that somebody without a booking will use later that day is reserved from the start. So a closing in the morning can
  send people home although a desk still looks free. The AI operator sees it as free and is told that some are not.
- Changing `tools/simulate.ts`, `src/data/snapshot.ts`, `src/data/disturbances.ts`, the questions in `tools/operator.ts` or
  `tools/operator-instruction.md` invalidates the AI recordings (a test fails). Recording again costs money and needs Q's OK.
  The recordings with a disturbance go on from `public/ai-runs.json`: if that is recorded again, so must they be.
- The rule's settings (20%, 18:00, 10%) were chosen on the same 36 days the app shows, and the AI's instruction was tried on three.
- Temperature and energy are a simple model with invented numbers. The saving depends most on how finely the light is switched and on what is
  always on (3% to 20%); every day starts at 23°, so floors closed for days in a row do not heat up further. Changing
  `tools/assumptions.ts › climate` needs `npm run energy`; it does not touch the AI recordings.
- Building 59 is a US lab before the pandemic; only its time-of-day shape is used, not its weekday levels.
- Model: top floors under the sloped roof have little headroom in places; the stepped atrium terraces and the
  landing points of the bridges are estimates; surroundings are flat although motorway and railway are raised.
- Bundle is ~1.1 MB (three.js, hyparquet). Fine for now; lazy-load the viewer if it matters.
- The data is ~0.7 MB of Parquet (snappy); the server cannot compress it further. A stronger codec would need
  `hyparquet-compressors` in the app.
- Very few people stay after 19:00 (calibrated curve ends at 18:30); evenings are lit mainly by cleaning.
- Frame rate on a laptop without a dedicated GPU is untested; the automatic fallback decides within about two
  seconds (software rendering: done 4.7 s after the model appears).
- Vercel's CDN most likely does not compress `edge.glb` (1.7 MB per first visit); request in MODEL_REQUESTS.
