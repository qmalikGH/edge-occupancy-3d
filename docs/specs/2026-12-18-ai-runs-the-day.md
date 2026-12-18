# The AI runs the day (recorded)

Status: implemented · Date: 2026-12-18 · Branch: `feat/ai-runs-the-day`

> Roadmap step 7. A Claude model operates the same simulated day as the fixed rule (step 6), once, on a developer's
> machine. The app replays the recordings. To make the comparison fair, the desk rule of step 5 and the fixed rule of
> step 6 change first.

## Goal

A visitor sees a third operator next to "All open" and "Fixed rule": **AI**. Its column shows one recording of the day
with the spread over all five, a list says what the AI decided, when and why, and the 3D view replays it. A switch
from the selected day to all 36 open days answers the project's question in one plain sentence, whichever way it goes.

## Why

Q's question for the project: does an AI do better than simple fixed rules on the same simulated day? "No" is an
acceptable answer and has to be shown as openly as "yes".

Measured before this spec, with scripts outside the repository on the real simulation (all 36 open days):

| Run | Open floor hours | Moved | Without a desk |
|---|---|---|---|
| Fixed rule of step 6, today's desk rule | 3,915 | 9,379 | 7 |
| Best morning choice in hindsight (the rule with the smallest buffer that leaves nobody without a desk) | 3,885 | 9,541 | 0 |
| Rule, then merging floors at 18:00, today's desk rule | 3,303 | 8,625 | 3,518 |
| Rule of step 6, changed desk rule | 3,915 | 9,386 | 0 |
| **Rule, then merging floors at 18:00, changed desk rule** | **3,303** | **12,143** | **0** |

So there is almost nothing to gain in the morning. The gain is in the evening, when the building empties (on average 253
people at an office desk at 17:00, 78 at 18:00, 13 at 19:00), and today's desk rule blocks it: a desk somebody used in
the morning counts as taken all day, so people are sent home next to empty desks. And merging floors in the evening is
itself a simple fixed rule; an AI that won only because the rule may not do it would prove nothing.

Q's decisions on 2026-12-18:

- A desk is free again once its person has left and no booking on it is running.
- The fixed rule gets an evening step at 18:00. It stays one column.
- Goal of the AI, the same order as the rule's: nobody without a desk, then few open floor hours, then few moves.
- Model: Claude Haiku 5.5. Asked once an hour. All 36 open days, 5 runs each, hard spending limit $10, a trial of three
  days first.
- The AI is told the same experience the rule has (bookings plus 20%), but not the rule or its plan.
- The AI column shows run 1, not the best one, with the spread of all runs; a switch "This day / All 36 days"; a list
  of decisions with reasons under the table.

## Scope

- In: the changed desk rule, the evening step of the fixed rule, the recording script, the recordings, the AI column
  with spread and decision list, the 36-day view, the explanations and docs.
- Out (explicitly not part of this change):
  - Live AI runs, a serverless function, a database, a key in the app.
  - Disturbances and rules that react to them (step 8). Temperature, energy, cost savings (step 9).
  - More than one model in the app, or comparing models.
  - Memory of the AI across days or runs.
  - Letting the AI react to the visitor's changes.
  - Changes to the Parquet tables. Desks that somebody without a booking will use later that day stay reserved, as today
    (see "Known gaps").

## 1. The desk rule (changes step 5)

Today a person who has to move gets a desk "nobody booked or used that day in the unchanged run and nobody has taken by
a move yet". New: an office desk on a floor that is open at that moment, and for which at that moment

- no booking is running or still to come, and
- nobody who sits there today is still there, at lunch, or still to come.

So a desk becomes free when its person has left for the day, has moved to another floor, or never came and the booking
has ended. The order of the search stays (same wing, nearest floor, lowest desk number), and the step still uses no random
numbers. "At most one person per desk and day" becomes "at most one person per desk at a time".

Effects: days without actions do not change, so the Parquet files stay byte-identical. The morning step of the rule
gives the same open floors as before; on Monday 20 April the 7 people without a desk now find one (393 moved, 0 without).

## 2. The fixed rule (changes step 6)

1. **06:00**, unchanged: close every office floor the floors-needed plan does not keep open (bookings only).
2. **18:00**, new: count the desks on the open office floors with somebody at them or a booking running at that
   moment, add 10%, and keep only the fewest open floors with that many desks; among equals the one with the most such
   desks, then more desks, then the lower floors (the step 3 rule with other input, `floorsNeeded`). It closes the rest.

It uses only what is known at 18:00. Like the 20%, the time and the 10% were picked by trying them on these same 36
days (17:30, 18:00, 18:30, 19:00 and repeated merging were tried); the app and the README say so.

Expected figures (from the scripts above, to be confirmed by the tests):

| Day | Floors from 06:00 | Floors from 18:00 | Hours | Moved | Without a desk |
|---|---|---|---|---|---|
| Mon 20 Apr | 3, 4, 5, 7, 9, 12 | 12 | 75 | 440 | 0 |
| Tue 21 Apr | 2 to 10, 12 | 8, 9 | 126 | 330 | 0 |
| Fri 24 Apr | 3, 7, 12 | 3 | 39 | 279 | 0 |
| All 36 days | – | – | 3,303 (all open: 7,020) | 12,143 | 0 |

"Floors needed" (verdict, week line, marks) stays the morning plan.

## 3. The AI operator

**When it is asked.** At every full hour from 06:00 to 20:00, 15 times a day. Each time it gives one answer: close
floors, reopen floors, both, or leave everything as it is, always with a reason (at most about 200 characters). The
answer takes effect at that minute. One answer per hour: it cannot try something, look at the result and take it back.

**What it sees** at minute t, and nothing else:

- weekday, date, time, and the public calendar note of the day (for example "School holiday");
- per office floor: open or closed, desks, desks with a booking running or still to come, desks in use now, booked desks
  that are empty now, desks that look free now, desks without sensor data;
- what its earlier answers did up to t: people moved, people without a desk;
- its own earlier questions, answers and reasons of the same day.

**What it must never see:** anything after t. No arrivals, leaving times or no-shows still to come, no moves after t, no
desk that "will be used later", no totals of the finished day, no other run, no other day, and not the rule's plan.
Bookings of the day are known in the morning.

**What it is told** (the instruction, kept in the repository and the same for every day and run): it operates a simulated
office building; the goal in Q's order; how moving and the desk rule work; that people without a booking arrive in the
morning and some booked people never come; and the experience that desks for the bookings plus 20% were almost always
enough. No names, no people, no data from outside this repository.

**The simulation checks every answer:** only office floors, no closing of a closed floor, no opening of an open one. A
refused answer goes back with the reason; after three refused answers in the same hour nothing changes and the
recording says so.

**Runs.** 36 open days × 5 = 180 independent runs; nothing carries over between them. A run that breaks off for technical
reasons (network, refusal, limit) is started again from 06:00 and counted. No run is ever dropped because of its result.

**Trial and freeze.** First one run each of Mon 20, Tue 21 and Fri 24 April. Q sees the decisions and the real cost. The
instruction may then be corrected if the AI misunderstood the task, not to push its figures past the rule's. After that
it is frozen and all 180 runs are recorded with it. The trial runs are not published. The README says that the
instruction was tried on three of the 36 days.

**Cost.** Estimate at today's prices ($0.10 / $0.50 per million tokens): about $1 to $3 for 180 runs, a few cents for the
trial. The script adds up the cost from the usage the API reports and stops before a request could pass the limit of $10.
The limit covers trial and recording together; the amount spent is kept in a git-ignored file, so it survives a restart.
**Both the trial and the full recording need Q's OK right before they start.** Q signs in on their own machine or puts a
key into the git-ignored `.env`; the script never prints it.

## 4. The recordings

One JSON file in `public/`, committed (it cannot be generated again). It holds the model, the recording date, the
instruction's version, a fingerprint of the simulation it was recorded on, the cost, and for every day and run the 15
answers: minute, floors closed, floors reopened, reason, refused answers.

Recordings are replayed as actions on the seeded simulation, like the rule's. If the simulation changes, the fingerprint
no longer matches and a test fails: then the runs have to be recorded again.

If the file is missing or cannot be read, the app works without the AI column and says that there are no recordings.

## 5. What it looks like

```
Who runs the building
[ Tue 21 Apr ]  [ All 36 days ]
                          All open   Fixed rule        AI
Open floor hours               195          126       131
                                                  124–139
Moved to another floor           0          330       342
                                                  305–398
Without a desk                   0            0         0
                                                      0–3
Fullest half hour              83%          97%       96%
AI recording  [1] 2 3 4 5 · Claude Haiku 5.5, Dec 2026

What the AI decided · recording 1 of 5
  06:00  Closed Levels 11, 13 and 14
         "1,090 desks are booked. Ten floors hold that …"
> 10:00  Reopened Level 11
         "Only 22 desks look free and people still arrive."
Asked 15 times, changed something 3 times.   Show all
```

(All AI figures and reasons above are invented examples.)

- **AI column.** Shows recording 1 at first; 1 to 5 picks another one, which stays picked when the day changes. Under each
  figure the lowest and highest value of the five, left out when they are equal. The app still starts with "All open".
- **Decision list.** Only while the AI run is shown. Changes with time and reason; the answer in force at the clock's
  time is highlighted, also in the time-lapse. A click on a time sets the clock. "Show all" adds the hours without a change.
  Reasons are shown as the model wrote them, as plain text.
- **Yours.** Closing or reopening a floor while looking at the AI builds "Yours" on that recording: "AI recording 1, then
  Level 11 closed from 11:00". The later decisions of the recording, and the rule's 18:00 step, stay as they were; they do
  not react to the visitor. The app says so.
- **All 36 days.** Same columns without "Yours", and without the fullest half hour (it has no sum). The AI column is the
  sum over all days of the picked recording number, with the spread of the five sums. The 3D view, figures and list stay
  with the selected day. Below the table one sentence, worked out from the figures by the goal's order (without a desk,
  then hours, then moves), naming the numbers and in how many of the 5 recordings it holds, for example "The fixed rule
  did better in 5 of 5 recordings: nobody without a desk, the AI left 6 to 31 people without one."
- **"How this is calculated"** explains the new desk rule, the rule's two steps with the day's counts, what the AI sees and
  does not see, its goal, the experience it was given, the five recordings, and that rule and instruction were tried on
  these same days.
- Wording: "AI operator in a simulated building", "recorded"; never "live", never "digital twin".
- Phone width (375 px): four columns fit without sideways scrolling.

## Files and interfaces

- `tools/simulate.ts` (`react`): the desk rule. `src/data/actions.ts`: comments only.
- `src/data/runs.ts`: the rule's evening step; `BaseRun` gets `'ai'` with a recording number; sums and spread; the
  sentence for all days. `src/data/floorsNeeded.ts` is reused as it is.
- `src/data/recordings.ts` (new): the format, parser and checks; used by app, script and tests.
- `tools/operator.ts` (new, pure): what the AI sees at minute t, the tools, the checks, one day from 06:00 to 20:00 with
  the model passed in as a function. `tools/operate.ts` (new): the command, API client, cost limit, writing the file.
  The instruction as its own file next to them.
- `public/ai-runs.json` (new, written by `tools/operate.ts`, committed).
- Figures of all days for the 36-day view: written by `npm run generate` into `public/data/` (a day takes about 40 ms to
  simulate, too slow for 250 runs in the browser). JSON, not a new Parquet table.
- `src/useRuns.ts`, `src/ui/RunComparison.tsx`, `src/ui/AiDecisions.tsx` (new), `src/ui/CalculationPanel.tsx`,
  `src/ui/format.ts`, `src/App.tsx`, `src/styles.css`.
- `package.json`: the script `operate`; `@anthropic-ai/sdk` as a dev dependency, imported only by `tools/operate.ts`.
- `.gitignore`: no change. The amount spent lives in `operate.local/` (covered by `*.local`); `.env` is already ignored.
- Tests: `tools/simulate.test.ts`, `tools/operator.test.ts` (new), `src/data/runs.test.ts`, `src/data/recordings.test.ts` (new).
- Docs: README, ROADMAP (step 7 done, steps 5 and 6 corrected), DATA_CONTRACT (desk rule, rule run, AI run, file format),
  `CLAUDE.md` (commands, layout, known rough edges).

## Plan

Written by the implementing session on 2026-12-18, before any code.

1. **Desk rule** (`tools/simulate.ts › react`): a free desk is worked out for the minute of the move instead of once for
   the day. Taken means: a booking that has not ended, or a person who sits there today and has not left for the day
   (present, at lunch, or still to come), or a floor that is closed. Tests first. Existing tests that state the old rule are
   rewritten to the new one, not loosened: "one person per desk" becomes "one person per desk at a time"; "new desks were
   unused that day" becomes "new desks were free at that minute".
2. **What the building knows at a minute** (`src/data/snapshot.ts`, new, pure): from the day's rows and a minute t, per
   office floor: desks, booked (running or still to come), in use now, booked but empty now, used earlier without a
   booking and empty now, free as far as known, no sensor data; plus people moved and without a desk up to t. The rule's
   18:00 step and the AI both read only this, so neither can know more than the other. Test: for all 36 days and 15 times
   the snapshot is the same when everything after t is cut from the rows.
3. **Evening step of the rule** (`src/data/runs.ts`): `eveningActions(snapshot, openFloors)` with `EVENING_MINUTE` 18:00 and
   `EVENING_BUFFER` 10%, using `floorsNeeded`. `src/data/whatIf.ts` also hands out the rows of a recalculated day, so the
   app can work out both steps. New pinned figures in `tools/simulate.test.ts` (table in section 2).
4. **Figures of all days:** `npm run generate` also writes `public/data/run-figures.json` with the figures of "All open" and
   "Fixed rule" for the 36 days. The figures of the AI runs are stored with the recordings and checked by a test that
   replays all of them. So the app adds up numbers for the 36-day view and simulates only the selected day.
5. **Recording format** (`src/data/recordings.ts`, new): types, a strict parser (36 days, 5 runs, 15 answers, known floors,
   reasons within the length limit), an answer's actions as `FloorAction[]`. Every run also stores a short hash of
   everything the AI was shown; the replay test builds the 15 questions again and compares. That is the fingerprint from
   section 4: it fails as soon as a changed simulation would have shown the AI something else.
6. **Operator** (`tools/operator.ts`, new, pure): the question text from a snapshot, the one tool `decide` with `close`,
   `open` and `reason` (both lists empty = leave everything), the checks, and `runDay(ask, …)`, where `ask` is the model or, in
   tests, a scripted stand-in. An answer without the tool counts as refused. The conversation of a day only grows; nothing
   earlier is edited. The instruction is `tools/operator-instruction.md`; its hash is the version in the recordings.
7. **Command** (`tools/operate.ts`, new; `npm run operate`): `--trial` or `--record`. Without `--go` it only prints what it
   would do and what that may cost, and sends nothing. Haiku 5.5, adaptive thinking, effort `medium`, prompt caching, a few days
   at the same time. Before each request it reserves the most that request can cost; at $10 in total it stops. Finished
   runs and the amount spent go to `operate.local/` (already ignored by `*.local`), so it can be stopped and continued.
   `public/ai-runs.json` is written only when all 180 runs are complete.
8. **App, with stand-in recordings** made by a scripted operator on this machine only, never committed, so the work on the
   app does not wait for the real ones:
   - `src/data/runs.ts`, `src/useRuns.ts`: base run `'ai'` with a recording number, "Yours" on a recording, sums, spread and
     the sentence for all days as pure functions with tests.
   - `src/ui/RunComparison.tsx`: AI column, spread, recording 1 to 5, the switch day / all 36 days.
   - `src/ui/AiDecisions.tsx` (new): the decision list.
   - `src/ui/CalculationPanel.tsx`: the new rules, the AI section, "moved" of the rule split into 06:00, arrivals and 18:00.
   - Missing or damaged recordings: no AI column, a short note.
9. **Trial: needs Q's OK and sign-in.** Three runs. Q reads the decisions and the real cost. If the AI misunderstood the
   task, the instruction is corrected and the trial repeated. Then it is frozen and committed.
10. **Recording: needs Q's OK.** 180 runs, replay test, `public/ai-runs.json` committed.
11. **Browser check** (`edge-dev`) of the points under "Done when", 1440 × 900 and 375 × 812, with the real recordings. A
    search in `dist/` for the SDK and for keys.
12. **Docs:** README, ROADMAP, DATA_CONTRACT, `CLAUDE.md`; VIEWER only if something there changes. Spec status
    `implemented`. Commits on this branch, no push. Then the review in this session.

Decided while planning, for Q's OK with this plan: one tool instead of three (6), effort `medium` (7), and the shared
snapshot for rule and AI (2).

Done differently from the plan, or added while building:

- The trial went well, so the instruction was frozen as it was: nothing was changed after the trial (Q, 2026-12-18).
- The app says that the reasons are the AI's own words and that nobody checked the numbers in them.
- The "Yours" line names the time of every step ("kept open from 06:00"), because the rule now has two, and can say "kept
  closed" when a visitor takes back a reopening by the AI.
- "On Monday 20 April the open desks do not hold everybody" is gone from "How this is calculated": with the new desk rule
  no run of the rule leaves anybody without a desk.

Result: 180 runs, none restarted, no refused answer, $1.46 (trial $0.03). Over all days the rule did better in 5 of 5
recordings: 0 people without a desk against 21 to 190, 3,303 floor hours against 3,146 to 3,211, 12,143 moves against 16,699 to
17,312. On single days the AI did better in 103 of 180 runs. 597 of the 721 people without a desk come from answers that closed
floors although fewer desks looked free than people had to move; 29 from closing at lunchtime, when desks looked free whose
users were at lunch; 95 from the first known gap below.

## Done when

Checks Claude can run itself:

- [x] `npm run typecheck`, `npm test` and `npm run build` pass without a key and without network; the pinned Parquet
      checksums still match
- [x] Desk rule: never two people at one desk at the same time; a desk is free after its person left for the day, and not
      during lunch, a running booking or before a later arrival; nothing changes before an action; the same actions give
      the same day
- [x] Rule: the four rows of the table in section 2; the evening step depends only on what is known at 18:00
- [x] No look into the future: for all 36 days and all 15 times, what the AI sees is the same when everything after that
      minute is cut from the day's rows
- [x] Operator with a scripted stand-in for the model: 15 questions a day; wrong answers are refused and change nothing;
      no second answer in the same hour; the limit stops the run before it is passed
- [x] Recordings: 36 days × 5 runs × 15 answers, every answer with a reason; every replay gives exactly the stored
      figures; the fingerprint matches; a damaged or missing file leaves the app without the AI column and without an error
- [x] The figures in the 36-day view equal the sums of the single days
- [x] The built site contains neither the SDK nor a key (search in `dist/`), and makes no request to an AI service
- [x] Browser, Tue 21 Apr: choosing AI closes the recorded floors at the recorded times in 3D and list; the decision list
      follows the clock in the time-lapse; another recording changes figures and list; "Yours" on a recording works and
      Reset brings the recording back; "All 36 days" and back leaves the 3D view alone
- [x] Browser: 375 px wide without sideways scrolling, keyboard use of the switches, no console errors

What Q looks at in the browser:

- [ ] Are the AI's reasons understandable, and do they fit what happens in 3D?
- [ ] Is the answer over all 36 days clear and fair?
- [ ] Phone size

## Boundaries

- Any paid call needs Q's OK right before it. The key is never asked for in chat, printed or committed (rule 4).
- The AI gets only simulated data from this repository; nothing about Q, nothing from a workplace (rule 1).
- The "simulated data" notice and the attribution stay visible (rule 2).
- No new occupancy values. The rule's 18:00 and 10% are settings of the rule, like `FLOOR_BUFFER` (rule 7).
- `public/edge.glb` and `public/manifest.json` are not touched (rule 5). No push or pull request before Q says so (rule 6).
- Nothing about energy or cost savings before step 9.

## Known gaps

- A desk that somebody without a booking will use later that day stays reserved from the start, as in step 5. So closing a
  floor in the morning can send people home although a desk still looks free. The AI sees it as free, because the building
  could not know better; it is told that some free-looking desks will be taken.
- The drawn day already turns away 21 people without a booking on 7 April, 19 and 26 May. As before, "without a desk" does
  not count them, and it is the same in every run.

## Open questions

None. Calls made by Claude, for Q to correct:

- The model's name ("Claude Haiku 5.5") and the month of recording are shown in the app.
- Trial days: Mon 20, Tue 21 and Fri 24 April.
- The 36-day view leaves out "Fullest half hour" instead of showing dashes.
- "Yours" can be built on an AI recording; neither the recording nor the rule's 18:00 step reacts to it.
- The winner sentence follows the goal's order strictly: one person without a desk weighs more than any number of hours.
  The sentence always names the numbers, so a reader can disagree.

## Review notes

Review on 2026-12-18 of commit b88aace: three agents that saw only the spec and the diff (spec, rules and docs; bug hunt;
texts and use), then a fourth that tried to refute every finding. Confirmed along the way: all published figures recompute,
nothing from the future reaches the rule or the AI, and the desk rule held on about 2,100 random days.

Must fix, confirmed, fixed:

1. `tools/operate.ts` kept finished runs only by the instruction's hash. After a change to the simulation `--record` would
   have sent nothing and published the old runs again, with today's date. It now replays the kept runs first, sets those
   aside that no longer fit, and keeps date and restarts per run.
2. The picked AI recording jumped back to the one stored with "Yours", even when "Yours" was built on the rule or on all
   open (`src/data/runs.ts`, found by two agents). New tests.
3. README and this spec blamed all 124 people on desks reserved for later walk-ins. It is 95; the other 29 come from closing
   at lunchtime, the AI's mistake (found by two agents).
4. With the AI shown, the decision list pushed the floor section, the Close button and a clicked desk out of the side
   panel. The list now has a limited height next to the 3D view and keeps the marked decision in sight; a floor or desk
   that is opened scrolls into view.
5. The floor list said "stays open" for floors the rule or the AI closes later in the day. Now "needed by the morning plan".
6. "The table shows the first one" in "How this is calculated" was wrong once another recording is picked.
7. Not rated must fix by the agents, fixed because a test may not be weakened: the pinned count of the fullest half hour on
   21 April had been dropped from `tools/simulate.test.ts`; it is back with the new value (1,312 of 1,358).

Refuted: the table being too wide for the side panel with four columns (measured on all 36 days: no scrollbar, it only
runs a little into the padding); the spread being unexplained (it is explained in "How this is calculated", though not next to
the table).

Optional, fixed afterwards because Q asked for it:

- The decision list did not name the day, which misleads under "All 36 days". Its heading now does.
- The 36-day sentence did not say which figure decided, and the app did not mention that the AI did better in 103 of 180
  single-day runs. Both are there now (`dayByDay` in `src/data/allDays.ts`, with tests), and "How this is calculated" explains
  the sums and how the winner is decided.
- "The rule uses only the bookings" under "Floors needed" was about the morning plan only. Now "This plan uses …".
- A missing comma in the "Data layer" row of the README.

Optional, left for Q:

- There is no "Yours" line or Reset in the view over all days.
- Clicking a decision's time does not pause the time-lapse.
- The AI's words "walk-ins" and "looks-free desks" are not explained. Grey on the highlight is 4.43:1 (guideline 4.5:1).
- The app waits for `ai-runs.json` before it shows anything; `loadRunFiles` has no test of its own.
- The spending limit does not count retries inside the API client or requests under way when stopped with Ctrl+C (fractions
  of a cent). No test covers that `operate.ts` uses the limit, and none names the rule "a desk is free once its person has moved
  away" directly (the replay test fails without it).

Not checked: a real phone, a real screen reader. The fixes were tested by the session that made them, not reviewed again by
the agents.
