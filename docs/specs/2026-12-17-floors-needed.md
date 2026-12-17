# How many floors are needed

Status: approved · Date: 2026-12-17 · Branch: `feat/floors-needed`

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

Filled in by the implementing session.

## Done when

Checks Claude can run itself:

- [ ] `npm run typecheck`, `npm test` and `npm run build` pass
- [ ] Unit tests of the rule: no bookings, more needed than there are desks, a tie between combinations
- [ ] Test on the simulated data: 24 April gives levels 3, 7, 12 with 393 needed and 428 open desks; on none of the
      36 open days were more office desks used than the open floors have
- [ ] Test: a booked desk with a sensor gap still counts as booked
- [ ] At 1440 × 900: by day the floor list shows all 15 floors without scrolling; in the start view (21:30, with the
      note about the busiest half hour) result, week line and the first floors are visible, the list may scroll as today
- [ ] Labels stay beside the tower at four rotations, by day and by night; no console errors

What Q looks at in the browser:

- [ ] Friday against Tuesday: number, marks and labels are understandable without explanation
- [ ] The panel: every number on screen can be followed
- [ ] Phone size: list and panel are usable

## Boundaries

- Rule 5: no change to `public/edge.glb` or `public/manifest.json`.
- Rule 7: all values stay synthetic. The 20% is a setting of the rule, not an occupancy value, so it lives next to the
  rule in `src/data/`, not in `tools/assumptions.ts`.
- Wording: "would be enough", never "saves". Nothing about savings before step 9.

## Open questions

None. Calls made by Claude, approved by Q on 2026-12-17: 20% buffer, bookings as the only input, fewest floors before fewest
moves, breakdown by wing and zone moved to "Later".

## Review notes
