# The start page: you decide what happens when the cooling fails

Status: implemented (approved by Q on 2026-12-24: look A, design worked out with the impeccable skill) · Date: 2026-12-24 · Branch: `claude/sleepy-archimedes-2e4a1l`

## Goal

A visitor understands within 30 seconds, on a phone as on a laptop: two cooling units have failed, people are going to be too hot, and what one does about
it changes how many. They switch measures on and off themselves and see the building and the numbers answer at once. The page looks like one composed
picture, not a form around a 3D view.

## Why

Q: the story is badly explained and presented, and the graphics around the 3D model look cheap. Looked at on 2026-12-24 (laptop, phone, and a test reader
without knowledge of the project who got 14 screenshots):

- On a phone only one building shows without scrolling. At 14:00 it reads "too hot for 0"; the comparison, which is the point, is lost.
- The measures cannot be seen. After all three the two buildings differ by a shade of brown; the reader noticed only the orange air streaks, which look like
  flames and are there before anything has happened.
- The end result covers both buildings and cannot be closed. The reader did not understand who the "building manager" is.
- White cards with grey borders, three button styles, a browser menu, symbol characters as cooling units, large empty areas under the buildings.

## Scope

- In:
  - **One building, large,** instead of two halves. The comparison is in the numbers and the curve: "with your choice" against "if nobody reacts".
  - **The failure has happened** (10:00, 2 of 5 units; measures take effect at 10:05). No button to press and nothing to wait for.
  - **First view:** the headline "Two cooling units just failed. What would you do?" is there at once. The clock runs from 10:00 to 14:00 in about three
    seconds, the floors turn warm, and it rests there: the building shows 14:00 if nobody reacts.
  - **Four switches:** blinds down, less warm air from outside, lights dimmed, windows open. Each with its reason in one line (the sentences of today's page,
    shortened). "Less air" and "windows open" exclude each other: switching one on switches the other off. Any change recalculates the day and keeps the time.
  - **Numbers:** people too hot at the time shown, with the choice and if nobody reacts; one line below: how much less (or more) time in rooms above 26° over the
    whole day. Until the first switch only the number of "nobody reacts" shows.
  - **The curve** of people too hot from 10:00 to 16:00, both cases, is also the time control. A play button runs the day again; "Reset" switches all off.
  - **Nobody taps:** 8 seconds after the first view, blinds, air and lights switch on one after the other, marked "One possible answer". Any tap or key stops it
    and leaves the switches as they are. Once only; not with "reduced motion".
  - **Look:** an architecture model on a calm, pale ground that runs to the edges of the window; no cards around it. The surroundings (roads, rails, trees,
    neighbours) are not shown, the solar panels are toned down. **Temperature is the only strong colour:** floors go from pale through straw to orange and red;
    above 26° they carry stripes as well, so that it can be told without colour. A legend says so. Air streaks are removed. A self-hosted typeface.
    Sketch of the direction (laptop and phone, real 3D picture and real numbers, controls not working): `2026-12-24-start-page-you-decide.webp`.
  - **Phone:** headline, numbers, building and the four switches (two by two) on one screen.
  - Kept: a click or tap on a floor flies there, a click on a desk goes closer, keyboard (turn, floor up and down, back), the closed building opening at the
    start, the still picture without 3D graphics, the slide show on slow computers, "Simulated" in the header, the attribution and legal links in the footer.
  - Removed: the second building, the red button, the timed sentences, the result window, the thermometers and cooling symbols, the menu "Look inside",
    "Follow the story", the trip to the roof.
  - **Link preview** of the start page: title "Two cooling units fail. What would you do?" and a new picture.
  - **Second page (`explore.html`), one sentence in its header:** "An AI model ran this building for 36 simulated days, choosing which floors to open. A simple
    fixed rule did better in 5 of 5 recordings." Built from the recordings and figures, never typed in; says it just as openly if the AI did better or it is a tie.
- Out (explicitly not part of this change):
  - Any other change of the second page. An AI on the start page. Sound, German, other events than the cooling failure.
  - The calculation (`src/scene/model.ts`) and its numbers in `tools/assumptions.ts`, the simulation, the AI recordings, `edge.glb`, `manifest.json`.

## What the calculation says

Failure at 10:00, chosen measures from 10:05; people too hot, of 1,120. Computed with today's `model.day` on 2026-12-24 (for orientation; the page computes
them):

| Switched on | at 14:00 | at 16:00 | time above 26° against nothing |
|---|---|---|---|
| nothing | 1,095 | 1,120 | |
| blinds | 451 | 1,120 | 37% less |
| lights | 657 | 1,095 | 29% less |
| less air | 753 | 1,095 | 25% less |
| all three | 0 | 235 | 95% less |
| windows | 1,120 | 1,120 | 11% more |

One measure buys time, all three hold almost to the end of the day. The page must not hide that with a single measure everybody is hot by 16:00: the curve
shows it.

## Files and interfaces

- `index.html`, `src/scene/scene.css`, `src/scene/page.ts`: written anew.
- `src/scene/choices.ts` (new, pure) replaces `story.ts` and its test: which switches are on, the exclusion, the `Procedure` for `model.day`, the clock of the
  first view, the replay and the demonstration.
- `src/scene/SceneView.ts`, `FarFloor.ts`, `NearFloor.ts`, `ground.ts`: one building instead of two, continuous temperature colour with stripes, surroundings
  hidden by node name (nothing changes in `edge.glb`). `air.ts` and its test go if nothing else uses them.
- `src/scene/assets/still-*.webp`: one new still (14:00, nobody reacts). Without 3D graphics switches, numbers and curve work; a line says what the picture shows.
- `public/og-start.jpg`: new screenshot.
- `src/ui/format.ts` (pure function for the sentence, with a test), `src/App.tsx`, `src/styles.css`: the sentence on the second page.
- `package.json`: a self-hosted variable font (`@fontsource-variable/archivo`, OFL-1.1, about 35 kB); nothing is loaded from another server. `ATTRIBUTION.md`.
- `README.md`, `docs/ROADMAP.md`, `docs/VIEWER.md`, `CLAUDE.md` (layout lines for `src/scene/`).

## Plan

Q approved on 2026-12-24 and asked to go straight on, with the design checked against the impeccable skill.

**Design direction.** *Thesis:* one model of the building on which only heat has colour; no dashboard, no cards around a 3D view. *Own world:* a pale, cool ground
that runs to the edges, the model almost white, near-black type (Archivo), one ramp from pale over straw to orange and red, striped above
26°, drawing-like labels with leader lines, thin rules instead of boxes, switches as a short schedule of measures with drawn symbols. *Story:* two units fail,
heat spreads, you switch, the building answers. *First view:* headline and measures on the left, the building large on the right, a sentence with the number
above it, the curve of the day below. *One authored motion:* the day running to 14:00 while the floors warm up.

1. `choices.ts` with tests: switches, exclusion, procedure, the clock of first view, replay and demonstration.
2. 3D: one building instead of two (`SceneView`, `FarFloor`, `NearFloor`), surroundings hidden, pale materials, floors coloured by temperature (`ground.ts`),
   air bands removed, a label at the failed units.
3. Page: `index.html`, `scene.css`, `page.ts`, the curve with its time control, typeface.
4. Still picture, link preview, the sentence on the second page.
5. Look at it at all sizes, compare with "Done when", design and code review, documents.

## Done when

Checks Claude can run itself, each with a pass/fail result:

- [x] `npm run typecheck`, `npm test` and `npm run build` pass
- [x] At 1440 × 900, 1280 × 590 and 390 × 664: header, headline, numbers, the whole building and all four switches are on screen without scrolling, and no text
      lies on the building (screenshots)
- [ ] On a desktop the headline is there with the first paint and the view rests at 14:00 at most 6 s after the building has loaded
- [x] Each switch alone changes the colour of floors and the numbers, visibly in a screenshot; the numbers equal `model.day` for every allowed combination (test)
- [x] Adding a good measure never gives more time above 26°, opening the windows never less (test); windows and less air cannot both be on (test)
- [ ] A tap on a switch shows in picture and numbers within 0.5 s (desktop graphics)
- [x] The demonstration starts after 8 s without input, stops at the first tap or key, and does not run with "reduced motion"
- [x] A floor above 26° can be told from one below in a grey version of the screenshot
- [x] Every control works with the keyboard and has a visible focus; nothing opens over the page
- [x] Without WebGL switches, numbers and curve work and the still picture shows
- [x] First visit, all files as transferred: at most 5 MB
- [x] The sentence on `explore.html` follows from the data (test with AI better, rule better, tie); with no recordings it is absent; otherwise the page looks
      as before (screenshots before and after)

What Q looks at in the browser:

- [ ] Laptop and a real phone: does it look good enough to link in an application?
- [ ] Five people who do not know the project can say after 30 seconds what happened, what they did and what it changed; at least four of five

## Boundaries

Hard rules of `CLAUDE.md`, above all: "Simulated" stays in the header and the attribution in the footer; no logos or wording that links to the owner or
tenants; all numbers come from the seeded simulation; `public/edge.glb` and `public/manifest.json` are not edited. What acts here is the visitor and a written
calculation: the word AI is not used for anything on the start page except to say that there is none. No paid call.

## Open questions

- Look: the pale architecture model of the sketch (proposed), or a dark page with a blue-to-red heat picture (shown to Q as well)?
- The title of the link preview above.
- Later, its own spec and its own money question: the AI takes the visitor's place on this page.

## Where the build differs, and what was not measured

- The four switches are a schedule with thin rules, not the white cards of the sketch.
- The demonstration's mark "One possible answer" has no room of its own on a phone; there the line under the numbers says it.
- The second page's link back read "← The two buildings"; it now reads "← The cooling failure". Not in this spec, but the old words had become false.
- Not measured, because this machine draws 3D in software: the 6 s to rest at 14:00 and the 0.5 s to answer a tap (the page sets numbers and colours in
  the same frame as the tap; the intro takes 4.5 s after the building has loaded, by the clock). Not tried: a real phone, a laptop without a graphics card.

## Review notes

2026-12-24, on commit e0bc0d3: three agents that saw only the spec and the diff (spec and rules, bug hunt, texts and use), then one more that tried
to refute each finding. 16 findings and one the refuter added: 15 confirmed, 2 refuted. Typecheck, tests and build were green before and after.

Fixed (wrong behaviour or a "Done when" item not met):

- A tap or key while the clock still ran was forgotten, and the demonstration came all the same (`choices.ts`).
- 3D lost while the building loaded: the finished load replaced the fallback's message and put a second label on the still picture (`page.ts`).
- Without 3D the demonstration never ran (`page.ts`; added by the refuter).
- Without 3D "The building shows …" followed the slider although the picture stays at 14:00.
- Phones: the keyboard focus on the switches was cut off by the frame; nothing said what the stripes mean.
- Tablets: the first switch moved the switches down by 21 to 44 px.
- `explore.html` between 861 and 1000 px: the notice had moved to a row of its own. Marked optional by its reviewer, fixed because the spec says the
  page otherwise looks as before.

Left, optional:

- In short windows from 761 px wide (853 × 533, a phone held sideways) the building is small or below the fold.
- After "Reset" and "Whole building" the keyboard focus falls back to the page.
- Screen readers hear the line under the numbers, not the numbers themselves, and on desktop not "One possible answer".
- The sentence on `explore.html` does not say that "better" means fewer people without a desk (the AI needs fewer open floor hours and less
  electricity). Its wording is this spec's; changing it is Q's call.
- On a phone the word "people" and the building's name are missing from the first screen.
- The track of a switch that is off has 1.7:1 contrast. With reduced motion "Play the day" jumps to 16:00, on purpose.
- A comment in `kit.ts` still speaks of two halves.

Refuted:

- "The first tap after the demonstration turns Blinds off": it is visibly on, and the spec says the demonstration leaves the switches as they are.
- "No test says it is warmer outside than in": `model.test.ts` does, for the minutes of the decision; the refuter checked all combinations.
