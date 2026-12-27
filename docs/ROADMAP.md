# Roadmap

Each step ends with something that works in the browser. Do them in order.

## Now: the digital twin first (decided by Q, 2026-12-25)

The AI operator, the comparison with a rule, closed floors and failures are put aside for now. First the building itself has to work: one sees what
happens in it. The AI comes back later, on top of a building one understands.

- **A building one can change** ✅ – the start page. Lifts, pumps, cooling units, floors and the canteen can be stopped, broken or closed, and everybody reacts.
  Spec: `docs/specs/2026-12-25-twin-you-can-change.md`. It replaces the normal day one could only watch (`docs/specs/2026-12-25-normal-day.md`). The
  scripted cooling failure lives on at `cooling.html`.
- **Weather and sun** ✅ (2026-12-25) – temperature, sky, season and blinds for the whole day, a boiler, one temperature per wing. Spec:
  `docs/specs/2026-12-25-weather-and-sun.md`.
- **Next, one at a time, in the same pattern** (a thing one can go to, change, and see the effect of): ventilation, power, doors and fire
  alarm, start times and meetings, moving the canteen. Then the AI: one writes what should change, and later it looks after the building.
- Wording: "simulated digital twin", always with "simulated". This replaces the decision of 2026-12-17 below.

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

## Where this is going: an AI operator

Steps 3 to 9 lead to a simulated office building that an AI model runs: it reads the state of the building,
decides, and the simulation reacts. The question to answer in public: **does an AI do better than simple fixed
rules on the same day?** "No" or "only when something goes wrong" are acceptable answers.

Decisions (Q, 2026-12-17):

- **Floors first.** The operator starts with which floors are open, not with temperature. On a Friday about 330
  used desks are spread over all 13 office floors; three floors would hold them.
- **Recorded AI runs.** AI runs are made once on a developer's machine and stored as a list of decisions; the app
  replays them on the seeded simulation, so a replay always gives the same result, costs nothing per visitor and
  needs no secret key. They are labelled as recordings. A live run through a serverless function on Vercel would be
  possible later; it needs a spending cap and Q's decision.
- **Not called a "digital twin"** (changed on 2026-12-25, see above). Nothing is connected to the real building. Wording: "AI operator in a
  simulated building", with the simulated-data notice as before.
- **A database only if a step needs one, then its own Supabase project.** Step 5 needs none (one day is
  recalculated in the browser). If a later step has to store data (for example live AI runs), it gets a separate
  Supabase project, never one shared with other work.

Each step gets its own spec in `docs/specs/`, written just before it is built.

## Step 3 – Insights: how many floors are needed ✅ (done)

Spec: `docs/specs/2026-12-17-floors-needed.md`

- ✅ The rule (`src/data/floorsNeeded.ts`): booked office desks + 20%, then the fewest floors with that many desks,
  the one with the most bookings among equals. Uses only the bookings. Floor list with the result, the week and a
  mark per floor. This rule is later the opponent of the AI (steps 6 and 7).
- ✅ A label beside each floor in the exploded view (utilisation, needed by the morning plan or not).
- ✅ "How this is calculated": the day's calculation and the counts behind every figure, including the two kinds
  of no-show.

Done when: every number on screen can be traced to a rule written in the app.

## Step 4 – Publish (mostly done)

- ✅ Hosting on Vercel: `vercel.json` (install and build commands, output folder, caching of hashed assets); Node
  major capped in `engines.node`; CI builds with the same Node version (see README › Put it online).
- ✅ Link preview: Open Graph / X card with `public/og-image.jpg`; absolute URLs from the site's address at build time.
- ✅ Credit line in the footer: "Built by qmalikGH", linked to the GitHub profile (Q's choice).
- ✅ Visitor counts: Vercel Web Analytics (cookie-free), switched on by Q in the dashboard (see README › Put it online).
- ✅ Legal notice and privacy policy (`legal.html`, footer links); name, address and email come from Vercel
  environment variables, never from the repository (see README › Put it online).
- ✅ Licences: MIT for the code, the simulated occupancy data and the AI recordings; CC BY 4.0 for the 3D model with its
  place catalogue and the pictures of it (`LICENSE`, `ATTRIBUTION.md`).
- Final README with a short clip.
- Check frame rate on a laptop without a dedicated GPU (the automatic fallback now decides within about two
  seconds; with software rendering it is done after 4.7 s; not yet tried on such a machine).
- Q decides repository name, visibility and domain.

## Step 5 – The simulation reacts ✅ (done)

Spec: `docs/specs/2026-12-17-simulation-reacts.md`

- ✅ The day simulation takes timed actions: close or open an office floor at a minute of the day
  (`tools/simulate.ts › simulateDay`, `src/data/actions.ts`). People on a closed floor walk to a free desk elsewhere
  or go home; bookings move with them; meetings there end. The step after the drawn day uses no random numbers, so an
  action at 11:00 changes nothing before 11:00 and the same actions always give the same day. Without actions the
  rows are exactly the generator's (the Parquet files did not change).
- ✅ The visitor closes and reopens floors by hand; the selected day is recalculated in the browser in a few
  milliseconds (`src/data/whatIf.ts`). A line in the side panel with the counts and Reset (since step 6 the
  column "Yours"); closed floors grey in 3D, dark at night, marked in the floor list and on the labels. "Floors
  needed" stays the plan of the unchanged day.

Done when: closing a floor in the app makes people move, the same actions always give the same day, and a day
without actions gives the same data as today.

## Step 6 – Fixed rules run the day ✅ (done)

Spec: `docs/specs/2026-12-17-rules-run-the-day.md`

- ✅ The rule from step 3 operates the building: at 06:00 it closes the office floors its plan does not keep open, and since
  step 7 at 18:00 the ones no longer needed (`src/data/runs.ts`). Comparison with "all floors open" on the same day in a
  table at the top of the side panel: open floor hours, people who had to move, people without a desk, and the fullest half
  hour. The app shows the run the visitor picks.
- ✅ The visitor's own changes (step 5) are a third run, "Yours", built on the run they were looking at.
- With the morning step alone the rule needed 3,915 instead of 7,020 floor hours over all 36 open days. With the evening
  step and the changed desk rule of step 7: 3,303 hours, 12,143 moves, nobody without a desk.

Done when: the app shows both runs of a day side by side with these numbers.

## Step 7 – The AI runs the day (recorded) ✅ (done)

Spec: `docs/specs/2026-12-18-ai-runs-the-day.md`

- ✅ To make it a fair comparison: a desk is free again once its person has left and no booking on it is running (before, it
  stayed taken all day, which made closing floors in the evening impossible), and the fixed rule got an evening step.
- ✅ `tools/operate.ts` lets Claude Haiku 5.5 run every open day five times: asked at 15 full hours, shown only what the
  building knows at that minute, every answer checked by the simulation and stored with its reason.
- ✅ The app replays the recordings: column "AI" with the spread of the five, the list of decisions with reasons, and a
  switch to the sums over all 36 open days with a sentence saying who did better.

Result: over all 36 days the fixed rule did better in 5 of 5 recordings. It left nobody without a desk, the AI 21 to 190
people (in 33 of 180 runs), mostly in answers that miscounted the free desks. The AI needed fewer open floor hours (3,146 to 3,211
against 3,303) and moved more people (16,699 to 17,312 against 12,143); on single days it did better in 103 of 180 runs.
The recording cost $1.46, the trial before it $0.03.

Done when: AI and fixed rules can be compared on the same days, and no key is needed to open or build the app.

## Step 8 – Disturbances ✅ (done)

Spec: `docs/specs/2026-12-18-disturbances.md`

- ✅ The visitor picks what goes wrong: a floor fails at 11:00, a floor is out from 09:00 to 13:00, 150 more people from
  09:00, or most people leave early from 14:00. It happens in every run of the day (`src/data/disturbances.ts`); nothing
  differs before it is reported, and the undisturbed days did not change.
- ✅ The fixed rule repeats one of its two steps when it is told, with its known settings. The AI gets the same report as
  news and goes on from the recordings of step 7 (720 more runs, `public/ai-runs-<id>.json`).
- ✅ The app shows how both reacted, works with the visitor's own changes, and adds up all 36 days with the disturbance.

Result: the fixed rule did better in 5 of 5 recordings with every disturbance. It left nobody without a desk; the AI 55 to 492
people over 36 days, depending on disturbance and recording. The AI mostly dealt well with the failure itself, but closed floors again too
early afterwards and planned too tightly for announced people. On single days it did better in 86 to 130 of 180 runs. So
"only when something goes wrong" is not the answer either, at least for this model and this instruction. The recording
cost $4.18, the trial before it $0.05.

Done when: every disturbance on the list has a rules run and recorded AI runs.

## Step 9 – Temperature and energy ✅ (done)

Spec: `docs/specs/2026-12-18-temperature-energy.md`

- ✅ A simple climate model (`src/data/climate.ts`) works out temperature and electricity afterwards, for every wing of every office
  floor, from the finished day and an invented weather. Rule and AI do not know about it; the 900 recordings stay valid.
- ✅ Electricity is a row in the comparison, for the day, over all 36 days and with every disturbance. It does not decide who did
  better (Q's decision).
- ✅ A switch colours the building, the labels and the floor list by temperature.
- ✅ All climate numbers are invented (Q's decision); nothing from Building 59 was added and rule 7 stays as it is.

Result: closing more than half of the floor hours saves the rule 16% of the electricity, the AI 17%. With other assumptions it is 3% to
20% for the rule, and the AI needs less than the rule every time. At the desks in use it stays between 20° and 26° in every run.

Done when: the comparison shows energy and comfort next to the numbers from step 6, with the assumptions explained.

## Step 10 – The building manager (replaced)

Since 2026-12-25 the start page is the twin (see the top of this file); what follows is the way there. Its page is now `cooling.html`.

Concept: `docs/specs/2026-12-19-building-manager.md` · now: `docs/specs/2026-12-24-start-page-you-decide.md`

Q found the app hard to understand: what the AI does, what one can do, how to tell good from bad. New direction: something breaks, somebody acts, and one sees next
to it what happens when nobody does.

- ✅ A 2D trial of one event (two of five cooling units stop). Q understood it; it is in the history of the branch, not in the code.
- ✅ The whole scene in 3D with simple shapes (`src/scene/`). Scripted, no AI.
- ✅ Stop 1 (Q, 2026-12-20): yes, go on. Open: five people who do not know the project; a laptop without a graphics card; when the AI's own test comes.
- ✅ One floor in full quality, made in Blender (level 7). Stop 2 (Q, 2026-12-20): yes, all floors.
- ✅ All 13 office floors, the whole building and the cooling units in this quality; keyboard, phone layout, a still picture without 3D graphics.
- ✅ The scene is the start page, the app before it lives at `explore.html` (`docs/specs/2026-12-20-start-page.md`). Things on the start page: CC BY 4.0 (Q, 2026-12-20).
- ✅ The start page asks instead of telling: one building as an architecture model on a calm ground, temperature as the only strong colour, four switches
  the visitor sets, a curve that is also the clock (`docs/specs/2026-12-24-start-page-you-decide.md`, Q, 2026-12-24). One sentence on `explore.html`
  says how the AI did.
- Before it goes online (Q): a real phone, a laptop without a graphics card, and five people who do not know the project, with the address of Vercel's preview.
- Open: the AI's own test in this scene (a paid call, below $1, only with Q's OK); one more event after the other.

## Later / optional

- Look and feel. Done: night mode as a day–night cycle (real sun position for Amsterdam in `src/viewer/sun.ts`,
  windows lit per floor, time-lapse), the night diorama look on the island model v6 (`src/viewer/look.ts`, opens
  at 21:30), phone layout, the busiest half hour instead of zeros in the side panel at night, a picture and a
  message without WebGL. Open: hover highlight, smoother camera, loading progress.
- Breakdown by wing and zone.
- Questions in plain language ("Which floor is emptiest on Mondays?"). The page itself cannot
  hold a secret key. Options: recognise a set of question patterns (offline, limited); the visitor pastes their own
  key (flexible, a hurdle); a small proxy that holds the key (serverless function, e.g. on Vercel next to the site;
  best experience, needs a spending cap). Never commit keys. The Parquet
  tables can be queried with SQL in the browser (e.g. DuckDB-WASM). Answers must cite the numbers they used.
- A note on running the same app as a Microsoft Fabric app.
- Model improvements are requested in `docs/MODEL_REQUESTS.md`; the model sources live in `model/` and are built in a Blender session (see `model/README.md`).
