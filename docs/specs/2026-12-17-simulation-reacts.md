# The simulation reacts: close a floor, people move

Status: implemented · Date: 2026-12-17 · Branch: `feat/simulation-reacts`

> Roadmap step 5. The mechanism the fixed rules (step 6) and the AI operator (step 7) will act through later.

## Goal

A visitor opens a floor, sets the clock to, say, 11:00 and closes the floor. The day is calculated again in the
browser: from 11:00 on nobody sits there, the people from that floor move to free desks on other floors, and those
who find none go home. A line in the side panel says how many moved and how many found no desk; Reset brings the
day back. Everything before 11:00 stays exactly as it was.

## Why

Q's idea: an AI that runs a simulated building and is measured against fixed rules on the same day. For that the
building has to react to decisions. Today the whole eight weeks are calculated in advance and the app only shows
the result. Q agreed on 2026-12-17: recalculate the day with timed actions, in the browser.

## Approaches

1. **Recalculate the day with timed actions (chosen).** The simulation of one day becomes a function that takes a
   list of actions with a time ("close Level 8 at 11:00"). The app runs it again in the browser, about 5 ms a day.
   Without actions it gives exactly today's data. An action at 11:00 changes nothing before 11:00, which later keeps
   the AI from seeing the future.
2. A real step engine (one tick a minute). Closer to a "living" building, but a rewrite of the simulation, and "no
   actions gives today's data" would be hard to keep.
3. Precalculated scenarios. Cheap, but visitors could only pick from a fixed list instead of closing any floor.

## Scope

- In:
  - The day simulation takes timed actions: close floor, open floor. Office floors only (levels 2–14).
  - What closing does (below), in the simulation, deterministic from the seed.
  - The simulation runs in the browser for the selected day; the Parquet tables stay the baseline.
  - UI: close and reopen a floor at the clock's time, a result line with Reset, closed floors visible in 3D, in the
    list and on the labels.
- Out (explicitly not part of this change):
  - Fixed rules that close floors by themselves (step 6), the AI (step 7), a list of disturbances (step 8),
    temperature and energy (step 9).
  - Saving or sharing actions (a link, an account). Actions are gone after a reload.
  - A database. Not needed: one day is recalculated in memory. If a later step needs to store data, it gets its own
    Supabase project (Q's wish, 2026-12-17).
  - Moving meetings to other rooms, changing the cleaning rounds, recalculating "floors needed" after actions.

## What closing a floor does

Actions: `{ kind: 'close' | 'open', floor, minute }`. Several actions per day are allowed, in time order.

At the closing time `t`, for floor F:

1. **People at their desk on F** leave it at `t`. They look for a desk elsewhere and sit down there after a walk of
   a few minutes (an assumption, about 10 minutes, in `tools/assumptions.ts`). Their lunch break and leaving time
   stay as they were.
2. **Bookings on F that have not ended** move with them: the old booking ends at `t`, a new one on the new desk
   covers the rest. People with such a booking who arrive after `t` go straight to the new desk.
3. **People without a booking who arrive after `t`** and would have sat on F look elsewhere.
4. **Where to:** a desk nobody has booked or used that day (the simulation already keeps one user per desk and day),
   on an open office floor. Search order: same wing first, then the nearest floor, then the lowest desk number. No
   random draw, so the result is easy to follow.
5. **No desk free:** the person goes home or works elsewhere; no presence after `t`, the booking ends at `t`. They
   count as "without a desk".
6. **Meeting rooms on F:** a meeting that is running at `t` ends at `t`; meetings that would start later do not take
   place.
7. **Desks on F** show a new state, "closed", from `t` on.

Opening F again at `t2`: people without a booking who arrive after `t2` may sit on F again. Nobody moves back.

Not affected: everything before `t`, guests on level 1, sensor gaps, cleaning rounds.

**Rules the simulation must keep (tested):**

- No actions → for every open day exactly the rows the generator writes today (and the Parquet files stay
  byte-identical).
- Same actions → same result.
- An action at `t` changes no row that ends before `t`, and no part before `t` of a row that runs across `t`. Moves
  and new desks use their own ordering, not the day's random stream, so nothing earlier shifts.
- After a close at `t`, no presence or booking on F until it is opened again.
- Still at most one user per desk and day; nobody at two desks at once.

## What it looks like

Side panel, with Level 8 open in the 3D view at 11:00:

```
Level 8
Office · 144 desks
[ Close this floor from 11:00 ]
```

After closing, at the top of the side panel (all views):

```
What if · Level 8 closed from 11:00
37 people moved · 0 without a desk          Reset
```

- The button uses the clock's time. A closed floor shows "Reopen from 14:00" instead.
- Floor list: a closed floor reads "closed from 11:00" instead of its bar. Exploded view: its label reads
  "Level 8 · closed". 3D: its desks are grey ("closed" in the legend), its windows stay dark at night.
- KPIs, floor list, desk details and the time-lapse use the changed day. "Floors needed" (step 3) stays the morning
  plan of the unchanged day.
- Actions belong to a day: switching days and coming back keeps them until Reset or a reload.
- Closing all office floors is allowed; then everybody arriving later is "without a desk".
- At night (nobody in), closing only greys the floor; the line says 0 moved.

## Files and interfaces

- `tools/simulate.ts`: split into building the world once (teams, people, calendar) and simulating one day with an
  optional list of actions; `simulate()` keeps its output by looping over the days without actions. Moves and
  "without a desk" are returned with the day's rows.
- `tools/assumptions.ts`: the walk time after a move. All invented numbers stay in this file (CLAUDE.md rule 7).
- The app imports the simulation from `tools/` (it is pure TypeScript) together with `tools/calibration.json`; the
  app's TypeScript settings may need `allowImportingTsExtensions`. The files stay where they are.
- `src/data/`: an action type, a per-day derive so the app can swap one day, the "closed" desk state.
- `src/App.tsx`, `src/ui/`, `src/viewer/` (closed state colour, dark windows), `src/styles.css`.
- Docs: README, ROADMAP, DATA_CONTRACT (actions and the moving rules; the Parquet tables do not change), VIEWER.

## Plan

Written by the implementing session on 2026-12-17, before any code; approved by Q the same day.

1. **Actions** (`src/data/actions.ts`, new, type-only imports so Node can run it): types `FloorAction`, `Closure`
   (floor, from, to), `Move` (person, from desk, to desk or none, minute) and `DayChanges`. Pure helpers:
   `normalizeActions` (sorted by time, stable; drops actions on levels 0 and 1, minutes outside the day, closing a
   closed floor and opening an open one), `closuresOf`, `closureAt`, and `toggleAction` for the UI (an action at the
   same minute as the floor's last one undoes it instead, so "Close" then "Reopen" without moving the clock gives
   back the unchanged day). Unit tests.
2. **Walk time** in `tools/assumptions.ts`: `moves.walkMinutes: 10`.
3. **Simulation** (`tools/simulate.ts`): `buildWorld()` (calendar, teams, people, desk lists, made once) and
   `simulateDay(world, date, actions)`; `simulate()` loops over the open days without actions, so its output and the
   Parquet files stay the same. The day's existing code is not changed; it only also notes each person's booking and
   presence rows. With actions, one extra step runs after the day is drawn and before sensor gaps are applied. It
   uses no random numbers, so nothing earlier can shift:
   - Actions and walk-ins are handled in time order; actions at the same minute act together. At a close of F at t:
     everybody whose desk is on F and who has a booking that has not ended, or who arrived before t and leaves after
     t (also when at lunch), is moved now, in the order of their desks on F. Walk-ins who arrive at or after t while
     F is still closed look for a desk when they arrive (no walk). After F reopens, later walk-ins sit at their usual
     desk on F again.
   - New desk: an office desk nobody booked or used that day in the unchanged run and nobody has taken by a move yet,
     on a floor open at that moment. Same wing first, then the nearest floor (the lower one on a tie), then the
     lowest desk number.
   - Rows are rewritten from each moved person's path: everything before t stays as it was, the booking is split at
     t, the presence that is running at t continues on the new desk after the walk. No desk: booking and presence
     end at t.
   - Rooms on F: a row running at the closing time ends then; rows that would start while F is closed are dropped.
     Meetings that start after F is reopened take place (the spec does not say; this is the simplest rule: "rooms
     on a closed floor are empty").
   - Returned with the rows: the normalised actions, the closures, the moves and the counts. "Moved" counts people
     whose booking or seat moved, including bookings of people who then do not come (the building cannot know that
     at t); "without a desk" counts people who found none. Together: everybody with a desk or booking on F after t.

   Tests in `tools/simulate.test.ts` (new `describe('actions')`), Tue 21 Apr, Level 8 at 11:00 unless noted:
   every open day without actions gives exactly the rows of `simulate()`, and the derived day equals
   `deriveOccupancy`'s; same actions twice give the same result; clipped to before 11:00, all four fact tables are
   identical to the unchanged day; no booking or presence on Level 8 after 11:00 and no room row starting after it;
   at most one person per desk and day, nobody at two desks at once; moved + without a desk = everybody with a desk
   or booking on Level 8 after 11:00 (people at a desk without sensor data are checked through the moves); reopening
   at 14:00 lets walk-ins arriving after 14:00 sit on Level 8 again; closing all 13 office floors at 11:00 leaves
   everybody arriving later without a desk and moves nobody; closing at 22:00 changes no row. The byte-identical
   Parquet check is done by hand against files generated from `main` (hashes in the report).
4. **Closed state** (`src/data/derive.ts`, `types.ts`, `occupancy.ts`): a per-day derive (`makeDayDeriver`) that
   `deriveOccupancy` uses, so its output stays the same. New code `x` = closed: a slot is closed when its floor is
   closed for at least half of it (the same half rule as booked and used); it wins over "no data". `DeskState` gets
   `'closed'`; KPIs count a closed desk as a desk with data that is free. `load.ts` also returns the day deriver.
   Tests in `derive.test.ts` and `occupancy.test.ts`.
5. **Browser side** (`src/data/whatIf.ts`, new): imports the simulation and `tools/calibration.json`
   (`resolveJsonModule` in `tsconfig.json`), builds the world on the first action and returns the changed day for a
   list of actions, with its `DayChanges`. Changed days are cached by their actions.
6. **App** (`src/App.tsx`, `src/ui/`, `src/viewer/`, `src/styles.css`): actions are kept per date in memory. The
   shown data is the loaded data with changed days swapped in; "Floors needed" keeps using the loaded data.
   - Floor section of an office floor: "Close this floor from 11:00" / "Reopen from 14:00" at the clock's time.
   - Top of the side panel when the day has actions: "What if · Level 8 closed from 11:00" (or "closed 11:00–14:00",
     several floors joined), "37 people moved · 0 without a desk", Reset (clears the selected day).
   - Floor list: "closed from 11:00" instead of bar and value; exploded-view label "Level 8 · closed". Both look at
     the clock's time, or at the half hour the list reports on when it shows the busiest one at night.
   - 3D: closed desks and rooms grey ("Closed" in the legend while the day has a closure); `EdgeScene.setClosedFloors`
     keeps a closed floor's windows dark at night. The cleaning crew still lights it while it cleans (cleaning is not
     affected).
   - Two small additions beyond the spec, to answer "who moved where": desk details say "Moved to E07-W-T040 at
     11:00" (or "No free desk at 11:00") on the closed floor and "From 11:10: somebody from E08-W-T013" on the new
     desk; "How this is calculated" gets a short "What if" section with the moving rules and the two counts.
7. **Browser check** (`edge-dev`): Tue 21 Apr, close Level 8 at 11:00: grey from 11:00, other floors fill up, counts
   in the line, Reset restores, reload clears, reaction time measured; time-lapse across 11:00; quiet Friday; phone
   size; console clean. The 3D view checked with `window.__edge.capture()` (docs/VIEWER.md).
8. **Docs**: README (what it does, status), ROADMAP (step 5 done), DATA_CONTRACT (actions, moving rules, state `x`;
   the Parquet tables do not change), VIEWER (closed colour, dark windows); spec status `implemented`.
9. Commit on `feat/simulation-reacts`; no push.

## Done when

Checks Claude can run itself:

- [x] `npm run typecheck`, `npm test` and `npm run build` pass
- [x] Test: simulating each of the 36 open days without actions gives exactly the generator's rows; the Parquet
      files are byte-identical to `main`
- [x] Test: same actions twice → identical result
- [x] Test: closing a floor at 11:00 changes nothing before 11:00 (rows ending earlier identical, rows across 11:00
      identical up to 11:00)
- [x] Test: after closing, no presence or booking on that floor; at most one user per desk and day; moved +
      without a desk = everybody who had a desk or booking on that floor after 11:00
- [x] Test: reopening lets later walk-ins use the floor again; closing all office floors leaves everybody arriving
      later without a desk
- [x] Browser: on Tue 21 Apr, close Level 8 at 11:00; its desks turn grey from 11:00, other floors fill up, the line
      shows the counts, Reset restores the day, a reload clears it; the view reacts in well under a second
- [x] No console errors

What Q looks at in the browser:

- [ ] Close a floor on a busy Tuesday and on a quiet Friday: is it clear who moved where?
- [ ] The time-lapse across the closing time
- [ ] Phone size

## Boundaries

- Rule 5: no change to `public/edge.glb` or `public/manifest.json`.
- Rule 7: every value stays synthetic and reproducible from the fixed seed; the new walk time lives in
  `tools/assumptions.ts`.
- Rule 2: the simulated-data notice and the attribution stay visible.
- No backend, no keys: the site stays static.

## Open questions

None. Calls made by Claude, approved by Q on 2026-12-17:

- Office floors only; levels 0 and 1 cannot be closed.
- Search order for a new desk (same wing, nearest floor) and no random draw in it.
- A walk of about 10 minutes after a move.
- Meetings on a closed floor end or do not take place; they are not moved.
- KPIs keep their definitions; a closed desk counts as a free desk with data.
- "Floors needed" keeps showing the plan of the unchanged day.

## Review notes

Reviewed on 2026-12-17 in a fresh session (`/review-branch`, reviewer subagent), diff `origin/main...HEAD`.

Checks: `npm run typecheck`, `npm test` (96 tests) and `npm run build` pass, before and after the fix. Parquet
generated from `origin/main` and from the branch: all 10 files and `meta.json` have the same SHA-256 (checked by the
reviewer and again by hand). The reviewer also ran 400 random action lists (1–6 close/open actions, random open
days) against the simulation rules: no violations. Browser (`edge-dev`): Tue 21 Apr, Level 8 closed at 11:00 gives
97 moved, 0 without a desk; Level 8 at 0%, other floors fuller; Reset restores the figures exactly; reload clears;
switching days keeps a day's actions; reopening at 14:00 reads "closed 11:00–14:00"; Fri 24 Apr 26 moved; a close
at 22:00 moves nobody; about 25–35 ms per change, the first one included; no console errors. The 3D colours were
checked from a rendered frame (no blue or orange desks on Level 8 at 11:00), because the browser pane was hidden.

Found and fixed:

- **Must fix, fixed:** "Bookings nobody used all day" in "How this is calculated" was too high on a changed day. The
  whole-day counts are per desk and a moved booking covers two desks (Tue 21 Apr, Level 8 at 11:00: 124 of 1,219
  instead of 111 of 1,134). The figure now comes from the unchanged day, like "Floors needed", and says
  "(unchanged day)" (`src/App.tsx`, `src/ui/CalculationPanel.tsx`, comments in `src/data/types.ts`,
  DATA_CONTRACT). No unit test: the change is which day `App.tsx` reads, and the app has no component tests;
  checked in the browser instead (111 of 1,134 before, after and on Level 8 its own unchanged 8 of 83).

Left (optional, for Q to decide):

- Closing at :20 or :50: the list, the label and the button say "closed from 11:20" at once, but the 11:00 half
  hour is closed for only 10 of 30 minutes, so the desks stay coloured and Level 8 still shows 68% until the clock
  reaches 11:30 (`src/App.tsx` `closedNow`/`closedFrom` use the clock minute, `src/data/derive.ts` the half rule).
  Proposal: let close and reopen act at the start of the shown half hour.
- `tools/simulate.test.ts` "same rows as the generator" compares `simulateDay` with `simulate()`, which now loops
  over `simulateDay`, so it cannot catch a change in the rows; the guard is the manual Parquet hash check. A pinned
  checksum of the fact tables in the test would make it automatic.
- "How this is calculated" says desks without sensor data are left out; on a changed day desks on a closed floor
  count as free even without data (DATA_CONTRACT says so, the panel does not).
- Floor list on a changed day: a closed floor reads "Level 8, stays open, closed from 11:00", because the
  floors-needed mark stays the unchanged plan (as the spec says); the screen-reader text reads a little odd.
- Not checked here: phone size by eye (the layout has no overflow at 375 px; the "What if" line sits at the top of
  the side panel, below the 3D view), the time-lapse across the closing time.

Done after the review, at Q's request (2026-12-17, implementing session):

- Closing at :20 or :50: the Close and Reopen buttons now act from the start of the half hour on the clock
  (`src/App.tsx` `actMinute`), so desk colours, floor list, label, figures and button change together. Checked in the
  browser: at 11:20 the button reads "Close this floor from 11:00"; after the click Level 8 is grey and at 0% at once;
  reopening at 14:20 acts from 14:00. The simulation still takes any minute (documented in DATA_CONTRACT and README).
- Pinned checksums: `tools/simulate.test.ts` now checks the SHA-256 of every Parquet file as `npm run generate`
  writes it (the hashes of `main`), so an accidental change of the data fails the tests. `fileMetadata()` in
  `tools/parquet.ts` is shared by the generator and the test.
- Left as they are: the panel text on desks without sensor data, and the screen-reader text "stays open, closed
  from 11:00".
