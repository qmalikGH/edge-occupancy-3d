# The AI as building manager: concept and first trial

Status: part B built and finished (2D trial, code removed again, see commit 5da32bd), part A goes on in `2026-12-19-cooling-breakdown-3d.md` · Date: 2026-12-19 · Branch: `feat/building-manager`

> A new direction after step 9. Part A is the concept, for Q to decide. Part B is the only thing this spec builds: one scene, to find out
> whether people understand it. Everything after that gets its own spec.

## Goal

A visitor who knows nothing presses one button, sees within seconds what it does to the people in the building, sees what the building
manager does about it, and can say afterwards whether that was good.

## Why

Q tried the finished app on 2026-12-19 and did not understand it: what the AI does, what one can do, how to tell good from bad; the disturbances
are few, fixed in time and unlikely ("in my office a floor never failed"); changing colours is not enough. An independent look by Codex
and by two agents came to the same result. The reasons lie in the concept, not only in the panel:

- The AI has one lever (close or open a floor) that nobody connects with a building manager.
- Its goal (no one without a desk, then few floor hours, then few moves) is in small print in the view over all days.
- The visitor can pick one of four events, but not the moment, because the runs are recorded. And after picking, the building looks the same.

# Part A: the concept

**In one sentence:** "The AI looks after this office building. Make its life difficult."

- **Time runs by itself.** A working day from 07:00 to 19:00 takes about 90 seconds. No slider in the main view.
- **The visitor throws events at the building,** at any moment, also several: heat wave, half of the cooling fails, electricity gets
  expensive, train strike, 150 guests, and one for fun (a meteorite takes out a floor).
- **The AI has the levers people know:** cooling per floor, fresh air, blinds, light, and which floors are open.
- **Two numbers say how it is going:** *People too hot now* ("340 of 930") and the electricity of the day. Over the day the first adds up to
  hours in the heat. Everybody who was to be in the building counts, also who left because of the heat; otherwise sending people home would
  look like success. Light and fresh air have lower limits nobody may go below.
- **The same building without AI next to it,** with the same people, weather and events, run by fixed rules that are told about the event,
  too, and have the same levers. An opponent that may not react proves nothing.
- **The AI says what it does and why** in one sentence, and what would have been worse: "It is 33° outside, so I let in less air. Opening up
  would make it hotter."
- **At 19:00 the result:** fewer hours in the heat wins; if they are equal, less electricity wins. The rule is shown before the start. Bringing the
  building back to its temperature counts as electricity, so nobody wins by leaving the cooling to the night.

**What has to change for it:**

| Today | Then |
|---|---|
| Recorded runs, no key in the project | The AI answers while the visitor watches, through a small server function on Vercel that keeps the key |
| "Never live" in the texts | "AI decisions made live, in a simulated building" where that is true, "recorded" where it is not |
| No running costs | So far one answer cost about $0.00055 (10,260 answers, $5.64). With about 10 answers per visit, 1,000 visits are about $6, more with longer questions. A fixed monthly limit at the provider, not only in our code |
| Comparison over 36 days on the first screen | Moves to a second page, "The long study", unchanged |

**Protection, if it goes live:** the browser sends only the state as numbers and the ids of events, never free text; the function checks them and
writes the question itself. A hard limit at the provider, a limit per visitor and for all together, a longest answer, no repeated tries without
end. When the money is used up or no valid answer comes in time, the building goes on with the fixed rules and says so; such a run counts for
nobody. No personal data goes to the AI; the privacy page has to say what happens with IP addresses and logs. All of this gets its own spec.

**What stays:** the 3D model, the simulated people, the weather, most of the climate model, and the calculation in the browser.

**The open risk:** we do not know yet whether the AI does better than fixed rules here either. If it does not, the page shows it.

## Order

1. **Trial (part B):** one event, a simple drawing, no AI. Question: do people understand decision and consequence?
2. **Can the AI do it?** The same scene with Claude on Q's computer against fixed rules that may react, too; about 50 answers, well under $1.
   Needs Q's OK.
3. **Into the 3D building,** with more events and people as dots.
4. **Live on the website,** with key, limits and privacy text. Needs Q's decision.

After 1 and after 2 Q can stop, and little is lost.

# Part B: the trial

## Scope

- In: a page of its own, `trial/index.html`, a simple drawing of two identical buildings side by side, one button "Break 2 of 5 cooling units", time
  that runs by itself, people as small figures, one number per building, the manager's sentences, the result.
- Out: an AI, a server, costs, the 3D model, further events, sound, phone layout, any change to the app. No smoke, no lifts, nobody leaves.

The page is thrown away afterwards; only what we learn from it stays. It is not linked, not in the production build and not published.

**What it compares:** the same building when *somebody reacts* and when *nobody reacts*. Both have a thermostat and automatic blinds. This shows what
a decision does; it is no proof that an AI is better than rules, and the page does not claim it. What acts is a written procedure, so the page
says "Scripted, no AI yet".

**Why this event:** it is hot, the cooling breaks down, everybody has been there. It is sudden, so a button fits. A heat wave alone makes
little difference, because both buildings cope with it.

## The scene

```
A hot day. Two identical office buildings.               Simulated · scripted, no AI yet
16:00  ☀ 32° outside   [ 2 of 5 cooling units have stopped ]

   Here somebody reacts   Too hot for 235 of 1,120      Here nobody reacts   Too hot for 1,120 of 1,120
   [cooling units]                                      [cooling units]
   [13 floors, people]  [thermometer, average]          [13 floors, people]  [thermometer, average]
   10:10 "Blinds down everywhere, before ..."           10:05 Nobody does anything.
   10:20 "Half as much air from outside."
   10:30 "Lights down to 60%."
```

1. It is 10:00, everybody is at work, all is well. The button works at once.
2. The press: two of the five cooling units on both roofs stop.
3. Left, the manager acts one step at a time (5, 15 and 25 minutes after the failure; the clock runs slowly meanwhile), each with the time, a
   sentence and the reason: blinds down on all sides, half as much air from outside because it is warmer out there, lights to 60%.
4. The clock goes on. Right, the thermometer climbs over the red line and the people turn red and wave their arms; left later and fewer.
5. 16:00: "Reacting spared people 94% of the heat", with two bars. Buttons: "What if somebody had opened the windows instead?", which shows
   the wrong reaction for the same failure and then all three bars, and "Again from the start".

A figure stands for up to ten people. It only turns red when the calculated temperature of its wing is above 26°. Who does not press sees the failure at
12:00 anyway. Drawing, counter and sentences fit on a small laptop (about 590 px of page height) without scrolling.

## The model

Not the one of the app: a small calculation of its own in five-minute steps, because here the whole building shares its cooling units and
the air must react within an hour. The main differences to `src/data/climate.ts`, all assumptions: 15 instead of 45 Wh per m² and degree (air and what it
warms quickly, not the concrete), 28 W per m² of cooling for the whole building and at most 45 per wing instead of 35 per wing, 4 instead of 6 units of
cooling per unit of electricity, bigger windows, automatic blinds, light per wing. People as on Tuesday 19 May until 10:00; from then on everybody stays at
their desk. A clear day from 18° to 32°. If all wings together want more than there is, each gets the same share of its wish. The way back to 23° counts as
electricity. The button works once.

Hours above 26° at a desk until 16:00, when the scene ends, added up over all people, and the electricity until then:

| Two units stop at | Nobody reacts | Somebody reacts | Wrong: windows open |
|---|---|---|---|
| 10:00 | 3,358 h · 4,455 kWh | 191 h · 3,769 kWh | 3,739 h · 4,522 kWh |
| 11:00 | 2,856 h · 4,470 kWh | 261 h · 3,898 kWh | 3,337 h · 4,538 kWh |
| 12:00 | 1,838 h · 4,492 kWh | 238 h · 4,045 kWh | 2,396 h · 4,559 kWh |

Each of the three decisions matters: without any one of them there are more hours in the heat (a test).

**Chosen so that the scene can be read.** That is fine for the question of this trial and would not be for the question whether an AI is good:

- Two of five units instead of half of the cooling: with half of it gone, both buildings were equally red from 16:00 on.
- The scene ends at 16:00 and everybody stays at their desk. With the real day until 17:00 the number of people fell without a reason one could see,
  and the last picture showed two mostly red buildings next to "78% less heat".
- The failure comes at 12:00 at the latest. From 12:45 on the automatic blinds are down on all sides, and the manager's first decision would change
  nothing. The page says that both buildings have them.
- A fourth decision, "no cooling for empty rooms", was taken out: no room is empty.

## Files

`trial/` (new): `index.html`, `trial.ts` (drawing and clock), `model.ts` (calculation), `model.test.ts`, `people.json` (people per wing and half hour, from the
simulation). Nothing else changes, except that `tsconfig.json` checks the folder, too.

## Plan

Built as described after Q's OK on 2026-12-19: calculation with test, page, look at it in the browser, check by Codex, commit.

## Done when

Checks Claude can run itself:

- [x] `npm run typecheck`, `npm test` and `npm run build` pass; the production build contains nothing of `trial/`; the app is unchanged
- [x] The table above, as a test; both buildings get the same people and weather; every red figure stands in a wing above 26°
- [x] The press shows the failure at once and the first decision within five seconds

What decides whether it goes on:

- [x] **Q understands it without an explanation** (2026-12-19; he wants it in the 3D building).
- [ ] Five people who do not know the project, without help. After 30 seconds: "What happened, whom did it hit, what did the manager do?" After two
      minutes: "Which building did better, and why?" At least four of five answer all of it. Does anybody press "Again" without being asked?

## Boundaries

- No paid call, no key, no server function. Rules 1 to 7 of `CLAUDE.md` hold; everything is simulated and says so. One exception, because the
  trial is thrown away: its invented numbers stand in `trial/model.ts` and not in `tools/assumptions.ts`.
- Nothing scripted is ever called an AI.

## Open questions

For Q, not needed for the trial: whether the AI may answer live later, with which monthly limit; whether the 36-day study moves to a second page.

## Review notes

Checked by Codex (GPT-6.3-Astra, reasoning high, read-only) on 2026-12-19, first with Q's goal alone, then with the first draft and the code. It
recommended to change the concept and to build a much smaller trial. Taken in: one event instead of two, a drawing instead of the 3D model, reasons
and a wrong alternative, people counted fairly, the same chances for the fixed rules, the way back to 23° in the electricity, exact rules and
figures, limits for the live AI, the question after 30 seconds. Different from its advice: the cooling fails instead of a heat wave, because the
calculation shows that a heat wave alone makes little difference.

The built page was checked by Codex (GPT-6.3-Astra, reasoning high, read-only) and by three agents with one sceptic each. Taken in: figures and counter
now use the same temperatures, no decision shows before it is made, the fourth decision, the blinds, the last picture, the falling number of people,
the sentences above the fold, "average" and 26° on the thermometer. Two agents who saw nothing but five pictures could say what happened, whom it
hit, what was done and which building did better; that is a hint and does not replace the five people below "Done when".
