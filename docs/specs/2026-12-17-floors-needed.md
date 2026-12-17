# How many floors are needed

Status: implemented · Date: 2026-12-17 · Branch: `feat/floors-needed`

> Roadmap step 3. The rule written here is later the opponent of the AI operator (roadmap steps 6 and 7).

## Goal

A visitor sees for every day how many of the 13 office floors would be enough and which ones, for example
"3 of 13 office floors would be enough" on a Friday. In the exploded view each floor carries a label with its
utilisation and whether it stays open. A panel explains every number on screen with the figures of that day.

## Why

Q's idea: a simulated building run by an AI, measured against simple fixed rules on the same day. That needs a fair,
visible rule first. It is also useful alone: on an ordinary Friday about 330 used desks are spread over 13 floors.

## Scope

- In:
  - The rule, as a pure function that the app, the tests and later the simulation use.
  - Floor list: result of the day, the same number for the other days of the week, a mark per floor.
  - Labels next to the floors in the exploded view.
  - Panel "How this is calculated" for the rule and for the four KPIs, including the two kinds of no-show.
- Out (explicitly not part of this change):
  - Closing floors or moving people (step 5), energy or cost savings (step 9), any AI.
  - Breakdown by wing and zone (moved to "Later" in the roadmap; no later step needs it).
  - Changes to the simulation, the Parquet tables or the 3D model.

## The rule

Office floors are levels 2–14 (13 floors, 1,596 desks). Levels 0 and 1 (reception, restaurant, conference) always
stay open and are not counted.

1. **Booked** = office desks with a booking on that day.
2. **Needed** = booked × 1.2, rounded up, at most all office desks.
3. **Open floors** = the fewest floors that together have at least that many desks. If several combinations
   qualify, take the one with the most bookings on it, so the fewest bookings have to move. Still equal: more desks,
   then the lower floors.

The rule uses only what is known in the morning: the bookings. Sensor data of the day never goes in, otherwise the
comparison with the AI would be unfair. What was really used is shown separately, as a check afterwards.

Why 20%: the bookings miss people who come without booking, and include no-shows. Tried on all 36 open days:

| Buffer | Days with more used desks than open ones | Days above 95% full | Open floors on average |
|---|---|---|---|
| 0% | 20 | 27 | 6.2 |
| 10% | 0 | 7 | 6.8 |
| **20%** | **0** | **0** | **7.3** |

Result with 20% on ordinary days: Monday 6–7 floors, Tuesday 10–11, Wednesday 8–9, Thursday 9–10, Friday 3.

Trying all 8,191 combinations takes about 2 ms per day, so no clever search is needed.

## What it looks like

Floor list in the side panel. No extra box, so the list stays visible:

```
Floors                    How this is calculated
3 of 13 office floors would be enough
Mon 6 · Tue 10 · Wed 8 · Thu 9 · [Fri 3]
● stays open   ○ could stay closed

○ Level 13   ▬▬                12%
● Level 12   ▬▬▬               24%
○ Level 11   ▬▬▬               21%
```

- The week line follows the selected week; a click on a day selects it; closed days show "–".
- Levels 0 and 1 have no mark. If all floors are needed: "All 13 office floors are needed".
- The result belongs to the day. It does not change with the clock.
- At night the list shows the building's busiest half hour (`reportSlot`), as today. Heading, bars and labels use the
  same half hour, so the label of a floor never contradicts the list.

Exploded view: a column of labels to the left of the tower, one per floor, e.g. `● Level 12 · 24%`. Floors that could
stay closed are dimmed. The column stays beside the tower when the view is rotated. A click opens the floor. If the
floors are closer together than 14 px (phones), the labels are hidden; the list below has the same numbers. Without WebGL
there are no labels; list and panel keep working.

Panel "How this is calculated": covers the side panel, closes with a button or Esc. It uses the figures of the
selected day, for example:

```
Floors needed · Fri 24 Apr
327 office desks are booked.
Plus 20% for people who come without booking: 393 desks.
The fewest floors with that many desks: Level 3, 7 and 12 (428 desks).
225 of the 327 bookings would have to move to another floor.
Check afterwards: 320 desks were really used that day.
Not considered: teams sitting together, meeting rooms on the closed floors.
```

Below it one short rule each for utilisation, booking rate, no-show rate and peak. No-show rate explains the
difference: the KPI counts booked desks that are empty in this half hour (lunch, late arrivals); next to it the share
of bookings nobody used all day. One sentence says when the figures are those of the busiest half hour.

## Files and interfaces

- `src/data/floorsNeeded.ts` (new): `floorsNeeded(floors, buffer)` with desks and bookings per floor in, open floors,
  needed desks, open desks and moved bookings out. Type-only imports, so Node can run it. Exports the buffer (0.2).
- `src/data/derive.ts`, `src/data/types.ts`: `OccupancyDay` gets, per floor, the number of booked desks, of used desks
  and of bookings nobody used. They must come from `fact_booking` and `fact_presence`, **not** from the half-hour
  states: a desk with a sensor gap has state "no data" all day and its booking would be lost.
- `src/viewer/EdgeScene.ts`, `EdgeViewer.tsx`: labels as HTML elements over the canvas (inside `.viewer`, not shown
  with the no-WebGL picture), moved in the render loop; a new setter for text and mark per floor. Rendering stays on demand.
- `src/App.tsx`, `src/styles.css`: floor list, week line, panel. New components go into their own files; `App.tsx` is
  already 374 lines.
- Docs: README, ROADMAP, VIEWER (labels), DATA_CONTRACT (the rule), the no-show line in `CLAUDE.md`.

## Plan

Approved by Q on 2026-12-17 (plan mode, same session as the spec).

1. Branch `feat/floors-needed` from `origin/main`.
2. **The rule** – `src/data/floorsNeeded.ts` with tests first: `floorsNeeded(floors, buffer = 0.2)` takes desks and
   bookings per floor and returns needed desks, open floors, open desks and moved bookings. It tries every
   combination (at most 8,191, about 2 ms a day). Order: fewest floors, most bookings, more desks, lower floors.
   Tests: no bookings, more needed than there are desks, a tie at every step.
3. **Day counts per floor** – `derive.ts`, `types.ts`, `occupancy.ts`: every open `OccupancyDay` gets per floor the
   booked desks, used desks, bookings nobody used and booked desks without sensor data, counted from
   `fact_booking`, `fact_presence` and `fact_sensor_gap` with `dim_place` for floor and kind. Office floors are the
   floors with teams (2–14), not a fixed list. `kpis()` also returns the counts behind the percentages.
   Tests: a booked desk with a sensor gap still counts as booked; on the simulated data 24 April gives levels 3, 7,
   12 with 393 needed and 428 open desks, and no open day has more used desks than the open floors hold.
4. **Side panel** – `src/ui/FloorList.tsx`, `src/ui/CalculationPanel.tsx`, `App.tsx`, `styles.css`: the floor list
   moves out of `App.tsx` and gets the result line, the week line (a click selects the day, closed days "–") and
   the marks. Only the selected week is calculated. Rows 24 px high on desktop so all 15 floors fit by day; phones
   keep the taller rows. The panel replaces the side panel's content (the footer with the credits stays), shows the
   day's calculation and one rule with real counts for each KPI. Esc closes it first; focus moves in and back; a
   click on a desk closes it.
5. **Labels in the exploded view** – `src/viewer/labels.ts` (pure, tested): convex hull of each floor's footprint,
   its left tip on screen (the leftmost points are blended, so the anchor glides when the view turns), the column
   layout and the 14 px rule. `EdgeScene.setFloorLabels()` keeps small HTML labels over the canvas and moves them in
   the render loop, only when a frame is drawn. Same values as the list; a click opens the floor; hidden in other
   views and when the context is lost; hidden from screen readers (the list has the same content).
6. Docs: README, ROADMAP, VIEWER, DATA_CONTRACT, `CLAUDE.md`; this spec to `implemented`.
7. Commit on the branch, no push.

Changes against the text above, agreed in the plan: the panel replaces the side panel's content instead of
covering it, so the footer stays; bookings nobody used leave out desks without sensor data; when the view looks
straight at one side, the labels glide to the new left edge instead of jumping, and are a little off their floor
for a few degrees.

## Done when

Checks Claude can run itself:

- [x] `npm run typecheck`, `npm test` (75 tests) and `npm run build` pass
- [x] Unit tests of the rule: no bookings, more needed than there are desks, a tie at every step
- [x] Test on the simulated data: 24 April gives levels 3, 7, 12 with 393 needed and 428 open desks; on none of the
      36 open days were more office desks used than the open floors have
- [x] Test: a booked desk with a sensor gap still counts as booked
- [x] At 1440 × 900: by day the floor list shows all 15 floors without scrolling (500 of 500 px on Fri 24 Apr and
      Tue 7 Apr, 10:30); in the start view result, week line and floors down to Level 2 are visible, the list scrolls
- [x] Labels stay beside the tower at four rotations (0°, 90°, 175°, 270°), by day and by night; no console errors.
      Checked on images captured from the scene with the labels laid over them: the browser pane's screenshots show a
      stale canvas.
- [x] Also checked: a click on a label opens that floor; Esc closes the panel first and focus goes back to its
      button; the labels follow the time-lapse; after a lost WebGL context the labels are gone and list and panel
      keep working; at 375 × 812 the labels are hidden (floors closer than 14 px), no sideways scrolling

What Q looks at in the browser:

- [ ] Friday against Tuesday: number, marks and labels are understandable without explanation
- [ ] The panel: every number on screen can be followed
- [ ] Phone size: list and panel are usable (the week buttons are 22 px high, small for a finger)

## Boundaries

- Rule 5: no change to `public/edge.glb` or `public/manifest.json`.
- Rule 7: all values stay synthetic. The 20% is a setting of the rule, not an occupancy value, so it lives next to the
  rule in `src/data/`, not in `tools/assumptions.ts`.
- Wording: "would be enough", never "saves". Nothing about savings before step 9.

## Open questions

None. Calls made by Claude, approved by Q on 2026-12-17: 20% buffer, bookings as the only input, fewest floors before fewest
moves, breakdown by wing and zone moved to "Later".

## Review notes

Reviewed on 2026-12-17 in a separate session (`/review-branch`), against `origin/main`: two independent `reviewer`
passes on the diff, every finding checked again by hand, and the app checked in the browser (Fri 24 Apr panel,
Esc and focus, labels in the exploded view, 375 × 812 and 1024 × 640). `npm run typecheck`, `npm test` (75) and
`npm run build` pass before and after the fixes. On the simulated data: Fri 24 Apr gives 327 → 393 → Levels 3, 7,
12 (428 desks, 225 moved, 320 used); the weekday ranges match the table above; at most 91% of the open desks are
used; whole-day no-shows are 12.3% of bookings.

Fixed (`e670338`):

- `CalculationPanel.tsx`: the busiest-half-hour sentence said "Nobody is booked or in". `reportSlot` only looks at
  desks; rooms and cleaning crews can be in use then. Now "No desk is booked or used", as in the side panel.
- `floorsNeeded.test.ts`: the "then the lower floors" test also passed with the tie-break removed (masks are tried
  lowest first). Added a case where Levels 2 + 5 and 3 + 4 tie on bookings and desks; it fails without the tie-break.

Not fixed, for Q:

- `CLAUDE.md` › Known rough edges still says "Exploded view has no per-floor labels yet." Must go before the pull
  request. A plugin hook ("ARS scope guard") refuses any edit of `CLAUDE.md` by an agent, so Q deletes the line.

Left as they are (optional):

- The plan above says "convex hull of each floor's footprint"; the code uses one outline of the whole tower
  (`EdgeScene.ts`, described in `docs/VIEWER.md`), so the leader lines of Levels 13 and 14 end at the tower's
  outline, not at those smaller floors.
- Labels are 19 px high but hidden only below 14 px spacing: between 14 and 19 px they overlap by up to 5 px
  (2 px at 1024 × 640). When zoomed into the exploded view the label column leaves the view on the left and is cut.
- Panel: "Plus 20% …" does not say when `needed` is capped at all office desks; the week buttons' titles would read
  "0 of 13" or "13 of 13" where the result line says "No office desk is booked" or "All 13 … are needed". Neither
  happens on today's data (needed at most 1,407 of 1,596; 2 to 11 floors).
- Panel: the heading "The figures at the top" points at the tiles the panel hides; with the Ground floor open the
  rules read "0 ÷ 0" and the peak "at 00:00" (the tile showed that before); 13 reported half hours have no booked
  desk, so the no-show rule reads "0 ÷ 0 booked desks".
- Tests: the whole-day no-show share (`wholeDay` in `App.tsx`) and the helpers `verdict`, `floorMark`, `levelList`
  and `andList` have no tests. The `npm test` line in `CLAUDE.md` does not mention the rule and the label geometry.
