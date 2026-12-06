# Roadmap

Each step ends with something that works in the browser. Do them in order.

## Step 1 – Viewer with placeholder data ✅ (done)

Building, exploded floors, open floor, desk/room selection, weekday and time, KPIs, floor list.

## Step 2 – Occupancy generator ✅ (done)

`tools/generate.ts` simulates about 2,100 people in 106 teams over eight weeks (6 April – 29 May 2026),
calibrated with the Building 59 time-of-day curve (CC0). `npm run dev`/`build` create the data first;
`npm test` checks the patterns. Assumptions are explained in the README.

Follow-up (done): the single JSON file became a star schema of Parquet tables in `public/data/` with exact
event times over 24 hours, plus evening cleaning rounds; the half-hour view is derived in the app
(`src/data/derive.ts`). New data goes in as new tables in `src/data/tables.ts` – see the data contract.

Original brief:

Goal: replace `src/data/testdata.ts` with a generated `public/occupancy.json`.

- A script (`tools/`, TypeScript or Python) that writes the file from `public/manifest.json`. Fixed seed, same input → same output.
- At least eight weeks of weekdays. Patterns that a facility manager would recognise:
  weekday profile (busy Tue–Thu, quiet Fri), teams with anchor days per `zone`, arrival and leaving times,
  lunch dip, no-shows that differ by team and weekday, desks used without booking, holidays and a school-holiday dip,
  meeting rooms with short bookings.
- Calibration: an open dataset of a real office (Building 59, Berkeley Lab, https://doi.org/10.7941/D1N33Q,
  paper https://doi.org/10.1038/s41597-022-01257-x) can anchor weekday and time-of-day curves.
  **Check its licence first.** If it does not allow this use, document the assumptions instead.
- The app loads the file, shows a date picker for all days, and falls back to a clear error if the file is missing.

Done when: `npm run generate` (or similar) writes the file, the app shows eight weeks, the README explains
the assumptions in plain words, and no value comes from any real company.

## Step 3 – Insights

- Breakdown by wing and zone; utilisation label next to each floor in the exploded view.
- Recommendations with a visible rule, e.g. "On Fridays 5 of 14 office floors would be enough"
  (rule: peak desks needed ÷ desks per floor, with a stated buffer).
- A short "How this is calculated" panel.

Done when: every number on screen can be traced to a rule written in the app.

## Step 4 – Look and feel

- ✅ Night mode, built as a day–night cycle: real sun position for Amsterdam (`src/viewer/sun.ts`), warm light at
  sunset, dark sky, windows lit per floor by use or cleaning, time-lapse button.
- ✅ Night diorama look (model v6 on an island base): whole island framed, gradient backdrop, moonlight with soft
  shadows, pink rim light, warm atrium light, lamp light pools, reflective water, ambient occlusion and bloom
  (`src/viewer/look.ts`). Opens at 21:30.
- ✅ Phones: legend and time panel sit below the 3D view.
- ✅ At night (nobody in) the side panel shows the building's busiest half hour of the day instead of zeros, with a button to go there.
- ✅ Without WebGL, or when it is lost: a picture of the model and a short message instead of a white page.
- Hover highlight, smoother camera, floor labels, loading progress.
- Check frame rate on a laptop without a dedicated GPU (the automatic fallback now decides within about two
  seconds; with software rendering it is done after 4.7 s; not yet tried on such a machine).

## Step 5 – Questions in plain language

"Which floor is emptiest on Mondays?" The site is static (hosted on Vercel), so there is no place for a secret key in the page.
The Parquet tables in `public/data/` can be queried with SQL in the browser (e.g. DuckDB-WASM, loaded only when
needed), which suits all three options below.
Options to put in front of Q before building anything:

1. Rule-based: recognise a set of question patterns and answer from the data. Works offline, limited.
2. Bring your own key: the visitor pastes an API key that stays in their browser. Flexible, but a hurdle.
3. A small proxy (serverless function, e.g. on Vercel next to the site) that holds the key. Best experience,
   needs a spending cap.

Never commit keys. Answers must cite the numbers they used.

## Step 6 – Publish

- ✅ Hosting on Vercel: `vercel.json` (install and build commands, output folder, caching of hashed assets); Node
  major capped in `engines.node`; CI builds with the same Node version (see README › Put it online).
- ✅ Link preview: Open Graph / X card with `public/og-image.jpg`; absolute URLs from the site's address at build time.
- ✅ Credit line in the footer: "Built by qmalikGH", linked to the GitHub profile (Q's choice).
- Licence file, final README with a short clip.
- ✅ Visitor counts: Vercel Web Analytics (cookie-free), switched on by Q in the dashboard (see README › Put it online).
- ✅ Legal notice and privacy policy (`legal.html`, footer links); name, address and email come from Vercel
  environment variables, never from the repository (see README › Put it online).
- Q decides repository name, visibility, licence and domain.

## Later / optional

- A note on running the same app as a Microsoft Fabric app.
- Model improvements are requested in `docs/MODEL_REQUESTS.md`; the model sources live in `model/` and are built in a Blender session (see `model/README.md`).
