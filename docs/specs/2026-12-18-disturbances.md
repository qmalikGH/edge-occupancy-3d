# Disturbances

Status: implemented · Date: 2026-12-18 · Branch: `feat/disturbances`

> Roadmap step 8. The visitor lets something go wrong on a simulated day and sees how the fixed rule and the recorded AI
> operator deal with it. Builds on step 7 (`docs/specs/2026-12-18-ai-runs-the-day.md`); its 180 recordings stay valid.

## Goal

Above the comparison table the visitor picks what goes wrong: nothing (as today) or one of four disturbances. The same day
then runs with it in every column: all open, fixed rule, AI and the visitor's own changes. Up to the disturbance nothing
differs from the undisturbed day; afterwards everybody has to react. The view over all 36 days works with a disturbance, too.

## Why

The question of the project is whether an AI does better than simple fixed rules. On ordinary days the rule won (5 of 5
recordings). "Only when something goes wrong" is the remaining possible answer, and this step checks it. "No" is fine.

Q's decisions on 2026-12-18:

- Four disturbances: a floor fails at 11:00; a floor is out from 09:00 to 13:00; 150 more people from 09:00; most people leave
  early from 14:00.
- The fixed rule plans once more when a disturbance is reported. An AI that won only because the rule may not react would prove
  nothing.
- All 36 open days, 5 AI runs per disturbance: 720 runs.
- The AI runs go on from the recordings of step 7: recording 3 with a disturbance is recording 3 up to the news.
- The 150 people are announced at 08:00, to the rule and the AI alike.
- A select box, the clock jumps to the disturbance, and "Yours" works on disturbed days.

Measured before this spec, with scripts on a copy of the simulation outside the repository (sums over 36 days). "AI, no
reaction" replays the recordings of step 7 although the disturbance happens; the rule's reaction is the one in section 2:

| Disturbance | Rule, no reaction: without a desk | AI, no reaction: without a desk | Rule as in section 2: hours / moved / without a desk |
|---|---|---|---|
| None (step 7) | – | – | 3,303 / 12,143 / 0 |
| A floor fails at 11:00 | 3,155 | 4,305 to 5,199 | 3,695 / 15,134 / 0 |
| A floor is out, 09:00 to 13:00 | not measured | not measured | 3,670 / 15,005 / 0 |
| 150 more people from 09:00 | about 3,250 | about 3,590 to 4,400 | 4,002 / 12,247 / 0 |
| Most people leave early | 0 | 0 to 158 | 2,980 / 15,420 / 0 |

So reacting matters a lot in the first three cases, and a simple rule is able to do it.

## Scope

- In: the four disturbances in the simulation, the rule's reaction, the AI's news, 720 recordings, the select box, the
  reactions, "Yours" with a disturbance, the 36-day view with a disturbance, explanations and docs.
- Out (explicitly not part of this change):
  - Disturbances the visitor defines (another floor, time or number): every entry on the list needs recordings.
  - Two disturbances on one day.
  - Changes to the instruction of the AI, to the 180 recordings, to the undisturbed days or to the Parquet files.
  - Meeting rooms and the guests on level 1: they go on as planned, also when most people leave early.
  - Temperature, energy, cost (step 9). Live AI runs. Another model.

## 1. The disturbances

| Id | In the app | What happens | Reported |
|---|---|---|---|
| `floor-fails` | A floor fails at 11:00 | No power from 11:00 until the end of the day | 11:00 |
| `floor-out` | A floor is out from 09:00 to 13:00 | No power from 09:00 to 13:00, then usable again | 09:00 and 13:00 |
| `more-people` | 150 more people from 09:00 | A neighbouring building is shut; 150 people without a booking arrive between 09:00 and 10:30 | 08:00 |
| `early-leave` | Most people leave early from 14:00 | Storm warning; 70% of the people go home between 14:00 and 15:30 | 14:00 |

**Which floor fails:** the office floor with the most bookings of that day, the lower one on a tie. It is the same for every run
of the day. It is open at that time in the rule's run on 35 of 36 days and in 157 of 180 recordings; where it was already
closed, nobody has to move, and the app says so.

**A floor out of order** behaves like a closed floor (docs/DATA_CONTRACT.md › Actions), but nobody can reopen it. Actions on it
during that time have no effect. Floors opened at the same minute already count when its people look for a desk. When the power
is back, the floor stays closed until somebody opens it; in "All open" that happens at once. It does not count as open in
the open floor hours. The people it sends away count as moved or without a desk, in every run.

**More people:** each gets an arrival time, lunch and leaving time from the calibrated pattern (the arrival evenly between 09:00
and 10:30). They look for a free desk when they arrive, beginning at a random office floor, with the usual search. They never
take a desk that is booked or that somebody of the drawn day will still need. Their first desk is not a move. Who finds none
goes home and counts as without a desk.

**Leaving early:** 70% of the people at a desk that day leave at a minute between 14:00 and 15:30 if they would have stayed longer;
their booking ends at the next half hour. Somebody at lunch comes back first and leaves ten minutes later. Bookings of
people who never came stay until their end: the building cannot know.

All four use their own random streams with the fixed seed. The numbers (150, 70%, the times) go into `tools/assumptions.ts`.
Nothing changes before the report: a snapshot of any earlier minute is the same as on the undisturbed day (checked in the
scripts above for all days, two recordings each).

## 2. The fixed rule reacts

The rule has the same two steps as before and no new settings. A disturbance makes it take one of them again:

- **A floor fails / is out / is back, or more people are announced:** the morning step again, at the minute of the report. Desks
  booked (running or still to come) or in use now, plus announced people, plus 20%; then the fewest working floors with that
  many desks, among equals the one with the most such desks, then more desks, then the lower floors (`floorsNeeded`). It opens
  and closes what differs.
- **People leave early:** the evening step already at 16:00, the first full hour after everybody who leaves is gone, with its 10%.
- 18:00 stays as it is, in every case.

It uses only what the building knows at that minute (`src/data/snapshot.ts`) and what the report says. Expected figures (from
the scripts, to be confirmed by tests): the table under "Why", and

| Day | Floor | Fails at 11:00 | Out 09:00 to 13:00 | 150 more people | Leaving early |
|---|---|---|---|---|---|
| Mon 20 Apr | 7 | 89 h, 528 moved | 84 h, 520 | 95 h, 437 | 69 h, 501 |
| Tue 21 Apr | 5 | 140 h, 447 | 144 h, 437 | 156 h, 317 | 113 h, 467 |
| Fri 24 Apr | 7 | 46 h, 313 | 39 h, 313 | 49 h, 320 | 37 h, 297 |

Nobody without a desk in any of them.

## 3. The AI reacts

**Instruction, model, settings, checks:** unchanged from step 7. The AI is not told in advance that something may go wrong.

**News.** At the full hour of the report its question has one more paragraph with what happened, in plain words and with the
same facts the rule uses. Draft:

- "News: Level 5 has no power from now on and is out of order for the rest of the day. 138 desks there are booked or in use. These
  people need a free desk on an open floor as soon as you have answered. You cannot reopen Level 5 today."
- "News: Level 5 has no power from now on and is out of order. It is expected back at 13:00. …" and at 13:00 "News: Level 5 has power
  again. It is closed; you can reopen it."
- "News: A neighbouring building is shut today. About 150 more people without a booking will arrive here between 09:00 and 10:30."
- "News: There is a storm warning. About 70% of the people will go home between 14:00 and 15:30."

The table shows the floor as "out of order" while it is. Reopening it is refused with the reason, like any other answer that is not
possible. Questions without news are worded exactly as in step 7.

**Going on from a recording.** The questions and answers of the recording before the report are sent again as they were, then the
new questions follow: 10, 12, 13 and 7 per run. The model's hidden reasoning of those earlier hours was not stored and is missing;
the API's documentation allows that. The app and the data contract say that the runs go on from the earlier recordings.

**Trial and freeze.** First recording 1 of Tue 21 and Fri 24 April with each disturbance: 8 runs, about $0.07. Q sees the decisions and
the real cost. The wording of the news may then be corrected if the AI misunderstood it, not to make its figures better. Then
it is frozen. No run is dropped because of its result; a run that breaks off for technical reasons starts again from the news.

**Cost.** Step 7 averaged $0.0081 for 15 questions. 720 runs cost at most about $5.85 at that price, probably about $4. $1.49 of
the $10 limit is spent; the limit stays and covers everything together. **Trial and recording each need Q's OK right before.**

## 4. The files

- `public/ai-runs.json` stays as it is, byte for byte.
- `public/ai-runs-<id>.json`, one per disturbance, committed: model, date, instruction version, cost, and per day and recording
  the answers from the report on, the figures of the whole day and the hash of all 15 questions. Loaded only when the
  visitor picks the disturbance (about 100 KB each, compressed).
- If such a file is missing or damaged, the disturbance still works without the AI column, with the short note of today.
- `public/data/run-figures.json` also gets "All open" and "Fixed rule" per disturbance for the 36 days.

## 5. What it looks like

```
What goes wrong?  [ A floor fails at 11:00      v ]
Level 5 has no power from 11:00 until the end of the
day. Nobody can reopen it today.

Who runs the building
[ Tue 21 Apr ]  [ All 36 days ]
                          All open   Fixed rule        AI
Open floor hours               185          140       131
                                                  126–139
Moved to another floor         138          447       460
Without a desk                   0            0        12
                                                     0–31
Fullest half hour              90%          97%       98%
AI recording  [1] 2 3 4 5 · Claude Haiku 5.5, Dec 2026

How they reacted
Fixed rule  11:00  Reopened Levels 11, 13 and 14
AI          11:00  Reopened Level 11
```

(AI figures and decisions above are invented examples.)

- **Select box** "What goes wrong?": Nothing, then the four. The app starts with "Nothing" and then looks exactly as today. The
  choice stays when the day, the run or the view over all days changes. Under it one or two sentences about this day: which
  floor, from when, how many people.
- **Clock:** picking a disturbance sets the clock to the minute it can be seen (11:00, 09:00, 09:00, 14:00). "Nothing" leaves the
  clock alone.
- **How they reacted:** for the rule what it did at the report (or at 16:00), for the picked AI recording its first change from the
  news on; "no change" when there was none. Only in the view of one day. If the floor was already closed in a run, the line
  says so.
- **AI decision list:** the news stands between the answers at its time. A line says that the answers before it are those
  of the recording without the disturbance.
- **3D, labels, floor list:** the failed floor is grey and dark like a closed one, labelled "out of order". With the floor open in
  the app, "Out of order from 11:00" takes the place of the button Close/Reopen.
- **Yours:** works as before, per day and disturbance. The failed floor cannot be touched while it is out. The base run does not
  react to the visitor, as before.
- **All 36 days:** the sums with the disturbance on every day, the spread, and the same sentence about who did better.
- **"How this is calculated":** what happens in the disturbance, which floor and why, the invented numbers, how the rule reacts with
  this day's counts, what the AI is told, and that its runs go on from the earlier recordings.
- Wording as in step 7: "AI operator in a simulated building", "recorded"; never "live", never "digital twin".
- Phone width (375 px): no sideways scrolling.

## Files and interfaces

- `src/data/disturbances.ts` (new, pure): the list, the floor that fails, the forced closure on a list of actions, the reports (minute
  and facts) that rule and AI both get.
- `tools/simulate.ts`: an optional disturbance for `simulateDay` (more people, leaving early); nothing changes without it.
  `tools/assumptions.ts`: the numbers. `src/data/actions.ts`: `DayChanges` tells the first desks of additional people from moves.
- `src/data/snapshot.ts`: one more count per floor (desks booked or in use). The questions of step 7 do not use it.
- `src/data/floorsNeeded.ts`: an optional number of additional people. `src/data/runs.ts`: the rule's reaction; own changes per day and
  disturbance.
- `src/data/whatIf.ts`, `tools/replay.ts`, `tools/generate.ts`, `src/data/allDays.ts`, `src/data/load.ts`: pass the disturbance on.
- `src/data/recordings.ts`: format and parser of the new files, joining a run with its recording.
- `tools/operator.ts`: news, "out of order", going on from a recording. `tools/operate.ts`: `--disturbances` with `--trial` or
  `--record`; still a dry run without `--go`; same limit and same file for the amount spent.
- `src/useRuns.ts`, `src/App.tsx`, `src/ui/Disturbance.tsx` (new: select box, text, reactions), `src/ui/RunComparison.tsx`,
  `src/ui/AiDecisions.tsx`, `src/ui/FloorList.tsx`, `src/ui/CalculationPanel.tsx`, `src/ui/format.ts`, `src/styles.css`.
- Tests next to each of them; the replay of the new recordings in one test file per disturbance, so they run at the same time.
- Docs: README (with the results of all five cases), ROADMAP, DATA_CONTRACT, `CLAUDE.md`; VIEWER if the labels change.

## Plan

Written by the implementing session on 2026-12-18, before any code. Steps 1 to 5 decide what the AI is shown, so they are
finished, tested and committed before the first paid call; after the recording they must not change any more.

1. **List and numbers.** `tools/assumptions.ts`: a block `disturbances` (150 people, 70%, the times). `src/data/disturbances.ts` (new,
   pure): the four ids with their names; for one day the failed floor (most bookings, lower one on a tie), when it is out, the
   report minutes and what each report says; `withOutage(actions, outage)`: closes the floor at the start, drops every action on it
   while it is out. With tests.
2. **Simulation.** `simulateDay` gets an optional disturbance: additional people and leaving early, each with its own random stream,
   applied after the day is drawn and before `react`. A failed floor needs nothing here, it is an action. In `react` the
   additional people look for their first desk when they arrive; `DayChanges` lists these first desks apart from the moves.
   Tests: the points under "Done when"; the old ones stay as they are.
3. **Snapshot and rule.** `src/data/snapshot.ts`: `wanted` (booked or in use), and additional people without a desk count.
   `src/data/floorsNeeded.ts`: additional desks needed. `src/data/runs.ts`: `ruleRun` takes the reports of the day and repeats its
   morning or evening step. Tests pin the figures of section 2 and of the table under "Why".
4. **Runs outside the browser.** `tools/replay.ts`: the same functions for a disturbance (`replay.disturbed(id)`), with the drawn day
   kept, so 36 days × 4 stay fast. `tools/generate.ts` and `src/data/allDays.ts`: the figures per disturbance in `run-figures.json`.
5. **Operator.** `src/data/recordings.ts`: format and parser of `ai-runs-<id>.json`, joined with the recording it goes on from.
   `tools/operator.ts`: the news, the row "out of order", the refusal, and `runDay` going on from earlier answers.
   `tools/operate.ts`: `--disturbances` with `--trial` or `--record`, same limit, same file for the amount spent, finished
   runs kept per disturbance; 12 runs at the same time instead of 6, so the recording takes well under an hour. Tests with the
   scripted stand-in: hours, news, refusal, earlier answers unchanged, questions of step 7 word for word the same.
6. **Trial: needs Q's OK.** 8 runs, about $0.07. It also shows whether the API accepts earlier answers without their thinking. Q reads the
   decisions. If the AI misunderstood the news, its wording is corrected and the trial repeated. Then commit: frozen.
7. **Recording: needs Q's OK.** 720 runs in the background, about $4, at most $5.85. Can be stopped and continued.
8. **App, meanwhile.** Until the files are there it runs without the AI column for a disturbance, which has to work anyway.
   - `src/data/whatIf.ts`, `src/data/load.ts`, `src/useRuns.ts`: the picked disturbance, its recordings loaded when picked, own changes
     per day and disturbance.
   - `src/ui/Disturbance.tsx` (new): select box and the text about the day, and "How they reacted" under the table.
   - `src/App.tsx`: the clock jumps; "out of order" in floor list, labels and instead of the button.
   - `src/ui/RunComparison.tsx`, `src/ui/AiDecisions.tsx`, `src/ui/CalculationPanel.tsx`, `src/ui/format.ts`, `src/styles.css`: section 5.
9. **Replay tests** of the 720 recordings: one test file per disturbance, so they run side by side, and one test that goes
   through the list. Commit the files.
10. **Browser check** (`edge-dev`) of the points under "Done when", 1440 × 900 and 375 × 812, with the real recordings. Build, and a
    search in `dist/` for the SDK and for keys.
11. **Docs:** README with the results of all five cases, ROADMAP, DATA_CONTRACT, VIEWER (label), `CLAUDE.md`. Spec status
    `implemented`. Commits on this branch, no push. Then the review in this session.

Decided while planning, for Q's OK with this plan: recording before the app is finished (6 to 8), 12 runs at the same time (5).

Done differently from the plan, or added while building:

- The trial went well, so neither the instruction nor the wording of the news was changed after it (Q, 2026-12-18).
- "How they reacted" shows the AI's answer at the hour of the news. If that changed nothing, it shows its first later answer
  that does what the news calls for: closing when people leave early, otherwise reopening. An ordinary closing in the
  afternoon is not shown as a reaction (after the review; section 5 says "its first change from the news on").
- A picked disturbance comes into force when its recordings are there, so nothing jumps; after ten seconds without them it
  works without the AI column, and the next pick tries again (after the review).
- The recording stopped at the very end, when it wrote the files: the parser took a floor that had come back for still closed. All
  720 runs were kept; the parser was fixed (with a test) and the files were written without asking the model again.

Result: 720 runs, none restarted, no refused answer, $4.18 (trial $0.05). Over all days the rule did better in 5 of 5
recordings with every disturbance: nobody without a desk, the AI 55 to 266 people (a floor fails), 78 to 492 (a floor is out), 341 to 440
(more people) and 77 to 355 (leaving early). The AI needed fewer floor hours in every case and moved more people. On single
days it did better in 130, 115, 86 and 93 of 180 runs. Few people lost their desk through the failure itself: nobody at 11:00;
at 09:00 9 people at once and 29 who arrived in the next two hours, in 3 of 180 runs. Most did when the AI closed floors again
although fewer desks looked free than people had to move. Part of the people were without a desk before the report, in the recording the run goes on from (95, 95, 95 and 400 in all
180 runs together); without them the rule is still ahead in every recording.

## Done when

Checks Claude can run itself, each with a pass/fail result:

- [x] `npm run typecheck`, `npm test` and `npm run build` pass without a key and without network
- [x] Nothing changed without a disturbance: the pinned Parquet checksums match, `public/ai-runs.json` is byte-identical to `main`, and
      `tools/recordings.test.ts` passes without having been edited
- [x] Nothing changes before the report: for all 4 disturbances, 36 days, the rule and 5 recordings, every snapshot before it is
      the same as on the undisturbed day
- [x] No look into the future: with a disturbance, what rule and AI see at a minute is the same when everything later is cut from the rows
- [x] Simulation: never two people at one desk; nobody on the failed floor while it is out; additional people never take a booked
      desk; 150 of them arrive, each with a desk or counted as without one; nobody leaves before 14:00 because of the storm warning; the
      same input gives the same day
- [x] Rule: the figures in sections "Why" and 2; its reaction depends only on the snapshot and the report
- [x] Operator with a scripted stand-in for the model: the news comes once, at its hour; reopening the failed floor is refused;
      the earlier answers are sent unchanged; the number of new questions is 10, 12, 13 and 7
- [x] Recordings: 4 × 36 × 5 runs, every answer with a reason; every replay gives the stored figures and the same hash; a
      missing or damaged file leaves the app without the AI column and without an error
- [x] Every disturbance on the list has a rule run and recorded AI runs on every day (a test goes through the list)
- [x] The figures over 36 days equal the sums of the single days, for every disturbance
- [x] `npm run generate` takes at most 10 seconds longer than before; the first page load does not fetch the new recordings
- [x] Browser, Tue 21 Apr, each disturbance: clock, 3D, labels, floor list, table, reactions and decision list agree; "Yours" works, the
      failed floor is locked, Reset works; back to "Nothing" gives the figures of today
- [x] Browser: 375 px wide without sideways scrolling, keyboard use of the select box, no console errors

What Q looks at in the browser:

- [ ] Is it clear at once what went wrong and how both reacted?
- [ ] Is the answer over all 36 days clear and fair?
- [ ] Phone size

## Boundaries

- Any paid call needs Q's OK right before it. The key is never asked for in chat, printed or committed (rule 4).
- The AI gets only simulated data from this repository (rule 1). "Simulated data" and the attribution stay visible (rule 2).
- All new values are synthetic, from the fixed seed, in `tools/assumptions.ts` (rule 7).
- `public/edge.glb` and `public/manifest.json` are not touched (rule 5). No push or pull request before Q says so (rule 6).
- `tools/operator-instruction.md`, `public/ai-runs.json` and `tools/recordings.test.ts` are not changed.
- If the AI does not beat the rule, the app says so, with the spread and not only the best run.

## Open questions

None. Calls made by Claude, for Q to correct:

- The floor that fails is the one with the most bookings, so the disturbance hurts. The AI had it closed in 23 of 180 recordings
  and is lucky there; the rule on 1 of 36 days.
- The rule reacts with its known 20% and 10%. A buffer of 15% would also leave nobody without a desk and need about 2 to 4% fewer floor
  hours, but it would be one more number tuned on these same days. On single days where nobody is left without a desk, the
  AI can therefore win by floor hours a tighter rule would have saved.
- When people leave early, the rule acts at 16:00 and the AI already at 14:00, 15:00 and 16:00 if it wants to.
- The other optional review findings of step 7 (for example the contrast of the highlighted decision) stay open, except where a
  file is changed here anyway.

## Review notes

Review on 2026-12-18 of commit 2c952be: three agents that saw only the spec and the diff (spec, rules, tests and docs; bug hunt;
texts and use), then a fourth that tried to refute every finding. Confirmed along the way: all figures in the README table
recompute, nothing from the future reaches the rule or the AI, nothing differs before a report, and 6,875 random clicks through the
state functions never opened a failed floor.

Must fix, confirmed, fixed:

1. With a floor open, the arrow keys in the select box changed the floor instead of the choice (found by two agents). The
   shortcut now leaves the select box alone (`src/App.tsx`). Checked in the browser; the repository has no tests for `App.tsx`.
2. "A test goes through the list" was ticked, but only the rule was tested that way: a missing recordings file together with its
   test file went unnoticed. `tools/disturbances.test.ts` now asks for five AI runs per day for every entry.

Refuted: none completely. "How they reacted" listing a later closing as the AI's reaction does what section 5 says; the
tooltip of the fixed rule is incomplete, not wrong; "told about the disturbance: at 16:00" is ambiguous, not wrong.

Optional, confirmed, fixed afterwards because Q asked for it:

- README, ROADMAP and the "Result" above were a little too kind to the AI about the failure at 09:00. They now give the 29 people who
  arrived in the next two hours, too.
- Texts in the app: an ordinary closing in the afternoon no longer reads like a reaction; "was closed already" names its time and
  stands first; the column tooltips are right with a disturbance; the view over all days says that the disturbance happens on
  every day and that another floor can fail; the lower one of two equally booked floors; "before then"; bookings end with the half
  hour; "because of the disturbance" instead of "told about the disturbance".
- A floor without power stays dark in the evening, also while the cleaning crew is there.
- A picked disturbance comes into force when its recordings are there, instead of showing "All open" for a moment; a failed download is
  tried again with the next pick.
- `docs/DATA_CONTRACT.md` and the comment in `src/data/snapshot.ts`: "All open" with a failed floor, and the rule's reaction reads the
  snapshot, too. The figure under "Why" for 150 more people comes from the final simulation.
- `tools/operate.ts` sets finished runs aside when the recording they go on from has been replaced (tried with a changed copy: 288 of
  720), and the estimate for the trial is right.
- New tests: own changes belong to one disturbance, `loadRunFiles`, refused answers in the recording to go on from, and "back from
  lunch for ten minutes" (with the disturbance at noon; at 14:00 it applies to nobody). A comparison that could not fail is gone.

Not checked: a real phone, a real screen reader. All fixes were tested by the session that made them, not reviewed again by the
agents.
