# Edge Occupancy 3D

A **simulated digital twin** of an office building in 3D: stop a lift, break a pump, change the weather, and see what it does to 1,267 people. Behind it: eight
weeks of **simulated** workplace occupancy in a model of The Edge, Amsterdam.

![The start page: the building with its floors apart after a pump has stopped; the upper floors are too warm](public/og-twin.jpg)

![The model at night: lit windows, street lamps, moonlight](docs/screenshot-night.png)
![The same island at 10:30 in the morning](docs/screenshot-day.png)
![An open floor with desk states](docs/screenshot-floor.png)

> **Simulated data.** The building's outer shape and its surroundings come from open geodata. Everything inside – floor
> layout, desk numbers, bookings, sensor readings, temperatures, electricity – is invented, and so is the weather. This project is not affiliated with the building's
> owner, operator or tenants.

## The start page: a building you can change

A **simulated digital twin**: one ordinary Tuesday. 1,267 people come through the entrance, take a lift, sit down, go to meetings, eat and go home.
People on the way are drawn as streams: the thicker a line, the more people. Click a thing, change it, and from that second on everybody reacts:

- **Lifts:** stop one or all six. Queues grow, people take the stairs or walk to other lifts.
- **Pumps:** stop one, or break its bearing. The water no longer reaches the top, the upper floors get warm, people look for a desk further down.
- **Cooling units:** stop one or all five. The whole building gets warmer.
- **The weather:** a heat wave, a dull day, rain, frost; also the season and the blinds. The sun goes round the building, blinds come down where it shines, and a
  broken pump that nobody goes home for at 20° sends almost half of the people home at 35°.
- **The boiler:** stop it, or let it leak. In summer nobody notices.
- **Floors and the canteen:** close one, and people find another desk, or lunch elsewhere.

"Outside" shows the building closed: its windows turn orange where it is too warm, blue where it is too cold, grey where a floor is closed, and are lit in the evening. "Inside" takes the
floors apart again.

Beside the building stands what followed from what, and how it would have been normally. Everything can be undone, and the time line goes to any moment.
Pumps, cooling units and the boiler can be opened to see how they work.

Nothing is connected to the real building, and all rules and numbers are invented (`docs/DATA_CONTRACT.md › The twin`). There is no AI on this page.

## The cooling failure (`cooling.html`): what would you do?

![The building at 14:00, most floors too hot, with four switches beside it](docs/screenshot-start.png)

- Two of five cooling units fail at 10:00. Four switches: blinds down, less hot air from outside, lights dimmed, windows open. One building shows in 3D
  which floors get too hot (above 26°: orange to red, with stripes); a number and a curve say how many of the 1,120 people are too hot, with your choice
  and if nobody reacts. All three good measures together: 95% less time in overheated rooms over the day. Open windows make it worse.
- The curve is also the time control. "Play the day" runs from the failure to 16:00. If nobody touches anything for 8 seconds, the page shows one
  possible answer.
- Look inside any of the 13 office floors with a click, and go as close as a desk. Arrow keys turn the building and change the floor, Enter goes from
  one group of desks to the next, Escape back.
- It is **scripted and simplified**: one chosen day, invented numbers, a small calculation (`src/scene/model.ts`). It shows no AI and proves nothing
  about one.

"The full simulation" leads to everything below, at `explore.html`.

## The full simulation

- Rotate the whole building, pull the 15 floors apart, open a single floor.
- Every desk and meeting room is coloured by state: free, booked and used, booked but not used (no-show),
  used without booking.
- Browse eight weeks of working days and move through the whole day, 00:00 to 24:00; KPIs (utilisation,
  booking rate, no-show rate, peak) follow the current view. Public holidays are greyed out, special days marked.
  When no desk is booked or used (nights, early mornings), the panel shows the building's busiest half hour of
  the day instead, says so, and offers a button to go there.
- **Day and night:** the sun stands where it really stood over Amsterdam at that date and time, so shadows move
  and the light turns warm at sunset. After dark the model looks like a lit miniature on its base: cool
  moonlight with soft shadows, warm light from the atrium on the forecourt and terraces, pools of light under the
  street lamps, and windows that glow on every floor – brighter where people are or the cleaning crew is.
  The app opens at 21:30; ▶ plays the day as a time-lapse (about 30 seconds a day).
- Click a desk or room to see its day at a glance, and for a desk its team and team days.
- **Floors needed:** for every day the side panel says how many of the 13 office floors would be enough, and
  which ones (e.g. 3 of 13 on an ordinary Friday, 10 on a Tuesday), with a line for the whole week. The rule:
  booked desks plus 20% for people who come without booking, then the fewest floors with that many desks. In the
  exploded view a label beside each floor shows its utilisation and whether it would stay open. "How this is
  calculated" shows the day's calculation and the counts behind every figure, including the two kinds of no-show.
- **Who runs the building:** the same simulated day run in different ways, side by side in a table: open floor hours
  (06:00 to 21:00), an estimate of the electricity the office floors need, people who had to move to another floor, people
  without a desk, and the fullest half hour (office desks booked or in use). A click on a column shows that run in 3D, in the figures and in the floor list; a
  switch shows the sums over all 36 open days.
  - **All open:** every office floor stays open.
  - **Fixed rule:** at 06:00 it closes the floors the day's bookings do not need, and at 18:00 the ones that are no
    longer needed for the people still in and the bookings still running. On Tuesday 21 April it gets by with 126
    instead of 195 floor hours; 330 people get a desk on another floor (bookings of people who then do not come
    included) and nobody is left without one.
  - **AI:** an AI model operates the simulated building, in five recordings per day; see below. A list shows every
    decision with the reason the model gave, and follows the clock.
- **What goes wrong?** Pick one of four disturbances: a floor fails at 11:00, a floor is out from 09:00 to 13:00, 150 more
  people come, or most people leave early. It then happens in every run of the day, and the app shows how the fixed rule and
  the AI reacted, for the day and over all 36 days. The clock jumps to it; before it, nothing differs from the normal day.
- **Temperature:** a switch next to the legend colours the building by temperature, every wing of every office floor for
  itself, for the run and the time you are looking at. In the morning closed floors are usually the cooler ones, because people,
  light and devices warm the open floors. On sunny days they end up the warmest, because nothing cools them; on dull days they
  stay cooler. On clear mornings the east side warms up first. Labels and floor list show the degrees. See
  [Energy and temperature](#energy-and-temperature).
- **Close or reopen a floor yourself:** open an office floor, set the clock and press "Close this floor from 11:00"
  or "Reopen from 11:00" (the button acts from the start of the half hour on the clock, like the desk colours). Your
  changes go on top of the run you were looking at and get their own column, "Yours": can you beat the rule? The day
  is calculated again in the browser: from 11:00 nobody sits on a closed floor, its people walk to free desks on other
  floors (same wing first, then the nearest floor), and those who find none go home. Everything before 11:00 stays as
  it was. A closed floor is grey in 3D, dark at night and marked in the floor list; a desk's details say where its
  user went. The changes are kept per day (and disturbance) until Reset or a reload.

Status: the twin on the start page, steps 1 to 3, 5 to 9 and `cooling.html` (step 10) of the roadmap (viewer, occupancy generator, floors needed, the simulation reacts,
fixed rules run the day, the AI runs the day, disturbances, temperature and energy), the night look, and hosting on Vercel with link previews (step 4). See
[docs/ROADMAP.md](docs/ROADMAP.md).

## Run it

Requires Node.js 22.18 or newer, up to 26 (the generator scripts are TypeScript run directly by Node).

```bash
npm install
npm run dev        # creates the data in public/data/, then serves http://localhost:5173
npm test           # checks the KPI maths, the data model, the sun position, the patterns in the data, closing a floor, disturbances, the fixed rule, the AI recordings, temperature and energy, the legal page, and the twin
npm run build      # creates the data, type-checks, static site in dist/
npm run generate   # only (re)create public/data/
npm run energy     # rewrites public/energy.json after a change of the climate assumptions (about half a minute, free)
```

## Put it online

The build is a plain static site in `dist/` and runs from any host and any sub-path.

**Vercel** (where the live site runs): import the GitHub repository as a new project and keep the defaults.
[`vercel.json`](vercel.json) sets the install and build commands (`npm ci`, then `npm run build`, which creates the
data first), the output folder `dist/`, and long browser caching for the hashed files in `assets/`. A push to
`main` updates the live site; other branches get a preview deployment. Vercel builds with the highest Node.js
major that `engines.node` in `package.json` allows (26); the upper bound keeps it from moving to a new major
on its own, so raise it on purpose (and the version in `.github/workflows/ci.yml` with it).

**Link previews** (the card shown when the address is shared) need the site's absolute address. On Vercel it
comes from `VERCEL_PROJECT_PRODUCTION_URL` during the build, so a custom domain is picked up with the next
deployment. Elsewhere set it when building: `SITE_URL=https://example.org npm run build`. Without either, the
build has no preview image tag. Each page has its own: [`public/og-twin.jpg`](public/og-twin.jpg),
[`public/og-start.jpg`](public/og-start.jpg) and [`public/og-image.jpg`](public/og-image.jpg) (see [docs/VIEWER.md](docs/VIEWER.md)).

**Visitor counts** come from [Vercel Web Analytics](https://vercel.com/docs/analytics): page views, visitors,
referrers, countries and devices, without cookies (visitors are told apart by a hash that changes every day).
It is switched on per project in the Vercel dashboard (Analytics › Enable); the page loads its script through
`@vercel/analytics` (`src/twin/page.ts`, `src/scene/page.ts` and `src/main.tsx`). In `npm run dev` it loads Vercel's debug script,
which only logs page views to the console and sends nothing. On any other host, and in `npm run preview`, the
script is missing: the browser console shows a failed script request and a note from Vercel Web Analytics, and
the app works as usual.

**Legal notice and privacy** ([`legal.html`](legal.html), linked in the footer): the operator's name, address
and email come from the environment variables `IMPRINT_NAME`, `IMPRINT_ADDRESS` (lines separated by a line break
or `|`) and `IMPRINT_EMAIL`, so they never enter the repository. On Vercel, set them under Settings ›
Environment Variables for Production, and for Preview if previews should show them. A production build
(`VERCEL_ENV=production`) stops with a clear message while one is missing, so the previous deployment stays
online; every other build shows "[not set: …]" in their place. An `IMPRINT_EMAIL` that is not an email address
stops every build. For local builds, put them in `.env.local`
(git-ignored). The page tells search engines not to index it (`noindex`).

## The AI operator

Does an AI do better than simple fixed rules on the same simulated day? A Claude model (Claude Haiku 5.5) ran all 36
open days, five times each. These are **recordings**, made once on a developer's machine and stored in
`public/ai-runs*.json`: the app replays the decisions on the simulation. Opening or building the app
asks no AI and needs no key.

**Result (December 2026): no, the fixed rule did better, in 5 of 5 recordings over all days.**

| 36 open days | All open | Fixed rule | AI, lowest to highest of 5 |
|---|---|---|---|
| Without a desk | 0 | 0 | 21 to 190 |
| Open floor hours | 7,020 | 3,303 | 3,146 to 3,211 |
| Moved to another floor | 0 | 12,143 | 16,699 to 17,312 |

The AI needed fewer floor hours, because it starts closing floors in the afternoon instead of waiting for 18:00. On single
days it did better than the rule in 103 of 180 runs. But in 33 runs it left people without a desk, which counts more than
any number of hours. Mostly it had miscounted: 597 of these 721 people come from answers that closed floors although fewer
desks looked free than people had to move. Another 29 come from closing at lunchtime, when desks looked free whose users
were only at lunch; the model had been told about that. The remaining 95 come from a simplification of the simulation: a
desk that somebody without a booking will use later is already taken.

### When something goes wrong

The same 36 days again, each with one of four disturbances, and again five AI runs per day. Each run goes on from the recording
of the normal day with the same number: up to the disturbance nothing differs, then both are told the same facts at the same
minute.

**Result (December 2026): still no. The fixed rule did better in 5 of 5 recordings with every disturbance**, because it left
nobody without a desk and the AI always left some people without one.

| 36 open days, AI: lowest to highest of 5 | Without a desk: rule | AI | Open floor hours: rule | AI | Moved: rule | AI | Single runs the AI did better in |
|---|---|---|---|---|---|---|---|
| Nothing goes wrong | 0 | 21 to 190 | 3,303 | 3,146 to 3,211 | 12,143 | 16,699 to 17,312 | 103 of 180 |
| A floor fails at 11:00 | 0 | 55 to 266 | 3,695 | 3,216 to 3,264 | 15,134 | 17,168 to 17,882 | 130 of 180 |
| A floor is out from 09:00 to 13:00 | 0 | 78 to 492 | 3,670 | 3,225 to 3,287 | 15,005 | 17,526 to 18,162 | 115 of 180 |
| 150 more people from 09:00 | 0 | 341 to 440 | 4,002 | 3,543 to 3,569 | 12,247 | 16,424 to 17,009 | 86 of 180 |
| Most people leave early from 14:00 | 0 | 77 to 355 | 2,980 | 2,887 to 2,948 | 15,420 | 17,555 to 17,938 | 93 of 180 |

- **The AI mostly handled the failure itself well.** When the floor failed at 11:00, nobody lost their desk through it in any of
  the 180 runs. When it failed at 09:00, the AI reopened too few floors in 3 of 180 runs: 9 people lost their desk at once, and
  29 more found none when they arrived in the next two hours. In both cases it did better than the rule on most single days,
  because the rule opens more floors than needed.
- **It then closed floors again too early.** Most people without a desk come from later answers that closed floors although
  fewer desks looked free than people had to move (708 of 949 and 1,033 of 1,305 people in the two cases with a failed floor).
- **It planned too tightly for announced people.** 914 of the 2,085 people without a desk are additional people who came
  and found none.
- Some of these people were already without a desk before the disturbance, in the recording the run goes on from: 95 in each of the
  first three cases, 400 of 1,081 when people leave early. Without them the rule is still ahead in all recordings.

How the rule reacts: it takes one of its two steps once more with the numbers of that minute, the morning step when a floor
fails, comes back or more people are announced, the evening step two hours earlier when people leave early. It has no
setting it did not have before.

### How it works

- At every full hour from 06:00 to 20:00 the model is shown what the building knows at that minute: the day's bookings,
  what the desk sensors have seen so far, and what its own decisions did. It never sees the future, and it is not told
  about the rule or its plan. The rule's evening step and its reaction
  to a disturbance read the same numbers.
- It answers which floors to close or reopen, with a reason. The simulation refuses what is not possible. The reasons
  are shown as the model wrote them; the numbers in them are its own and can be wrong.
- Goal of both, in this order: nobody without a desk, few open floor hours, few people who have to move. Both know the
  same rule of thumb: desks for the bookings plus 20% were almost always enough.
- The model does not always decide the same, so the app shows the first recording, not the best one, with the lowest and
  highest figure of all five. No recording was left out because of its result.

What this does not show: the settings of the rule (20%, 18:00, 10%) were chosen by trying them on these same 36 days, and
the model's [instruction](tools/operator-instruction.md) was tried on three of them (20, 21 and 24 April) before the
recording; nothing was changed after that. The wording of the news about a disturbance was tried on two days (21 and 24 April)
and not changed either. It is one model, one instruction and an invented building.

Recording again (only needed when the simulation or the instruction changes) costs money and needs an Anthropic account:
`npm run operate -- --trial` or `-- --record` says what it would do; only `--go` sends anything. Sign in with
`ant auth login`, or put `ANTHROPIC_API_KEY` into `.env` (git-ignored). `--disturbances` records the days on which something
goes wrong. The script stops at $10 over all recordings; so far they cost $5.71, trials included.

## Energy and temperature

Open floor hours are only a stand-in for what closing floors is good for. So a simple climate model works out, afterwards and for
every run, how warm the office floors are and how much electricity they need. Neither the fixed rule nor the AI knew about
it, so it does not count for who did better.

**It is an estimate with invented numbers, not the consumption of the real building or of any other.**

| 36 open days | All open | Fixed rule | AI, lowest to highest of 5 | Single runs in which the AI needed less than the rule |
|---|---|---|---|---|
| Nothing goes wrong | 162.6 MWh | 137.0 (16% less) | 135.0 to 135.7 (17% less) | 131 of 180 |
| A floor fails at 11:00 | 155.8 | 135.4 (13% less) | 132.2 to 132.8 (15% less) | 157 of 180 |
| A floor is out from 09:00 to 13:00 | 158.2 | 138.6 (12% less) | 134.5 to 135.3 (14 to 15% less) | 158 of 180 |
| 150 more people from 09:00 | 166.9 | 148.1 (11% less) | 142.6 to 143.4 (14 to 15% less) | 167 of 180 |
| Most people leave early from 14:00 | 154.5 | 129.4 (16% less) | 127.9 to 128.7 (17% less) | 127 of 180 |

- **Closing more than half of the floor hours saves about a sixth of the electricity.** On a closed floor the ventilation stops and
  less light is on. What is always on stays on, and people take their devices with them. Single days range from 4% (19 May)
  to 34% (1 May).
- **The AI needs a little less than the rule,** because it keeps fewer floors open. The price is people without a desk; that
  they need no electricity either explains less than a tenth of the difference.
- **How much is saved depends on the assumptions, who needs less does not.** Changing one assumption at a time gives 3% to 20% for the
  rule: least when the light is switched desk by desk, most when little is always on. All five AI recordings need less
  than the rule every time. A test goes through the list.
- **At the desks in use it stays between 20° and 26°** in every run. That rests on one assumption: every floor is back at 23° the next
  morning. The electricity for that is counted. It does not prove that closing floors costs no comfort.

How it works, with the values in [`tools/assumptions.ts`](tools/assumptions.ts) › `climate`:

- Every wing of every office floor has one temperature, followed in half-hour steps: sun through the windows, outside air, people,
  light, devices and ventilation. Open floors are heated below 21° and cooled above 24° from 06:00 to 21:00. Closed floors get no
  fresh air and no cooling.
- 2 W per m² are always on, light needs 5 W per m² in every team zone with somebody in it, a desk in use 60 W, fresh air 0.7 l/s per
  m² and 7 l/s per person at 1.5 W per l/s. 1 kWh of electricity gives 6 kWh of cooling or 4 kWh of heat.
- The weather is made up with the same fixed seed: an ordinary Dutch spring with highs from 10° to 23°. The sun stands where it
  really stood. The round numbers were checked against published long-term averages of the Dutch weather service
  ([KNMI](https://www.knmi.nl/)) and typical clear-sky values ([PVGIS](https://joint-research-centre.ec.europa.eu/photovoltaic-geographical-information-system-pvgis_en),
  EU Joint Research Centre); no data from there is in this repository.
- Left out: heat moving between floors, blinds, shade from neighbours, humidity, lifts, hot water, solar panels, the ground floor and
  level 1.

Rules in detail: [docs/DATA_CONTRACT.md](docs/DATA_CONTRACT.md) › Temperature and energy.

## The data model

The occupancy data is a small **star schema**: six dimension tables (date, half hour, floor, place, team,
person) and four fact tables (bookings, sensor presence, sensor gaps, cleaning rounds), one
[Parquet](https://parquet.apache.org) file each in `public/data/`, about 0.7 MB in total. Facts are events with
exact times, not pre-cooked cells; the app turns them into half-hour states with three written rules
(a booking or sensor reading counts when it covers at least half of a half hour). Being plain Parquet, the
files can also be read by tools such as DuckDB, pandas or Power BI. Tables, columns, diagram and rules:
[docs/DATA_CONTRACT.md](docs/DATA_CONTRACT.md).

## How the occupancy data is made

Every value is invented by [`tools/generate.ts`](tools/generate.ts) from a fixed seed: run it twice and you get
the same files, byte for byte. The simulation works with **people, not desks**, so the patterns come out of
their behaviour. All numbers below are round, made-up assumptions for a fictional hybrid office and live in
one file, [`tools/assumptions.ts`](tools/assumptions.ts).

- **Teams.** Each zone on the office floors (levels 2–14) is one team: 106 teams, about 2,100 people.
  A team has 1.2 to 1.5 people per desk, so not everybody fits in on the busiest days.
- **Weekdays.** On an ordinary day a team wants roughly 55% of its desks on Monday, 80% on Tuesday, 70% on
  Wednesday, 75% on Thursday and 30% on Friday.
- **Team days.** Every team has one or two fixed team days, mostly Tuesday to Thursday, when more people come.
- **People.** Everybody has two favourite days, comes more or less often than their colleagues, and has a
  usual arrival and leaving time that varies a little from day to day.
- **Booking.** 80% always book, 10% book now and then, 10% never book and just sit down ("used without
  booking"). Six in ten bookings cover the whole working day, the rest the person's usual hours.
- **Desks.** People book their usual desk; if it is taken, another desk of their team, then the nearest zone. People
  without a booking who find their own floor full leave without looking on other floors (21 people in the eight weeks,
  on three Tuesdays); "without a desk" in the app does not count them, because it happens in every run alike.
- **No-shows.** Per team 5–20% of bookings are not used at all – more on Mondays, Fridays and in the school
  holiday.
- **Lunch.** A desk sensor sees the desk empty while its user is at lunch, so a booked desk shows "booked, not
  used" for that half hour. The same holds before a late arrival or after an early departure.
- **Calendar.** Eight weeks, 6 April to 29 May 2026. Closed on Easter Monday, King's Day, Ascension Day and
  Whit Monday. Fewer people on Liberation Day, half as many on the bridge day after Ascension, and in the
  May school holiday many parents take the week off.
- **Guests.** Level 1 (conference and training) has guest desks without a team, mostly used without booking.
- **Meeting rooms.** Booked for 30–90 minutes (longer in large rooms and on levels 0 and 1), mostly
  mid-morning and mid-afternoon, and more often when their floor is busy. About 15% of room bookings are not
  used; now and then a room is used without booking.
- **Sensor gaps.** About one desk-day in 300 has no data.
- **Night.** Nobody arrives before 06:00 or stays after 21:00. From about 18:30 three cleaning crews work
  through the floors from the top, 35–55 minutes per floor.
- **Disturbances** (only when a visitor picks one): the floor with the most bookings of the day loses its power from 11:00 on
  or from 09:00 to 13:00; or 150 people without a booking arrive between 09:00 and 10:30 because a neighbouring building is
  shut; or 70% of the people go home between 14:00 and 15:30 because of a storm warning. All of it is invented, with the same
  fixed seed; the rules are in [docs/DATA_CONTRACT.md](docs/DATA_CONTRACT.md) › Disturbances.
- **A closed floor** (only when the fixed rule, the AI or a visitor closes one): people walk about 10 minutes to a free
  desk, one with no booking still to run and nobody who needs it any more that day. The search has no random draw, so
  the same actions always give the same day; the rules are in [docs/DATA_CONTRACT.md](docs/DATA_CONTRACT.md) › Actions.

What comes out (ordinary days, whole building): peak desk utilisation of about 68% on Tuesdays, 62% on
Thursdays, 57% on Wednesdays, 40% on Mondays and 18% on Fridays.

### Calibrated with an open dataset

Only the **shape of the working day** comes from real measurements: people counts from Building 59 at
Lawrence Berkeley National Laboratory ([dataset](https://doi.org/10.7941/D1N33Q), CC0;
[paper](https://doi.org/10.1038/s41597-022-01257-x)). From 170 ordinary weekdays (May 2018 to February 2019),
[`tools/calibrate.ts`](tools/calibrate.ts) derives the presence per half hour and fits a simple day pattern
to it: arrival around 08:45 (spread about an hour), leaving around 16:40, about a fifth leave in the late
morning, and 44% are away from their desk for lunch from about 12:05. The simulated day follows the measured
curve within about 2 percentage points on average. Only this summary is stored
([`tools/calibration.json`](tools/calibration.json)); the raw data are not part of the repository.

The weekday profile is deliberately **not** taken from Building 59: those counts are from before the pandemic,
when Fridays were only about 7% below an average day. In today's hybrid offices the gap is much larger, so the
weekday levels above are assumptions.

To repeat the calibration: download `Building_59.zip` from the dataset page, extract
`Bldg59_clean data/occ.csv`, then run `npm run calibrate -- "path/to/occ.csv"`.

## How it is built

| Part | Where | Notes |
|---|---|---|
| 3D model | `public/edge.glb` | Built by script in Blender from open data, see `model/` |
| Place catalogue | `public/manifest.json` | 1,644 desks and 192 rooms with id, position and outline |
| Occupancy generator | `tools/` | Simulation (one day at a time, with or without actions and a disturbance), assumptions, calibration; writes the Parquet tables to `public/data/` |
| AI operator | `tools/operate.ts`, `tools/operator.ts`, `tools/operator-instruction.md` | Records a Claude model running the simulated days; the only code that talks to an API, never part of the site |
| Data layer | `src/data/` | Table schema, loaders, events → half-hour states, KPIs, the floors-needed rule (`floorsNeeded.ts`), actions (`actions.ts`), what can go wrong (`disturbances.ts`), the day recalculated in the browser (`whatIf.ts`, runs the simulation from `tools/`), what the building knows at a minute (`snapshot.ts`), the runs that are compared (`runs.ts`: all open, fixed rule, AI, the visitor's own), the recordings (`recordings.ts`), the sums over all days (`allDays.ts`), weather, temperature and electricity (`weather.ts`, `climate.ts`, `energyFile.ts`) |
| Electricity of all runs | `public/energy.json`, `tools/energy.ts` | Worked out from the recordings, committed, checked by the tests |
| Viewer | `src/viewer/` | three.js scene with a thin React wrapper; temperature view in `heatView.ts` and `heat.ts`; sun position and daylight in `sun.ts`; backdrop, night lights and post-processing (ambient occlusion, bloom) in `look.ts` |
| Start page: the twin | `index.html`, `src/twin/`, `tools/twinPlan.ts` | The day runs second by second in a web worker with the visitor's changes and weather (`sim.ts`, `climate.ts`); streams, machines, floors, sun and rain in three.js |
| Cooling failure | `cooling.html`, `src/scene/`, `model/Skripte/build_kit.py` | The question page: calculation, switches and clock, one building in three.js; people, furniture and the light on the floors made in Blender |
| UI of the full simulation | `explore.html`, `src/App.tsx`, `src/useRuns.ts`, `src/ui/`, `src/styles.css` | Plain React and CSS; which run is shown in `useRuns.ts`; what goes wrong, the comparison table, the AI's decisions, floor list and "How this is calculated" in `src/ui/` |
| Hosting | `vercel.json`, `vite.config.ts`, `@vercel/analytics` | Vercel settings; link-preview tags with the site's address; visitor counts |
| Link previews | `src/legal/preview.ts` | Address and picture of each page |
| Legal page | `legal.html`, `src/legal/imprint.ts` | Legal notice and privacy policy; the operator's data is filled in at build time |

Details: [docs/DATA_CONTRACT.md](docs/DATA_CONTRACT.md) (data and model), [docs/VIEWER.md](docs/VIEWER.md)
(light, look and rendering).

The 3D view of the full simulation only renders while something changes, so it costs nothing when idle. Right after loading it times a
few frames (about two seconds; a few seconds on very slow machines): on slow graphics it turns off ambient occlusion and, if needed, renders at a
lower pixel density; below 10 frames per second it does both at once. `explore.html?ao=0` turns ambient
occlusion off, `?ao=1` keeps it on. A browser without WebGL 2 sees a picture of the model and a short
explanation instead of the 3D view; the figures and the time controls keep working.

## Data sources and licences

- **Code, simulated data and AI recordings:** [MIT](LICENSE).
- **3D model with its place catalogue, the people, things and the pump on the start page and in `cooling.html`, preview images and screenshots:**
  [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/); please credit qmalikGH.
- **Data by others:** building outline, heights and neighbouring buildings from 3DBAG (CC BY 4.0), roads, rail, water and
  green areas from OpenStreetMap (ODbL), time-of-day calibration from LBNL Building 59 (CC0). The licences of 3DBAG and
  OpenStreetMap also apply to the parts of the 3D model made from their data.

Details and a credit line to copy: [ATTRIBUTION.md](ATTRIBUTION.md).
