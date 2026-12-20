# The cooling breaks down, in the 3D building

Status: approved by Q on 2026-12-19; steps 1 to 3 built · Date: 2026-12-19 · Branch: `feat/building-manager`

> The second part of the direction in `2026-12-19-building-manager.md`. The trial there showed the scene in 2D; Q understood it and wants it
> in the 3D building, in good quality. The AI is still not part of it: what acts is a written procedure, and the page says so.

## Goal

A visitor sees two copies of the 3D building next to each other, full of small people at their desks. One press stops two of the five cooling
units. Left, the building manager acts: blinds come down, less hot air comes in, the lights dim. Right, nobody does anything, and floor by floor
the people turn red. It should look good enough to be worth a link in an application.

## Why

Q: "I did not build the campus for nothing", and "how does the quality get good?" The model has the building, the surroundings, sun, shadows and
glow. What it lacks is life and material: desks are coloured blocks, there are no people, no blinds, no moving parts and no textures.

## What was tried out first (2026-12-19, throwaway)

| Question | Result |
|---|---|
| Can Claude run the model scripts without Q opening Blender? | Yes: Blender 5.2 in the background, in a copy of `model/`, in seconds. The catalogue comes out identical; `edge.glb` differs only in the triangle order of one step |
| How does one see people on all floors at once? | Not from the street, and not by only opening the glass front: from the north 20% to 28% of the 1,120 people show. **With the floors pulled apart and the ceilings off it is 69% (4 m) to 79% (7 m)** (calculated on the model) |
| How big is a person then? | With two buildings side by side about 4 × 10 pixels at 1440 × 900, 2 × 6 at 1280 × 590. Colour can be read at that size, a gesture cannot |
| Precomputed soft light | Works seen from above: about 1.4 s and 33 kB (1024 px) for a floor |
| Two buildings with 2,240 figures | 4 to 7 ms a frame on a desktop RTX 4070 SUPER. Without a graphics card about 0.8 s at the lowest settings, so there it can only be a slide show |
| Do the trial's people fit the model? | Yes: 1,120 people = the office desks in use in the half hour from 10:00 on Tuesday 19 May 2026, at 1,596 desks in 36 wings |

## Decisions

1. **Blender for the things, three.js for the scene.** No game engine: the app already has one that runs in every browser, and calculation, page and
   data stay as they are.
2. **First rough, then beautiful.** As games are made: the whole scene with simple shapes first, because only that shows whether one understands it.
   Work on the look starts when the scene works.
3. **The building opens.** It starts as the closed campus model. At the start the floors glide apart a little, the ceilings go, and one looks at the people
   from the north. The roof stays on top with the cooling units.
4. **The room carries the message, the figures make it alive.** Above 26° the floor of a wing turns red, as in the 2D trial, with a mark that also works
   without colour. The people on it turn red, too; that they fan themselves is for the close view.
5. **Two halves of the window, one camera.** Both buildings turn together around their own axis and cannot hide each other. On a narrow screen they
   stand one above the other.
6. **`edge.glb` and `manifest.json` stay untouched.** New things come from a new script in `model/Skripte/`.
7. **A page of its own,** `scene.html`, until Q says it is better than today's start page. It is not in the production build, and neither are its files: they lie
   outside `public/`, which is always published as a whole.
8. **The style is a lively architecture model,** not photorealism: rounded shapes, few calm colours, wood, carpet and concrete, soft light. Figures without
   faces, names or any likeness.

## Three steps, with two stops

### Step 1: the whole scene, rough

Today's building twice, people as simple shapes at their real desks, the trial's calculation, clock, sentences and result. Plain planes for blinds, simple bands for
air, boxes for cooling units. Nothing from Blender yet.

**Stop 1. Q looks at it and decides:** does one understand it in 3D, and is the view right? If he likes, five people who do not know the project look at it,
with the questions of the concept. It also runs once on a laptop without a graphics card. This is the place to stop if 3D makes the story harder to
understand than 2D. Here Q also decides whether the AI's own test (under $1) comes next or later.

### Step 2: one floor in full quality

Level 7 with its 98 people as it will look in the end, in both halves and with the whole story running: desks with screens, chairs, people who type and move a
little, wood and carpet, contact shadows, low lamps, blinds with slats.

**Stop 2. Q decides:** is this good enough to be worth doing for all floors?

### Step 3: everything in this quality

All 13 office floors, cooling units on the roof, the camera, phones, slow computers, a still picture without WebGL. Then Q decides what becomes of the page.

## The scene

```
A hot day. Two identical office buildings.                     Simulated · scripted, no AI yet
10:00  ☀ 25° outside    [ Break 2 of 5 cooling units ]    [ Pause ]

  The building manager reacts             Nobody reacts
  Too hot for 0 of 1,120 people           Too hot for 0 of 1,120 people
  Cooling ✣ ✣ ✣ ✣ ✣   [thermometer]       Cooling ✣ ✣ ✣ ✣ ✣   [thermometer]
  [3D building, floors apart]             [3D building, floors apart]
  10:10 "Blinds down everywhere, ..."     10:05 Nobody does anything. ...
```

1. **10:00.** People at work, all is well. The button works at once; who does not press sees the failure at 12:00.
2. **The failure.** The camera goes to the roof once: two of five units stop. On the page two of five symbols stay crossed out until the end.
3. **Three decisions,** 5, 15 and 25 minutes after the failure, each with time, sentence and reason, and each with a picture one can see by day:
   - *Blinds:* they come down on the west side. On the other sides they are already down in both buildings, and from 12:45 on the automatic ones are down in
     the west on the right, too. The page says so, as in the trial.
   - *Less air:* calm orange bands with fine streamlines cross the facade, one per storey: three storeys for half of the air, six for the usual amount, nine with open
     windows; marked "Hot air coming in" and "Half as much hot air". (At stop 1 Q asked what the first version, large arrows beside the building, meant, and
     found the second, red streaks, ugly. The third was chosen from three looks with advice from Codex.)
   - *Light to 60%:* the rooms change to a clearly darker colour, as in the trial. Real lamps in daylight would show nothing.
4. **The clock runs on** to 16:00, and the rooms turn red one after the other.
5. **The result** with bars, always calculated from the run just seen, for "this simplified day": "People spent 94% less time in overheated rooms" (94%,
   91% or 87% less for a failure at 10:00, 11:00 or 12:00). Then "What if somebody had opened the windows instead?" and "Again from the start".

**Time:** the first decision within 5 seconds after the press, the first red room within 20, all of it in about a minute. The clock waits briefly while a sentence is
new. Pause at any time.

**Camera:** it stays where it is, except for the roof. Whoever turns or zooms keeps the camera until "Follow the story". A click on a floor shows it large in both
halves, so one sees the same colleagues left and right. With "reduced motion" nothing travels or fidgets.

**Counting:** rooms, figures and counter change in the calculation's five-minute steps, so what is red is exactly what is counted. Only the thermometer glides; on the fine floor, colours and people follow the counter within half a second.

## Scope

- In: one event, the three steps above.
- Out: an AI, a server, more events (heat wave, 150 guests, train strike, meteorite: one by one afterwards), sound, smoke, night, people walking about, any change
  of the calculation or of what today's app shows, publishing.

**Different from the concept's order:** it put the AI's test before 3D. Q wants to see his building first. The risk stays open: the AI lost to the fixed rule in all
recordings so far, and nobody knows yet whether it does better here.

## Files and interfaces

- `scene.html`, `src/scene/` (new): `SceneView.ts` (three.js), `figures.ts`, `clock.ts` (pure: minutes, pace, decisions), `main.ts` (page), `assets/`.
- `src/scene/model.ts`: the trial's calculation with **the same nine pairs of figures**. Its invented numbers become a block of their own in
  `tools/assumptions.ts`, next to `climate` and not mixed with it, so the energy file and the AI recordings stay valid. `trial/` is deleted in step 1.
- `src/scene/day.json` (committed, about 20 kB, marked as synthetic), written by a small script from the simulation: date, people per wing and half hour
  until 10:00, area and walls of the 36 wings, the 1,120 desks. The calculation starts at 06:00 and needs all of it. A test compares it with the simulation.
- `model/Skripte/build_kit.py` (step 2) writes to `src/scene/assets/`: `kit.glb` (person in parts, desk, screen, chair, lamp, table, plants; the cooling unit comes in step 3) and two
  pictures with the soft light of the floor, of the sky and of the lamps. Where things are is written in `src/scene/placements.ts` and handed to Blender, not the other way
  round as planned first: so the page, the tests and the light use one list. Materials are calculated in Blender and stored as small pictures (512 px, WebP), because a glb cannot hold calculated materials.
- Seats: the chair stands at most 0.40 m behind the desk. With a normal distance about 70 desks would have people in the wall or the glass.
- `EdgeScene.ts`: only loading and sorting of the model may move into a file both use, in a commit of its own, compared by pictures before and after.
- Also: `vite.config.ts`, `tsconfig.json`, `docs/ROADMAP.md`, `docs/VIEWER.md`, `docs/DATA_CONTRACT.md`, `model/README.md`, `ATTRIBUTION.md`, `CLAUDE.md`.

Every step ends in its own pull request; none of them changes the website.

## Limits

| What | At most |
|---|---|
| First visit of the page, all files, measured as transferred | 5 MB (today's model alone is 1.7 MB) |
| One figure | 250 triangles in the whole building (100 were planned; heads and shoulders needed more, and the limit per frame holds); 3,000 from close by, where at most 126 people are drawn |
| Memory on the graphics card, phone | about 150 MB (light pictures with one channel, smaller shadow map) |
| A frame with both buildings, desktop graphics card | 8 ms at 1440 × 900 |
| Laptop without a graphics card | wanted: 20 pictures a second; which laptop is up to Q |
| Slower than that | first without ambient occlusion and less sharp, then a slide show: a new picture every few simulated minutes, no idle movement, same numbers |

Shadows are only drawn again when the sun or the open floor change, once for both halves: what casts one has the same shape in both, but for a body that leans back a little.

## Done when

Step 1:

- [x] `npm run typecheck`, `npm test`, `npm run build` pass; `dist/` contains nothing of the scene; today's app looks and works as before (of its files only `tools/assumptions.ts` got an export it does not read)
- [x] The nine pairs of the trial hold; `day.json` equals the simulation
- [x] Rooms, figures, counter and hours agree in every step, in both halves (all read the same moment of the calculation; tests without a browser)
- [x] At least 65% of the people can be seen in the main view (76% show at least a quarter of a whole figure at 1440 × 900), and a wing above 26° can be told from a calm one
      without colour (stripes; compared in grey), at 1440 × 900 and 1280 × 590
- [x] Each of the three decisions changes the left half visibly and leaves the right half as it is (compared in pictures)
- [x] Title, counter, thermometer, both buildings and the newest sentence fit on 1280 × 590 without scrolling
- [x] Frame times: 7 to 8 ms for both halves (RTX 4070 SUPER, 1440 × 900), 0.36 s with software rendering (single pictures then). First decision 4.3 s after the
      press, first red room 17.7 s, all of it 40 s

Steps 2 and 3, in addition:

- [x] No chair sticks in a wall, a room, a core or a neighbour; every window lies in an outer wall (tests on the placements)
- [x] The limits above hold (a test reads the files); two runs of `build_kit.py` give the same shapes
- [x] Looked at: all 13 floors, 1440 × 900, 1920 × 1080, 1280 × 590, tablet and phone width, keyboard, reduced motion, software rendering, without WebGL, after the 3D view is lost
- [x] Frame times of step 3: 5 to 7 ms for the whole building, 3 to 5 ms for a floor (both halves, RTX 4070 SUPER, 1440 × 900); first decision 4.3 s, first red room 17.7 s,
      all of it 40 s; 74% of the people show at least a quarter of their figure
- [ ] Not tested: a real phone, a real laptop without a graphics card

What Q looks at: stop 1, stop 2, and at the end whether he wants to show it. The five people of the concept's trial still count: at least four of five can say after 30
seconds what happened, whom it hit and what was done.

## Boundaries

- Hard rules 1 to 7 of `CLAUDE.md`. Above all: no photos or drawings as templates or textures, no logos, the "simulated" notice and the attribution stay visible.
- The day is chosen so that the scene can be read (see the concept's "The model"). The page says that it is a simplified day; it proves nothing about an AI.
- Nothing scripted is called an AI. No paid call.

## Open questions

For Q, none of them needed for step 1: the licence of the new things (proposal: CC BY 4.0 like the model), whether the page replaces the start page one day, when
the AI's test comes.

## Plan

Step 1: calculation and day's data moved, with tests → course of the scene as a pure part, with tests → seats from the catalogue → 3D view with two halves → page →
looked at and measured → review → commit. Found on the way: from north-north-east (24°) with 4.5 m between the floors one sees the most people *and* the blinds on the west
side from inside; so the blinds need no camera trip.

Step 2: placements, tested → kit in Blender → patterns and light → fine floor in the page → looked at and measured → review → commit.

Step 3: placements for all floors, tested → light of all floors, simple parts and cooling units in Blender → any floor from close by → whole building in the same style →
keyboard, phone, still picture → looked at and measured → review → commit.

## Review notes

Checked as a draft on 2026-12-19 by Codex (GPT-6.3-Astra, reasoning high, read-only; first the goal alone, then the plan with the project) and by four agents (3D technique,
model, visitor, rules) with one sceptic each. The first draft began with one beautiful floor and looked in from the north with the ceilings on. Changed: the rough scene
comes first, floors apart, the room shows the heat, visible pictures for blinds, air and light, thermometer and cooling symbols back on the page, times and pause, places for
seats and blinds, complete data for the calculation, nothing in `public/`, slide show for slow computers, memory limit, night and smoke dropped.

**Step 1** was reviewed on 2026-12-20 by Codex (GPT-6.3-Astra, reasoning high, read-only) and by one agent that played the page in a browser. Taken in: a blind that stood
inside the building and hid people; a touch or an early drag no longer leaves the building half open or the camera on the roof; pause at any time, and it stops
the camera, too; clock and counter wait for the picture on slow computers, which start the slide show only below 20 pictures a second; the arrows are red
whenever it is warmer outside than inside; the closed building at the start; the message when the 3D view stops; tablets and phones; stricter counting of visible people;
tests for figures, walls and the replay. Codex's suggestions on style: the scene's numbers are an export of their own now; one shared clock is in place.

**Step 2** was reviewed on 2026-12-20 by Codex (GPT-6.3-Astra, reasoning high, read-only, with pictures) and by one agent that played the page. Figures, furniture and numbers
were in order; the faults lay in the changes between views. Taken in: level 7 opened before it is loaded, a click on the closed building, a click while the storeys still
glide, storeys without facade meanwhile, clicks through the facade; people hold still in a pause; red follows the counter within half a second; single pictures let
no decision pass unseen; warm air on the fine floor, too; two chairs stood in the parapet; less memory on phones; stricter tests. Left for step 3, proposals by Codex for the
look: sunlight patches and cooler light behind closed blinds, and a larger building counter next to the one of the floor.

**Step 3** was reviewed on 2026-12-20 by Codex (GPT-6.3-Astra, reasoning high, read-only, with pictures) and by one agent that played the page. Numbers, floors and memory were in
order on all 13 levels; the faults lay in rare states. Taken in: a 3D view lost while loading left a dead button; the still picture contradicted the run with open windows; a turn
during a flight left the camera halfway; arrow keys after a choice in the menu; desks by keyboard; frame times measured again when the building has opened; clock and
picture in the same frame; warm air on short facades; a floor loaded twice; cooling units not under the office lamps. Not automated: changes of floors and the still picture
are replayed by hand in a browser, not in the test suite. Left for Q, proposals by Codex for the look: a larger building counter, cooler light behind closed blinds,
clearer crosses on the cooling units in the whole building, a clearer border between the numbers of floor and building, less empty space under the sentences.
