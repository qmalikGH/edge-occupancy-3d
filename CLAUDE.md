# Edge Occupancy 3D – instructions for Claude Code

## What this is

A public portfolio project by Q: an interactive 3D view of **simulated** desk occupancy in a model of
The Edge (Amsterdam). Static web app (Vite, React 19, TypeScript, three.js), meant for GitHub Pages.
Q wants to show it on his CV and GitHub. Roadmap step 1 (the viewer) is done; continue with step 2.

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
7. Every occupancy value must be synthetic and reproducible from a fixed seed.

## Commands

```bash
npm install
npm run dev         # http://localhost:5173
npm run typecheck   # must pass
npm run build       # must pass; static output in dist/
```

Node 20+. TypeScript is strict with `noUncheckedIndexedAccess`. No linter or test runner yet – add Vitest
when step 2 brings logic worth testing (generator rules, KPI maths).

## Layout

```
public/            edge.glb, manifest.json (generated), later occupancy.json
src/data/          types.ts · manifest.ts (loader, knows the German keys) · occupancy.ts (contract + KPIs) · testdata.ts (placeholder)
src/viewer/        EdgeScene.ts (all three.js, imperative) · EdgeViewer.tsx (thin React wrapper)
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
- Placeholder data is crude; KPIs are plausible but meaningless until step 2.
- Model: top floors under the sloped roof have little headroom in places; the stepped atrium terraces and the
  landing points of the bridges are estimates; surroundings are flat although motorway and railway are raised.
- Bundle is ~880 kB (three.js). Fine for now; lazy-load the viewer if it matters.
