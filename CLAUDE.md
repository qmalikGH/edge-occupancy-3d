# Edge Occupancy 3D – instructions for Claude Code

## What this is

A public portfolio project by Q: an interactive 3D view of **simulated** desk occupancy in a model of
The Edge (Amsterdam). Static web app (Vite, React 19, TypeScript, three.js), meant for GitHub Pages.
Q wants to show it on his CV and GitHub. Roadmap steps 1 (viewer) and 2 (occupancy generator) are done;
continue with step 3.

Read before you start: `docs/ROADMAP.md`, `docs/DATA_CONTRACT.md`, `README.md`.

## Hard rules

1. **Nothing from any employer.** No company names, internal ids, colours, floor plans, figures or code from
   a workplace. This repository is built from open data and invented data only. If Q pastes something that
   looks like workplace material, say so and do not commit it.
2. **Keep the "simulated data" notice** visible in the header and the attribution in the footer. No logos,
   no trademarks, no wording that suggests a link to the building's owner or tenants.
3. **No third-party photos, drawings or aerial images in the repo.** `model/Referenz` is git-ignored; keep it so.
4. **Never commit secrets.** No API keys, no `.env` with real values.
5. **Do not edit `public/edge.glb` or `public/manifest.json` by hand.** They come from the Blender scripts in
   `model/`, which Q runs in a separate Claude session with a Blender connection. If the app needs a model
   change, add a line to `docs/MODEL_REQUESTS.md` and tell Q.
6. **Do not push, publish or create the GitHub repository without asking.** Repository name, visibility and
   licence are Q's decisions and still open.
7. Every occupancy value must be synthetic and reproducible from a fixed seed. Invented numbers live in
   `tools/assumptions.ts`; the only real-world input is the derived time-of-day summary in
   `tools/calibration.json` (LBNL Building 59, CC0). Never commit the raw Building 59 data.

## Commands

```bash
npm install
npm run dev         # runs `generate` first, then http://localhost:5173
npm run typecheck   # app (tsconfig.json) and tools (tools/tsconfig.json); must pass
npm test            # Vitest: KPI maths, derivation rules, Parquet round trip, sun position, generator patterns
npm run build       # runs `generate` and `typecheck` first; static output in dist/
npm run generate    # writes the Parquet tables + meta.json to public/data/ (git-ignored, deterministic)
npm run calibrate -- <occ.csv>   # only to redo tools/calibration.json from the Building 59 download
```

Node 22.18+ (scripts in `tools/` are TypeScript run directly by Node: use `.ts` import extensions,
`import type` for types, no enums/namespaces). TypeScript is strict with `noUncheckedIndexedAccess`.
No linter yet.

## Layout

```
public/            edge.glb, manifest.json (from the model), data/*.parquet + meta.json (from tools/, git-ignored)
tools/             generate.ts (CLI) · simulate.ts (the simulation → tables, pure) · assumptions.ts (all invented numbers)
                   parquet.ts (writer) · calendar.ts · daypattern.ts · random.ts (seeded) · calibrate.ts + calibration.json
src/data/          tables.ts (THE schema: table/column specs, row types, Parquet reader) · derive.ts (events → half-hour
                   states, the rules) · load.ts (app loader) · occupancy.ts (KPIs, type-only imports so Node can run it)
                   types.ts · manifest.ts (parser, knows the German keys)
src/viewer/        EdgeScene.ts (all three.js, imperative) · EdgeViewer.tsx (thin React wrapper) · sun.ts (sun position, daylight)
src/App.tsx        state, UI, wiring · src/styles.css
docs/              ROADMAP · DATA_CONTRACT · MODEL_REQUESTS · screenshots
model/             Blender/Python sources and open input data for the 3D model (German identifiers)
```

## How the viewer works (so you do not have to rediscover it)

- Model frame (x east, y north, z up) → three.js `(x, z, −y)`. The glb already is Y-up; only catalogue data is converted (`toThree`).
- `EdgeScene.load` sorts glb nodes by name: `Etage_NN` shells and `Etage_NN_Innen` interiors go into one group per floor;
  `Atrium_*` nodes are split into glazing and interior pieces.
- Desks and rooms are `InstancedMesh`es built from the catalogue, one pair per floor, coloured per state via `setStates`.
- Views: `building` (everything), `exploded` (floor groups offset by `GAP`, atrium hidden), `floor n` (shells below n,
  interior and desks of n, atrium pieces with `z_max` below the open floor).
- Orthographic camera, `OrbitControls`, `NeutralToneMapping` (AgX washed out the state colours), one shadow-casting sun.
- `PCFSoftShadowMap` no longer exists in three 0.187 – use `PCFShadowMap`.
- Picking: a pointer-up closer than 5 px to the pointer-down counts as a click.
- Day–night: App keeps the clock in minutes (data slot = minute ÷ 30). `sun.ts` gives the real sun position for
  the site and a `Daylight` (dir, sun, warmth, night); `EdgeScene.setDaylight` moves the sun and mixes sky,
  hemisphere light and lamp materials. Each floor shell has its own clones of `R_Glas`/`R_Glas_Innen`
  (`Floor.glass`) so `setFloorLights` can make single floors glow. Desks/rooms glow in their instance colour at
  night via an `onBeforeCompile` patch (`glowInInstanceColour`). Interior materials are shared across floors;
  that is fine because only one interior is visible at a time.
- The real sun comes from the south, so the default north-west camera sees shaded façades by day; that is
  intended (realistic), the hemisphere light keeps them readable.

## Working with Q

- Talk to Q in **German**, short and plain, no jargon. Lead with the result.
- The repository (code, comments, README, UI text) is **English**.
- Q wants working results, not mock-ups. Finish a step so it runs in the browser before reporting.
- For design questions make a concrete proposal instead of asking what he wants. For decisions that are his
  (naming, licence, publishing, anything that costs money) ask first.
- After a change: run typecheck and build, open the app, look at it, and say what you checked and what you did not.
- Keep `README.md`, `docs/ROADMAP.md` and `docs/DATA_CONTRACT.md` true when behaviour changes.

## Known rough edges

- Exploded view has no per-floor labels yet (step 3).
- On phones the legend and time panel cover the lower half of the 3D view (step 4).
- The per-slot no-show rate includes lunch breaks and late arrivals (sensor view); whole-day no-shows are
  about 12% of desk bookings. Step 3 should explain the difference.
- Building 59 is a US lab before the pandemic; only its time-of-day shape is used, not its weekday levels.
- Model: top floors under the sloped roof have little headroom in places; the stepped atrium terraces and the
  landing points of the bridges are estimates; surroundings are flat although motorway and railway are raised.
- Bundle is ~950 kB (three.js, hyparquet). Fine for now; lazy-load the viewer if it matters.
- The data is ~0.7 MB of Parquet (snappy); the server cannot compress it further. A stronger codec would need
  `hyparquet-compressors` in the app.
- Very few people stay after 19:00 (calibrated curve ends at 18:30); evenings are lit mainly by cleaning.
