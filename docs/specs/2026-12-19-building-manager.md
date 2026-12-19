# The AI as building manager: concept and first trial

Status: draft · Date: 2026-12-19 · Branch: `feat/building-manager`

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

- In: a page of its own, `trial/index.html`, a simple drawing of two identical buildings side by side, one button "The cooling breaks down", time
  that runs by itself, people as dots, one number per building, the manager's sentences, the result.
- Out: an AI, a server, costs, the 3D model, further events, sound, phone layout, any change to the app. No smoke, no lifts, nobody leaves.

The page is thrown away afterwards; only what we learn from it stays. It is not linked, not in the production build and not published.

**What it compares:** the same building when *somebody reacts* and when *nobody reacts*. Both have a thermostat and automatic blinds. This shows what
a decision does; it is no proof that an AI is better than rules, and the page does not claim it. What acts is a written procedure, so the page
says "Scripted, no AI yet".

**Why this event:** it is hot, the cooling breaks down, everybody has been there. It is sudden, so a button fits. A heat wave alone makes
little difference, because both buildings cope with it.

## The scene

```
A hot day. Two identical buildings.                      Simulated · scripted, no AI yet

   Somebody reacts                        Nobody reacts
   ┌──────────────┐                       ┌──────────────┐
   │ · ·  · · · · │                       │ · ·  · · · · │
   │ ·· ·   · ··  │   13 floors, every    │ ·· ·   · ··  │
   │  · · ·· · ·  │   dot is 5 people     │  · · ·· · ·  │
   └──────────────┘                       └──────────────┘
   Too hot now: 340 of 930                Too hot now: 930 of 930

   11:20  33° outside      [ The cooling breaks down ]
```

1. 08:00: people come in. Nothing happens for five seconds; the button pulses.
2. The press: the cooling unit on both roofs goes dark with a big "half of the cooling is gone".
3. Left, the manager acts one step at a time, each with a sentence and the reason: blinds down on all sides ("the sun heats more than the
   people do"), less outside air ("it is warmer outside than inside"), lights to 60% ("every lamp is a small heater"), nothing for empty wings.
4. The clock goes on. Right, the dots turn red and shake floor by floor; left much later and fewer.
5. 19:00: "People spent 2,310 hours in the heat here and 4,170 there. Four decisions made the difference." Buttons: "Again" and "What if the
   manager opened the windows instead?", which shows the wrong reaction.

A dot only turns red when the calculated temperature of its wing is above 26°.

## The model

Not the one of the app: a small calculation of its own in five-minute steps, because here both buildings share one cooling unit each and
the air must react within an hour. Differences to `src/data/climate.ts`, all assumptions: 15 instead of 45 Wh per m² and degree (air and what it
warms quickly, not the concrete), 25 W per m² of cooling for the whole building instead of 35 per wing, bigger windows. People as on Tuesday
19 May; a clear day from 18° to 32°. If all wings together want more than there is, each gets the same share of its wish. The way back to 23° counts as
electricity. The button works once.

From a throwaway calculation (hours above 26° at a desk, added up over all people; electricity of the day):

| The cooling halves at | Nobody reacts | Somebody reacts | Wrong: more fresh air |
|---|---|---|---|
| 08:00 | 4,379 h · 5,775 kWh | 2,125 h · 4,462 kWh | 4,464 h · 6,058 kWh |
| 10:00 | 4,172 h · 5,791 kWh | 2,310 h · 4,679 kWh | 4,291 h · 6,043 kWh |
| 12:00 | 2,827 h · 5,883 kWh | 1,436 h · 4,973 kWh | 3,095 h · 6,105 kWh |
| 14:00 | 1,221 h · 5,976 kWh | 481 h · 5,263 kWh | 1,488 h · 6,162 kWh |

Broken at 10:00, at 14:00 it is too hot for 338 of 931 people on the left and for all 931 on the right. Without the failure nobody is too hot. So the
button works at any time from 08:00 to 14:00. Reacting does not save everybody, and that is right: half of the cooling is gone.

## Files

`trial/` (new): `index.html`, `trial.ts` (drawing and clock), `model.ts` (calculation), `model.test.ts`, `people.json` (people per wing and half hour, from the
simulation). Nothing else changes.

## Plan

Filled in before any code is written, approved by Q.

## Done when

Checks Claude can run itself:

- [ ] `npm run typecheck`, `npm test` and `npm run build` pass; the production build contains nothing of `trial/`; the app is unchanged
- [ ] The table above, as a test; both buildings get the same people and weather; every red dot sits in a wing above 26°
- [ ] The press shows the failure at once and the first decision within five seconds

What decides whether it goes on:

- [ ] **Q understands it without an explanation.**
- [ ] Five people who do not know the project, without help. After 30 seconds: "What happened, whom did it hit, what did the manager do?" After two
      minutes: "Which building did better, and why?" At least four of five answer all of it. Does anybody press "Again" without being asked?

## Boundaries

- No paid call, no key, no server function. Rules 1 to 7 of `CLAUDE.md` hold; everything is simulated and says so.
- Nothing scripted is ever called an AI.

## Open questions

For Q, not needed for the trial: whether the AI may answer live later, with which monthly limit; whether the 36-day study moves to a second page.

## Review notes

Checked by Codex (GPT-6.3-Astra, reasoning high, read-only) on 2026-12-19, first with Q's goal alone, then with the first draft and the code. It
recommended to change the concept and to build a much smaller trial. Taken in: one event instead of two, a drawing instead of the 3D model, reasons
and a wrong alternative, people counted fairly, the same chances for the fixed rules, the way back to 23° in the electricity, exact rules and
figures, limits for the live AI, the question after 30 seconds. Different from its advice: the cooling fails instead of a heat wave, because the
calculation shows that a heat wave alone makes little difference.
