# Temperature and energy

Status: implemented · Date: 2026-12-18 · Branch: `feat/temperature-energy`

> Roadmap step 9. A simple climate model works out, for every run of a day, how warm the office floors are and how much
> electricity they need. Builds on step 8 (`docs/specs/2026-12-18-disturbances.md`); all 900 AI recordings stay valid.

## Goal

The comparison table gets one more row: the electricity the office floors need on the selected day, for all open, fixed rule, AI
and the visitor's own changes, also with every disturbance. For all open, rule and AI it is also summed over all 36 days (as for the
other figures, "Yours" belongs to one day). A switch "Occupancy / Temperature" colours
the building by temperature: closed floors get warmer and warmer during the day while open ones are kept cool, and on clear
mornings the east side warms up first. "How this is calculated" explains every assumption.

## Why

Until now the comparison counts open floor hours. They are only a stand-in for what closing floors is good for: energy. This step
shows how much of it is really saved, and whether anybody pays for it with a warm or cold desk.

Q's decisions on 2026-12-18:

- Energy and temperature, both.
- Energy is shown, but does not decide who did better. Neither the rule nor the AI knew about it, so the goal and its order stay,
  and nothing is recorded again.
- All climate numbers are invented. Nothing from Building 59 is added; rule 7 in `CLAUDE.md` stays as it is.
- The electricity to bring every wing back to 23° at the end of the day is counted in full (2026-12-19).

Measured before this spec with a trial model outside the repository (section 2; electricity of the office floors, sums over 36 days):

| Disturbance | All open | Fixed rule | AI, five recordings | AI needed less than the rule on |
|---|---|---|---|---|
| None | 162.6 MWh | 137.0 (−16%) | 135.0 to 135.7 (−17%) | 131 of 180 single days |
| A floor fails at 11:00 | 155.8 | 135.4 (−13%) | 132.2 to 132.8 (−15%) | 157 |
| A floor is out, 09:00 to 13:00 | 158.2 | 138.6 (−12%) | 134.5 to 135.3 (−14% to −15%) | 158 |
| 150 more people from 09:00 | 166.9 | 148.1 (−11%) | 142.6 to 143.4 (−14% to −15%) | 167 |
| Most people leave early | 154.5 | 129.4 (−16%) | 127.9 to 128.7 (−17%) | 127 |

What this says, and what the app should make clear:

- **Closing more than half of the floor hours saves about a sixth of the electricity.** Ventilation stops on a closed floor and fewer
  places are lit. What is always on stays on, and people take their devices with them. Single days differ a lot: 4% (19 May) to 34% (1 May).
- **The AI needs a little less than the rule,** because it keeps fewer floors open. The price is known from step 7: people without a
  desk. That these people are missing saves electricity, too, but little: at most 0.24 of the 4.7 to 5.5 MWh with 150 more people, less
  than 0.1 without a disturbance. The figures are for the use that is left, in every run.
- **The percentage depends on the assumptions, the order does not.** Changing one assumption at a time (the list in section 2) gives 3%
  to 20% for the rule. Two matter most: how finely the light is switched, and what is always on. All five recordings
  of the AI needed less than the rule in every variant.
- **At the desks in use on the office floors it stays between 20° and 26°** in every run. This rests on the assumption that every floor
  is brought back to 23° overnight; the electricity for that is counted. It is not proof that closing floors costs no comfort.
- **The sun shows less than expected.** On clear mornings the east wings are up to 1.5° warmer than the west wings; in the evening the
  west is at most 0.5° ahead, because open floors are cooled from 24° on. What is easy to see are the closed floors: up to 27.5°,
  while open ones stay below 25° (a floor that was without power: 25.5° when it opens again).

## Scope

- In: the weather, the climate model, the energy row, the temperature view, the explanation, one new file with the figures of all
  900 recorded runs, docs.
- Out (explicitly not part of this change):
  - Rule, AI or visitor setting temperatures; a disturbance like "hot day" or "cooling fails"; new recordings.
  - Energy in "who did better".
  - The ground floor and level 1. They are the same in every run and have no temperature.
  - Costs in euros, CO₂, solar panels, gas, hot water, lifts. Comparison with a real building's consumption.
  - Heat moving between floors or wings (tried for the floors: no difference in the energy), shade from neighbours, blinds, humidity.
  - Changes to `public/ai-runs*.json`, the Parquet files, `edge.glb` or `manifest.json`.

## 1. The weather

Invented, for every calendar day from 6 April to 29 May 2026 (day i = 0 … 53). Each date has its own random stream,
`stream(seed, 'weather', date)`, with two draws in this order: the deviation, then the clouds.

- Deviation from the trend: `d = 0.7 · d of the day before + √(1 − 0.7²) · 3° · normal`, starting from 0 before 6 April.
- Mean of the day: `8.5° + 6° · i / 53 + d`.
- Clear share, 0.1 (dull) to 1 (clear): `0.5 + 0.12 · d / 3 + 0.28 · normal`, cut off at both ends.
- Temperature at minute m: `mean + 4.5° · (0.5 + 0.8 · clear) · cos(2π · (m − 960) / 1440)`, so warmest at 16:00, coldest at 04:00.
- Sun, from its height h and direction (`src/viewer/sun.ts`): direct `1150 · exp(−0.14 / sin h) · clear` and from the sky
  `60 · √(sin h) · (3 − 2 · clear)`, both in W/m². On a wall: direct × cosine of the angle between the sun and the
  wall's outward normal (never below 0), plus half the sky light, plus 10% of what reaches the ground (`direct · sin h + sky`). No sun when
  h ≤ 0.

The result is an ordinary Dutch spring: highs from 10° to 23°, no heat wave and no frost. The round numbers were checked against
published long-term averages of the Dutch weather service (KNMI) and typical clear-sky values (PVGIS, EU Joint Research Centre); no data
from there is in the repository. The README says so.

## 2. The climate model

One pure function (`src/data/climate.ts`) takes a finished day and gives back temperatures and electricity. It never changes the day.

**Units.** Every wing of every office floor is calculated by itself: 36 of them (level 13 has two wings, level 14 one). Area and walls
come from the outlines in `manifest.json`; walls are as high as the storey (`z_oben − z_unten`). A wall counts as an outer wall when both its
ends lie within 0.5 m of the same edge of the convex hull of all level 2 outlines. All others have neither sun nor loss: they face the
atrium or another wing. Left out as well: the north wall of the east wing above level 2, where the atrium roof slopes, and roofs and floors.

**Input per wing and half hour,** from what the app already shows:

- Desks in use: states `1` and `3`. A desk whose sensor delivers nothing counts as empty (about 1 in 300). Meeting rooms have no head count in
  the simulation; the model assumes that the people in them are the ones counted at their desks.
- Light: the share of the wing's team zones (all `zone` values of its desks and rooms) with a desk or room in use. While a floor is cleaned
  all of it is lit: the larger of that share and the share of the half hour the cleaning takes. No data and closed count as not in use.
- Open, cleaned, without power: the exact share of the half hour. Desks in use and their light count for the whole half hour.
- Cleaning rounds and the power failure are not part of a finished day (`OccupancyDay`); they are handed over separately, the rounds by date
  (the list of open days and `Occupancy.cleaning` count differently). A floor can be closed and without power, or closed with the power
  back.

**Assumptions** (new block `climate` in `tools/assumptions.ts`), and the variants for the range in the explanation:

| What | Value | Variants |
|---|---|---|
| Always on (network, sensors, emergency light, extract fans), day and night, also on closed floors | 2 W per m² | 1, 4 |
| Light where it is on | 5 W per m² | 3, 8 |
| Light is switched | per team zone, all zones of a wing the same size | per desk: the share of the wing's desks in use, rooms left out; per wing: all of it as soon as a desk or room is in use. Cleaning as above |
| Laptop and screen, per desk in use | 60 W | 40, 120 |
| Warmth of a person | 75 W | – |
| Fresh air on an open floor, 06:00 to 21:00 | 0.7 l/s per m² and 7 l/s per person | 0.35, 1.4 per m² |
| Fans (their own heat is left out) | 1.5 W per l/s | 1, 2.5 |
| Fresh air comes in at | 18°, or the outside temperature if that is warmer. A heat exchanger warms it with the used air, without extra electricity | – |
| Open floor, 06:00 to 21:00 | heated below 21°, cooled above 24°, full power one degree further, rising evenly | – |
| Closed floor, and every floor at night | heated below 17°, not cooled | – |
| Full power | heating 40, cooling 35 W per m² | – |
| Heat pump | 1 kWh of electricity gives 4 kWh of heat or 6 kWh of cooling | cooling 3, 20 |
| Outer wall | half window (1.0 W/m²K), half wall (0.2 W/m²K); leaks of 0.1 air changes per hour at 2.8 m room height | – |
| Sun through a window | 30% | 20%, 50% |
| The building stores | 45 Wh per m² and degree | 30, 72 |
| Every day starts at midnight with | 23° in every wing | 22°, 24° |
| Weather | section 1 | 8° warmer, 8° colder |

**One step** (half hour; air 1200 J per m³ and degree, leaks 0.33 Wh per m³ and degree). Heating or cooling depends on the temperature at the start
of the step. With K = walls + leaks + fresh air (all per degree) and G = sun + light + devices + always on + people + heating − cooling:
`target = (K_outside · outside + K_air · incoming + G) / K`, `new = target + (old − target) · exp(−K · 0.5 h / stored)`. The sun and the outside
temperature are taken at the middle of the step; the temperature of a half hour is the one at its
end. On a floor that is open for a part of the half hour, air and cooling count for that part.

**Every day stands on its own,** like everything else in the app: it starts with 23° everywhere. So that no run gets warmth or cooling for
nothing, the electricity to bring every wing back from its temperature at midnight to 23° is counted, with the heat pump's two
factors ("back to 23°": 13.6 of 137.0 MWh for the rule, 7.4 of 162.6 MWh for all open). In 10 of the
1,260 runs, all with a disturbance on a cool day, a wing ends slightly below 23° (at most 0.3°); that is counted as heat.

**A floor without power** has no light, no air, no heating or cooling and nothing that is always on, also while it would be cleaned.

**Figures of a run:** electricity in kWh for the whole day (00:00 to 24:00), split into always on, light,
devices, fresh air, cooling, heating and back to 23°. The total is rounded to whole kWh before runs are added up or compared; the
parts are rounded one by one for display and can add up to a few kWh more or less. Also the hours people worked below 20° or above 26°
(desks in use × time, with the unrounded temperature of their wing; exactly 20° and 26° are fine). Heating during the day is 0 in every run of these eight weeks; the explanation says so.

Expected figures (from the trial, to be confirmed by tests; a deviation needs a named cause):

| Day | All open | Fixed rule | AI, recordings 1 to 5 |
|---|---|---|---|
| Mon 20 Apr | 4,550 | 3,612 | 3,737 · 3,636 · 3,667 · 3,791 · 3,708 |
| Tue 21 Apr | 4,811 | 4,451 | 4,369 · 4,493 · 4,498 · 4,468 · 4,459 |
| Fri 24 Apr | 4,186 | 3,021 | 3,051 · 3,074 · 3,006 · 3,173 · 3,001 |

Parts on Tue 21 April, all open and fixed rule: always on 1,477 and 1,477, light 1,802 and 1,525, devices 482 and 482, fresh air 569 and
425, cooling 273 and 207, back to 23° 209 and 335.

## 3. The file with the figures

- The four figures of a run (`RunFigures`) stay exactly as they are. The recordings store them and the tests compare them as a whole; a
  fifth one would make all 900 recordings look outdated. Energy gets its own type and function next to them.
- The app works out the shown day itself (about 1 ms per run). The spread of the five recordings and the sums over 36 days need all 900
  recorded runs, about 23 seconds of computing. That is too slow for the browser and for `npm run generate`.
- So there is one small file, `public/energy.json` (24 KB), committed: for every open day, without and with each disturbance, the kWh
  and the hours outside 20° to 26° of all open, the rule and the five recordings, plus a fingerprint of the climate assumptions. `npm run
  energy` writes it. It asks no model and costs nothing.
- The tests that already replay all runs also check it: 900 recorded ones and 360 of all open and the rule. If an assumption changes and the
  file was not written again, the fingerprint no longer fits, even when no figure changes; the test fails and says which command to run.
- Without a valid file the app shows the energy of the selected day without the spread, and no energy over all days.

## 4. What it looks like

```
Who runs the building
[ Tue 21 Apr ]  [ All 36 days ]
                          All open   Fixed rule        AI
Open floor hours               195          140       131
                                                  126–139
Energy, estimate             4,811        4,451     4,369
kWh, office floors                      7% less  7–9% less
Moved to another floor           0          447       460
...
```

(Open floor hours and moves above are invented examples, the energy is from the trial.)

- **Row "Energy, estimate"** below the open floor hours, "kWh, office floors" in small print; over all days in MWh with one decimal. Small
  under the value, in words: how much less than "All open" ("the same" and "more" are possible, for example for "Yours"); for the AI the range
  of the five recordings.
- **All 36 days:** the sentence about who did better stays. One more line says who needed less electricity, and that neither the
  rule nor the AI knew about energy.
- **Switch "Occupancy / Temperature"** above the time, next to the legend. It starts with "Occupancy" and then everything looks as today.
  With "Temperature":
  - The legend becomes a colour scale from 22° to 28° in steps of 0.5° with numbers, in the same height, so the picture does not jump.
    A step includes its lower limit; below 22° and from 28° on the end colours are used.
  - Every temperature shown is the one at the time on the clock: exact at the full and half hours, in between on a straight line. So a floor
    that is opened at 11:00 still shows at 11:00 how warm it had become.
    The colours are not those of the desk states and can be told apart with a colour vision deficiency.
  - **3D, building and floors:** every wing of an office floor is a plain block in its colour, like a picture from a thermal camera.
    A click on a block does what a click on the facade does. Not lit, without ambient occlusion and glow, and corrected for the tone mapping of the picture (`src/viewer/look.ts`), so it looks the
    same by day and by night.
  - **3D, one floor open:** the floor of each wing has its colour; desks and rooms turn neutral.
  - **Labels and floor list** show the mean temperature of the floor (by area) with one decimal instead of the utilisation. Heading, closed marks
    and "out of order" follow the clock, also at night when the list otherwise reports on the busiest half hour. A closed floor
    says "closed" and its temperature.
  - **Ground floor and level 1** keep their normal look and show "–". With one of them open, its desks turn neutral and a note says
    that no temperature is calculated there.
  - A line above the floor list: "All day between 20° and 26° at the desks in use", or for how many desk hours it is not.
  - It also works without WebGL, where the legend is missing today: the switch stays, and the floor list is the temperature view.
- **Outside temperature** in the line with sunrise and sunset, marked as invented: "simulated weather: 14°".
- **Footer:** "… all occupancy, weather, temperature and energy values are invented."
- **"How this is calculated"** gets a section "Energy and temperature": the parts of the shown run as a small table next to "All open"; the
  assumptions in plain words; that this is a simple model and not the real building's consumption; what is left out; that every
  floor is assumed to be back at 23° by the next morning and that this is counted; that people who went home need no electricity here.
  And the range, worded as what it is: "Over all 36 days, with nothing going wrong, the rule saves 16%. With other assumptions it is 3% to
  20%: least when the light is switched desk by desk. Single days differ more."
- On a day the building is closed there is no energy and no temperature, like the other figures.
- Wording: "simulated", "estimate"; never "measured", never "digital twin".
- Phone width (375 px) and 1440 px with four columns: no sideways scrolling, no number cut off.

## Files and interfaces

- `tools/assumptions.ts`: block `climate`. `src/data/weather.ts` (new, pure): the weather of a date, the sun on a wall.
- `src/data/climate.ts` (new, pure): the wings from the manifest, `climateOfDay(day, …)` with temperatures per half hour and wing, the kWh by
  part and the hours outside 20° to 26°. It takes the assumptions as a parameter, so the tests can vary them.
- `src/data/types.ts`, `src/data/manifest.ts`: the outline of each wing per floor (already in `manifest.json`, dropped so far).
- `src/data/energyFile.ts` (new): type, parser and sums of `public/energy.json`. `tools/energy.ts` (new) and the script `energy` in
  `package.json`. `tools/replay.ts`: the climate of a run.
- `src/viewer/sun.ts`: the time zone offset once per date instead of at every call (20 ms per day today).
- `src/viewer/EdgeScene.ts`, `src/viewer/EdgeViewer.tsx`, `src/viewer/look.ts`: the blocks and `setTemperatures(…)`, null for the normal look.
- `src/useRuns.ts`, `src/App.tsx`, `src/data/load.ts`, `src/ui/RunComparison.tsx`, `src/ui/FloorList.tsx`, `src/ui/CalculationPanel.tsx`,
  `src/ui/format.ts`, `src/styles.css`; `src/ui/Temperature.tsx` (new: switch and scale).
- Tests next to each of them; the check of `public/energy.json` in the existing replay tests.
- Docs: README (assumptions, results, KNMI and PVGIS as the check), ROADMAP, DATA_CONTRACT, VIEWER, `CLAUDE.md`.

## Plan

Written on 2026-12-19 after reading the code, before any of it is changed. Steps 1 to 4 are pure calculation and are finished and tested
before anything on screen changes.

1. **Numbers and weather.** `tools/assumptions.ts`: block `climate` with every value of section 2, the sun and the weather, and how the
   light is switched (`zone`, `desk` or `wing`). `src/data/weather.ts` (new): weather of a date, outside temperature at a minute, sun on a wall.
   `src/viewer/sun.ts`: the time zone offset once per date. Tests: the points about the weather under "Done when".
2. **Climate model.** `src/data/manifest.ts` and `types.ts`: the outline per wing. `src/data/climate.ts` (new): the 36 wings with area, outer
   walls and team zones; `climateOfDay({ date, states, closures, cleaning, outage }, assumptions)` gives the temperatures (49 values per
   wing, 00:00 to 24:00), the parts in kWh and the desk hours outside 20° to 26°; `temperatureAt(minute)` on a straight line between two
   half hours. It reads the half-hour states, so the app, the tools and the tests feed it the same way. Tests first, one per point under
   "Done when"; then the expected figures of 20, 21 and 24 April and the parts.
3. **Runs and file.** `tools/replay.ts`: the climate of a run, with the cleaning rounds of its date and the outage. `src/data/energyFile.ts` (new): type,
   parser, sums, and a fingerprint of the block `climate`. `tools/energy.ts` (new) and `npm run energy` write `public/energy.json` with all 1,260
   runs. A file whose fingerprint does not fit is treated like a missing one.
4. **Tests over all runs.** The replay tests of the recordings also compare the energy, in the same pass; a new `tools/energy.test.ts` checks all
   open and the rule for the five cases, the sums in "Why", the fingerprint, and the range over the variants of section 2. Its own
   file, so it runs next to the others.
5. **Table.** `src/data/load.ts` loads the file; `src/useRuns.ts` works out the climate of every shown run; `src/ui/RunComparison.tsx` gets the row
   with "less", "the same" or "more" and the sentence over 36 days; `src/ui/format.ts` the texts, with tests.
6. **Temperature view, panel.** `src/ui/Temperature.tsx` (new): switch and scale, in the place of the legend and in one row with it, also without
   WebGL. `src/ui/FloorList.tsx` and the labels: temperature and marks at the time on the clock, "–" for the ground floor and level 1.
   `src/App.tsx`: the state of the switch, the simulated outside temperature, the footer. The desks turn neutral by getting the
   colour of a free desk.
7. **Temperature view, 3D.** `src/viewer/EdgeScene.ts`: one block per wing in the group of its floor, so it moves with the exploded view, and one
   plate per wing for the open floor; made once, afterwards only their colours change. `setTemperatures(null)` hides them and shows
   the facades again. Clicks hit the blocks. `src/viewer/look.ts`: glow and ambient occlusion are turned to zero in this view without touching the
   automatic quality step. Colours are corrected for the tone mapping by its inverse, with a test. The scale's colours are checked by
   calculation for equal steps, colour vision deficiency and brightness.
8. **Explanation.** `src/ui/EnergyExplained.tsx` (new), used by `CalculationPanel.tsx`: parts of the shown run next to "All open", assumptions read
   from the block `climate`, what is left out, the range.
9. **Browser check** of the points under "Done when", 1440 × 900 and 375 × 812, with captured images; build; time of `npm run generate` before and
   after.
10. **Docs:** README, ROADMAP, DATA_CONTRACT, VIEWER, `CLAUDE.md` (layout, commands, known rough edges); spec status `implemented`.
11. **Checks before the pull request.** Codex reads the finished diff before it is committed (`/codex-check diff`); its test cases become
    tests. Then the commit, then `/review-branch` with the agents of this repository. No push before Q says so.

Decided while planning, for Q's OK with this plan: the model reads the half-hour states instead of the exact minutes; the temperature view turns
glow and ambient occlusion off for the whole picture; everything is committed at the end, after the check by Codex, instead of step by
step.

Done differently from the plan, or added while building:

- The blocks and plates are in a file of their own, `src/viewer/heatView.ts`, the colour scale in `src/viewer/heat.ts`; the runs behind the file in
  `tools/energyRuns.ts`.
- The scale has one hue from light (cool) to dark (warm), so it can be read without seeing the hue.
- In the temperature view the glass of the atrium is hidden in the building view, too: it would change the colours behind it.
- With a floor open, a line gives the temperature of each of its wings.
- The marks "needed by the morning plan" are not shown in the temperature view; the list has the temperature there.
- The names of the rows in the comparison may wrap, and with four columns ("Yours") the columns are narrower: four digits did not fit.

## Done when

Checks Claude can run itself, each with a pass/fail result:

- [x] `npm run typecheck`, `npm test` and `npm run build` pass without a key and without network
- [x] Nothing else changed: the pinned Parquet checksums match, the five `ai-runs` files are byte-identical to `main`, and
      `tools/recordings.test.ts` still compares the same four figures
- [x] Weather: the same seed gives the same weather; highs between 8° and 26°; changing it changes no occupancy value
- [x] Climate model, each with a small test: more people need more electricity; a closed floor needs less than the same floor open; a
      floor without power needs nothing while it is out, also while it is cleaned, and what is always on comes back with the power although the
      floor stays closed; a made-up hot day gives hours above 26°, and exactly 26° gives none; no sun at night; on a clear day with all floors open and nobody in, east is
      warmest before south and south before west; a closed floor gets warmer from morning to evening on such a day; the
      unrounded parts add up to the total; the day given to it is unchanged
- [x] The figures in sections "Why" and 2, and no hour at a desk below 20° or above 26° in any of the 1,260 runs
- [x] The range in the explanation (3% to 20%) comes out of a test that goes through the variants in section 2, and in each of them all
      five recordings need less than the rule
- [x] `public/energy.json` equals the replay of all 1,260 runs; changing any one climate assumption, also one without effect on the figures,
      makes a test fail that names `npm run energy`; a missing or damaged file leaves the app working as described in section 3
- [x] The energy of the selected day in the app equals the file, for every run and disturbance (tried in the browser for 20, 21 and 24
      April, all five cases, recordings 1, 3 and 5)
- [x] `npm run generate` is not slower than before; one run of a day takes at most 5 ms for the climate model in Node
- [x] Browser, Tue 21 and Fri 24 April, without and with a disturbance: table, floor list, labels, blocks and explanation agree; the colours
      follow the clock, also in the time-lapse, without stutter; switching back gives exactly the look of today
- [x] Browser, Fri 24 April, means by area: with all floors open, the east wings are at least two colour steps warmer than the west wings at
      11:00; with the fixed rule, the floors closed since 06:00 are at least two steps warmer at 17:30 than the three still open
- [x] Browser, temperature view: clicking blocks, a floor opened and closed, switching during the time-lapse, after the automatic quality step,
      and "Yours" with a floor reopened; afterwards "Occupancy" is the normal picture again
- [x] Browser: colours on captured images by day and by night differ from the scale by at most 8 of 255 per channel; 375 × 812 and
      1440 × 900 without sideways scrolling or cut-off numbers; keyboard use of the switch; without WebGL; no console errors

What Q looks at in the browser:

- [ ] Is it clear at once what the colours mean, and that closed floors get warmer?
- [ ] Is the energy row understandable without the explanation?
- [ ] Phone size

## Boundaries

- All climate numbers are invented and in `tools/assumptions.ts`, the weather from the fixed seed (rule 7). No real weather or building data.
- No figure of the real building, its systems or its consumption, in texts or in comparisons (rules 1 and 2). "Simulated data" and the
  attribution stay visible.
- `public/edge.glb`, `public/manifest.json` and the five `ai-runs` files are not touched (rule 5). No paid call is needed.
- No push or pull request before Q says so (rule 6).

## Open questions

None. Decided by Q on 2026-12-19, after the check by Codex: the way back to 23° is counted in full. The draft before counted only heat
above 24°, so every run got some cooling for nothing (rule 17% instead of 16%, AI 18% instead of 17%, range 5% to 22% instead of 3% to
20%; the same order).

Calls made by Claude, for Q to correct:

- Electricity only, in kWh and percent. Euros and CO₂ would need prices and factors that are soon outdated.
- "Always on" is included although it makes the saving look smaller. Without it the app would promise too much.
- Light is switched per team zone, as motion sensors in newer offices do. Per wing would give 19%, per desk 3%.
- The temperature view starts switched off, and the app still opens with the evening picture.
- Comfort is one sentence, not a row in the table: it is zero everywhere.

## Review notes

The draft was checked on 2026-12-18 by three agents (model, code base, visitor) and their findings by three more: 18 findings, none
refuted, all taken in. The important ones: the formulas were missing, light per wing made the saving look too big, the sun's way
around the building is much less visible than first claimed, the range was given without its conditions, and the invented weather
was not marked as such. A seventh agent then built the model from sections 1 and 2 alone, without seeing the trial: after the wall height, the
rule for outer walls and the light during cleaning were made precise, it got every figure of the undisturbed days, the sums and the range.
Not rebuilt that way: the days with a disturbance.

Check by Codex (GPT-6.3-Astra, reasoning high, read-only) on 2026-12-19, first with the requirements alone, then with the whole spec and the
code: 11 findings, all confirmed against the code or by calculation. Ten are taken in as clarifications (inputs of the model, "Yours" over 36
days, light variants, time on the clock, fingerprint, rounding, browser checks, wording about comfort and about people who are missing);
the one that changes the figures was decided by Q, see "Open questions".

Check of the finished change by Codex on 2026-12-19: it ran with GPT-6.1 Terra instead of the strongest model, because the default had been
changed in between. By Q's rule that is no approval; Q decided to go on without Codex. Its three findings were confirmed and fixed, with
tests: ventilation, light and devices on an open floor without power (does not happen in the app, a failed floor is always closed), a day too many
in the energy file, and equal figures counted as the rule's advantage.

Review on 2026-12-19 of commit f11f416: three agents that saw only the spec and the diff (spec, rules and docs; bug hunt; texts and use), then
a fourth that tried to refute every finding. 13 findings, two of them found twice, none refuted. Confirmed along the way: every figure in
the README table, the ranges, and the electricity of all 1,260 runs.

Must fix, confirmed, fixed:

1. Exploded temperature view: a click just below the lower edge of a floor opened the floor above, because three.js counts a click up to 1 m beside
   a line as a hit (`src/viewer/heatView.ts`). New test; it fails without the fix.
2. "The same" stood under a number that differs, when "Yours" saves less than half a percent. Now "under 1% less" (`src/ui/format.ts`).
3. The explanation left out the assumptions about the building: windows, walls, leaks, stored heat, full power.
4. The notice at the top of the README said that everything but the building's shape is invented; the surroundings are open data.
5. This spec said that no wing ends a day below 23°. In 10 runs with a disturbance one does, by at most 0.3°. The sentence about heating in
   the app is exact now, too.

Optional, confirmed, fixed afterwards because Q asked for it:

- In the first half of the day, floors closed in the morning are usually cooler than open ones, where people, light and devices warm the air; on dull
  days they stay cooler until the evening. README and explanation say so now.
- Clicks on the lower floors in the exploded view often did nothing, because they hit the invisible atrium glass (on `main`, too). The glass now
  counts in the building view only (`src/viewer/EdgeScene.ts`). Tried in the browser: 1,932 of 1,932 clicks open the floor that is seen.
- Heating is 0 in every run and had no test. Now it has one, and the energy test checks the zero for all open and the rule.
- The sentence about desk hours outside 20° to 26° is easier to read; a grammar slip in the README is gone.

Not checked: a real phone, a real screen reader, a laptop without its own graphics card. The fixes were tested by the session that made them, not
reviewed again.
