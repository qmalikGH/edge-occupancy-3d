# Fixed rules run the day

Status: implemented · Date: 2026-12-17 · Branch: `feat/rules-run-the-day`

> Roadmap step 6. The floors-needed rule (step 3) operates the building through the simulation's actions (step 5)
> and is compared with "all floors open" on the same day. The AI operator (step 7) joins this comparison later.

## Goal

At the top of the side panel a visitor sees, for the selected day, two runs of the same day side by side: **all
floors open** and the **fixed rule**, which closes the office floors it does not need at 06:00. Four numbers each:
open floor hours, people moved to another floor, people without a desk, and the fullest half hour. A click on a
column shows that run in 3D, in the figures and in the floor list. A visitor who closes or reopens a floor gets a
third column, "Yours", built on the run they were looking at: can you beat the rule?

## Why

Q's question for the project: does an AI do better than simple fixed rules on the same day? Before the AI comes in,
the rule has to run the building for real, not only as a plan, and the numbers that decide "better" have to be on
screen and traceable. Q's decisions on 2026-12-17: the rule acts once at 06:00; open floor hours count from 06:00
to 21:00; a table at the top of the side panel; the visitor's own changes are a third run built on the shown run;
all floors open is shown first; a fourth number for the fullest half hour; no total over all days before step 7.

## Scope

- In:
  - The rule run: the floors-needed plan of the day (step 3, bookings only) turned into actions: close every office
    floor the plan does not keep open, at 06:00, for the rest of the day. The simulation (step 5) does the rest.
  - The figures of a run, from the recalculated day: open floor hours, moved, without a desk, fullest half hour.
  - The comparison table at the top of the side panel, with a choice of the run shown in 3D, figures and floor list.
  - The visitor's own changes (step 5) become a run "Yours" with its own column, built on the run shown when they
    act. It replaces the "What if" line.
  - "How this is calculated" explains the rule run and the four numbers with the day's figures.
- Out (explicitly not part of this change):
  - Rules that react during the day (for example "open the next floor when the open ones are almost full"): step 8,
    with the disturbances.
  - A total over all 36 days, the AI, energy and comfort: steps 7 and 9.
  - Two 3D buildings side by side, saving or sharing runs, changing the rule's buffer in the app.
  - Changes to the simulation or the Parquet tables. People the drawn day already turns away (below) stay as they are.

## The rule run

- **When:** at 06:00, before anybody can arrive (`earliestArrival` in `tools/assumptions.ts`). Nobody is in the
  building yet, so nobody gets up from a desk: bookings on the closed floors move to free desks elsewhere, and people
  without a booking whose floor is closed look for a desk when they arrive (the step 5 rules, unchanged).
- **Which floors:** every office floor (levels 2–14) that the floors-needed plan of the unchanged day does not keep
  open. The plan uses only the bookings (step 3), so the rule never sees the day's sensors. If nothing is booked the
  plan keeps no floor, and the rule closes them all; this does not happen on the simulated data.
- **During the day:** nothing more. The rule does not react; reopening a floor is up to the visitor ("Yours").

Tried on all 36 open days (nothing built yet, figures from a script on the current simulation):

| Day | Open floors | Open floor hours (all open: 195) | Moved | Without a desk | Fullest half hour (all open → rule) |
|---|---|---|---|---|---|
| Tue 21 Apr | 10 | 150 | 204 | 0 | 83% → 97% |
| Fri 24 Apr | 3 | 45 | 271 | 0 | 24% → 89% |
| Mon 20 Apr | 6 | 90 | 386 | **7** | 53% → 98% |
| All 36 days | – | 3,915 (all open: 7,020) | 9,379 | 7 | – |

Mon 20 Apr is the only day on which the 20% buffer is not enough.

## The four numbers

For each run of the selected day, from the day as the simulation recalculates it:

1. **Open floor hours:** for every office floor, the hours it is open between 06:00 and 21:00 (when people can be in
   the building, `earliestArrival` and `latestDeparture`), added up. All floors open: 13 × 15 = 195. A floor closed
   at 11:00 counts 5 hours.
2. **Moved to another floor:** the step 5 count. Bookings moved off a closed floor (also of people who then do not
   come: the building cannot know that at 06:00) and people without a booking who find their floor closed when they
   arrive. All floors open: 0.
3. **Without a desk:** people who had a desk or booking on a closed floor and found no free desk; they go home (step
   5). All floors open: 0.
4. **Fullest half hour:** the highest share, over the half hours from 06:00 to 21:00, of open office desks that are
   booked or in use. A booked desk counts even when nobody sits at it (a no-show, a lunch break): it is not free for
   anybody else. Desks on a floor closed in that half hour and desks without sensor data are left out. Shown with
   its time, for example "97% at 10:30".

Known gap (Q's decision: document, do not change): the drawn day already turns away people without a booking whose
own floor is full; they do not look on other floors (21 people on three Tuesdays, 12 of them on Tue 7 Apr). This
happens before any action, so it is the same in every run and the difference between runs stays right, but "without
a desk" does not include them. "How this is calculated" says so, and so do README and the known rough edges.

## What it looks like

Top of the side panel, Tue 21 Apr, after the visitor reopened Level 11 at 11:00 while looking at the fixed rule:

```
Who runs the building · Tue 21 Apr
                          All open   Fixed rule   Yours
Open floor hours               195         150      160
Moved to another floor           0         204      204
Without a desk                   0           0        0
Fullest half hour              83%         97%      97%
Yours: fixed rule, then Level 11 reopened from 11:00   Reset
```

(The "Yours" figures above are illustrative.)

- The column headings are buttons; the shown run's column is highlighted. The app starts with "All open" shown.
- Without own changes there are two columns and no "Yours" line.
- The numbers belong to the day; they do not change with the clock. At night the table stays as it is.
- The figures at the top, the floor list, the labels, the 3D view and the time-lapse show the chosen run, as step 5
  does for a changed day: closed floors grey, "closed from 06:00" in the list and "closed" on the label.
- "Floors needed" (the verdict line, the week line and the marks) stays the morning plan of the unchanged day. Under
  the fixed rule the marks and the closed floors agree.
- **Yours.** Close and Reopen (floor section, at the start of the half hour on the clock, as in step 5) always act on
  "Yours":
  - Looking at "All open" or "Fixed rule", the first click makes "Yours" from that run plus this action, shows it,
    and replaces any earlier "Yours" of that day.
  - Looking at "Yours", a click adds the action (or takes back the opposite one at the same minute, as in step 5).
    When no own action is left, "Yours" goes and its base run is shown.
  - Reset removes "Yours" of the day and shows its base run.
  - The line names the base run and the visitor's own actions in time order.
- The choice of run stays when the day changes. On a day without own changes, "Yours" falls back to the run it was
  built on. Own changes stay with their day until Reset or a reload, as in step 5.
- "How this is calculated" gets a section "Who runs the building · Tue 21 Apr": what the rule does and when, which
  floors it closes that day, the four numbers with their rules and counts (for example "10 floors × 15 h = 150 h",
  "1,311 of 1,358 open desks at 10:30"), the known gap above, and the step 5 moving rules for any run with closures.
- Phone width: the table fits 375 px without sideways scrolling.

## Files and interfaces

- `src/data/runs.ts` (new; imports `tools/assumptions.ts` for the hours, otherwise type-only so Node can run it):
  the run ids, the hours (06:00–21:00 from `ASSUMPTIONS`), `ruleActions(plan, office)` → `FloorAction[]`, the
  combination of a base run with own actions, and `runFigures(...)` → open floor hours, moved, without a desk,
  fullest half hour (share, counts and slot). Pure, unit-tested.
- `src/ui/RunComparison.tsx` (new): the table, the column buttons, the "Yours" line with Reset.
- `src/App.tsx`: the chosen run and "Yours" per day instead of the actions per day; the rule run of the selected day
  through `whatIf` (cached); the "What if" section replaced by the comparison. `App.tsx` is already 525 lines, so new
  logic goes into `src/data/runs.ts` and `src/ui/`.
- `src/ui/CalculationPanel.tsx`: the new section; the step 5 "What if" section applies to any run with closures.
- `src/styles.css`.
- Tests: `src/data/runs.test.ts`; `tools/simulate.test.ts` (the rule run on the simulated data).
- No change to `tools/simulate.ts`, `src/data/actions.ts` semantics, the Parquet tables or the viewer.
- Docs: README (what the app does, the comparison, the known gap), ROADMAP (step 6 done), DATA_CONTRACT (the rule
  run and the four numbers), `CLAUDE.md` known rough edges (the turned-away walk-ins).

## Plan

Written by the implementing session on 2026-12-18, before any code.

1. **Runs** (`src/data/runs.ts`, new; pure, imports with `.ts` so Node can run it in step 7):
   - `BaseRun` = `'open' | 'rule'`, `RunId` = `BaseRun | 'yours'`, `OPEN_HOURS` (06:00–21:00, from `earliestArrival`
     and `latestDeparture` in `ASSUMPTIONS`).
   - `ruleActions(plan, office)`: one `close` at 06:00 for every office floor not in `plan.open`.
   - `actOn(shownActions, action, isOffice)`: the action list of "Yours" after a click: `toggleAction` on the shown
     run's full list, then `normalizeActions`. So a reopen at 06:00 takes back the rule's own close. "Yours" is kept
     as its base run plus this full list; when the list equals the base run's again, "Yours" goes.
   - `ownChanges(baseActions, yoursActions)`: what the visitor changed, for the "Yours" line: added actions in time
     order ("Level 11 reopened from 11:00"), and floors whose rule close was taken back ("Level 11 kept open").
   - `runFigures(day, …)`: open floor hours from the closures, moved and without a desk from `changes`, the fullest
     half hour with its counts from the half-hour states (`1`, `2`, `3` ÷ everything except `x` and `-`; office desks;
     half hours from 06:00 to 21:00; the first one if several are equal; none when every office floor is closed).
   - Tests first (`src/data/runs.test.ts`), as listed under "Done when".
2. **The rule on the simulated data** (`tools/simulate.test.ts`, new `describe`): the rule run of all 36 open days
   through `createWhatIf`, with the totals and days listed under "Done when"; also: moved + without a desk is never less
   than the bookings the floors-needed plan moves, and nobody gets up from a desk (no presence row is split).
3. **State** (`src/useRuns.ts`, new hook, so `App.tsx` does not grow): the chosen run, "Yours" per date, the two or
   three runs of the selected day with their figures, the data with the selected day swapped for the shown run,
   and `choose`, `act`, `reset`. Only the selected day is recalculated; `whatIf` caches. The rest of the app keeps
   reading the shown day, so 3D, figures, list, labels, desk details and time-lapse need no change of their own.
4. **Table** (`src/ui/RunComparison.tsx`, new; `src/styles.css`): a real table, column headings are buttons with
   `aria-pressed`, the shown column highlighted; the fullest half hour has its time in small print below the share;
   the "Yours" line with Reset. Reset moves the focus to the heading of the base run. Replaces the "What if" section.
5. **Room in the side panel:** the table takes about 170 px. To keep the floor list in view, the four figures go from
   two rows of two tiles to one row of four smaller ones. If they look cramped in the browser, they stay as they are.
6. **"How this is calculated"** (`src/ui/CalculationPanel.tsx`): after "Floors needed" a section "Who runs the
   building · Tue 21 Apr": which floors the rule closes at 06:00; each number with its rule and the counts per run;
   for the rule also how "moved" adds up (bookings from the plan above + people without a booking = moved + without a
   desk); the known gap. The step 5 section "What if" becomes "When a floor is closed" and shows for every run with
   closures.
7. **Browser check** (`edge-dev`): the points under "Done when", plus the time a click on a column takes, keyboard
   use, 1440 × 900 and 375 × 812.
8. **Docs:** README, ROADMAP (step 6 done), DATA_CONTRACT (runs, rule run, four numbers), VIEWER (one mention of "What
   if"), `CLAUDE.md` (layout, known gap), spec status `implemented`.
9. Commit on this branch, no push. Then the review in this session.

Small additions to the text above, for Q's OK with this plan: the one-row figures (5), the time in small print (4),
"kept open" in the "Yours" line (1), and the new file `src/useRuns.ts` (3).

Done differently from the plan, or added while building:

- The same change to several floors at the same time is one step in the "Yours" line ("Levels 11 and 13 reopened from
  11:00"); otherwise the line gets long in the narrow panel.
- A click anywhere in a column shows its run, not only on the heading.
- "Peak today" has no time when a floor is unused all day. The rule closes whole floors, so "Peak today, 00:00" would
  have been common.
- "Yours" keeps the visitor's own actions apart from the base run's instead of one merged list, and the choice of run,
  the clicks and Reset are pure functions in `src/data/runs.ts` (both after the review). `toggleAction` in
  `src/data/actions.ts` is gone: `runs.ts` does its job, also for floors closed twice.
- The side panel above the footer scrolls in low windows, so the attribution stays visible (after the review).
- In "How this is calculated" the section about the four tiles is called "Desk figures": the table is now at the top.

## Done when

Checks Claude can run itself:

- [x] `npm run typecheck`, `npm test` and `npm run build` pass; the pinned Parquet checksums still match
- [x] Unit tests: `ruleActions` closes exactly the floors the plan does not keep, at 06:00, and nothing on a day the
      plan keeps all floors; open floor hours for closures inside, across and outside 06:00–21:00; the fullest half
      hour leaves out closed desks and desks without data and counts booked-but-empty desks; own actions on a base
      run (a reopen at 06:00 takes back the rule's close; Reset gives the base run)
- [x] Test on the simulated data, rule run for all 36 open days: open floor hours = 15 × open floors; nothing changes
      before 06:00; without a desk 7 in total, all on Mon 20 Apr; Tue 21 Apr 150 h, 204 moved, 0 without, fullest
      97%; Fri 24 Apr 45 h, 271 moved; all floors open 195 h, 0, 0
- [x] Browser, Tue 21 Apr: the table shows both runs with the numbers of the test; a click on "Fixed rule" greys
      Levels 11, 13 and 14 from 06:00 and changes figures and list; back to "All open" restores them exactly
- [x] Browser: under the fixed rule, reopening a closed floor makes "Yours" with a third column; Reset removes it;
      Mon 20 Apr shows 7 without a desk; the chosen run stays through the time-lapse into the next day
- [x] Browser: "How this is calculated" shows the section with the day's counts; 375 px wide without sideways
      scrolling; no console errors; the 3D view checked with `window.__edge.capture()` (docs/VIEWER.md)

What Q looks at in the browser:

- [ ] A busy Tuesday and a quiet Friday: is the table understandable without explanation?
- [ ] Try to beat the rule on Mon 20 Apr ("Yours")
- [ ] Phone size

## Boundaries

- Rule 5: no change to `public/edge.glb` or `public/manifest.json`.
- Rule 7: no new occupancy values; the hours come from `tools/assumptions.ts`; the Parquet files stay byte-identical.
- Rule 2: the simulated-data notice and the attribution stay visible.
- Wording: "AI operator in a simulated building" later, never "digital twin"; "would be enough", never "saves";
  nothing about energy or cost before step 9.
- No backend, no keys, no database: the site stays static.

## Open questions

None. Q's decisions on 2026-12-17 are under "Why". Calls made by Claude in the spec, for Q to correct:

- "Moved" is the step 5 count (bookings of people who then do not come included).
- The fullest half hour counts booked or used desks (Q agreed), over 06:00–21:00, office floors only.
- With nothing booked the rule closes every office floor (never happens on the data).
- Column headings "All open", "Fixed rule", "Yours"; the step 5 "What if" line becomes the "Yours" line.

## Review notes

Review on 2026-12-18 of commit 9084156: three agents that saw only the spec and the diff (spec and hard rules, bug
hunt, texts and use), then a fourth that tried to refute every finding.

Must fix, confirmed, fixed:

1. Under the rule, closing a floor before 06:00 and taking that back at the same minute lost the rule's own close: the
   floor stayed open all day (`src/data/runs.ts`, found by two agents). The own actions are now kept apart from the base
   run's. This also fixes an old case of step 5: close at 14:00, close at 11:00, take the 11:00 back.
2. "Reset gives the base run" was ticked as a unit test, but there was none; nothing in `src/useRuns.ts` was tested. The
   transitions are now pure functions in `src/data/runs.ts` with tests.
3. In low windows (1366 × 768 with a floor and a desk open) the footer with the attribution was cut off and the floor list
   shrank to almost nothing (`src/styles.css`). The part above the footer now scrolls, the list keeps at least 200 px.
   The hidden texts of the floor list no longer make the page scroll into empty space (an old flaw the table made worse).

Refuted or corrected: that the "fullest half hour" hides people without a desk after a reopening (the figure follows
its definition, the reserved desks are explained in the panel); that 19 of the 204 moved on 21 April never come (18; one
came, but the desk's sensor had a gap).

Optional, left for Q to decide:

- `src/ui/CalculationPanel.tsx`: say that a desk on a closed floor counts as free in the desk figures, while the fullest
  half hour leaves it out; why 7 people find no desk on 20 April (855 booked or came without a booking, 848 desks); why
  "busiest" and "fullest" name different times on 13 of 36 days; that the known gap affects the selected day.
- `src/ui/RunComparison.tsx`: name the hours (06:00 to 21:00) in the table, because closing a floor at 21:30 changes no
  number; a clearer tooltip on "Fixed rule"; announce the numbers of "Yours" to screen readers; larger touch targets for
  Reset and the headings on phones.
- Docs: `runs.ts`, `useRuns.ts` and the table in README › How it is built; the "line in the side panel" in ROADMAP step 5;
  the `npm test` comment in `CLAUDE.md`; "figures at the top" in a comment in `src/App.tsx`; README could say that the 204
  moved include bookings of people who do not come.
