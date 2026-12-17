# The simulation reacts: close a floor, people move

Status: approved · Date: 2026-12-17 · Branch: `feat/simulation-reacts`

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

Filled in by the implementing session before any code is written, approved by Q.

## Done when

Checks Claude can run itself:

- [ ] `npm run typecheck`, `npm test` and `npm run build` pass
- [ ] Test: simulating each of the 36 open days without actions gives exactly the generator's rows; the Parquet
      files are byte-identical to `main`
- [ ] Test: same actions twice → identical result
- [ ] Test: closing a floor at 11:00 changes nothing before 11:00 (rows ending earlier identical, rows across 11:00
      identical up to 11:00)
- [ ] Test: after closing, no presence or booking on that floor; at most one user per desk and day; moved +
      without a desk = everybody who had a desk or booking on that floor after 11:00
- [ ] Test: reopening lets later walk-ins use the floor again; closing all office floors leaves everybody arriving
      later without a desk
- [ ] Browser: on Tue 21 Apr, close Level 8 at 11:00; its desks turn grey from 11:00, other floors fill up, the line
      shows the counts, Reset restores the day, a reload clears it; the view reacts in well under a second
- [ ] No console errors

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
