# A twin one can change (first version)

Status: implemented (approved by Q, 2026-12-25, in chat: "Erste Version bauen")

## Why

The normal day (docs/specs/2026-12-25-normal-day.md) can only be watched. Q: with a digital twin one could change everything, and the visitor should be
shown what comes of it. Not everybody one by one ("etwas zu viel"), but it must stay clear what happens. Machines (pump, lifts) move and can be changed.

## What one sees

The normal day runs in the open building. One clicks a thing, changes it there, and from that second on everybody reacts.

- **People are streams.** Lines on the floors, in the stairs and to the lifts: the thicker, the more people. A queue is a block that grows, red with a
  number when it is long. People at desks sit still. Nobody can be followed any more. The calculation still knows each person.
- **Machines are drawn one by one and move:** six lifts, five cooling units on the roof, two pumps beside the building, the water in the pipes. Clicking
  one flies there; it can be opened, stopped, started, a pump also broken.
- **Outside and inside** (added 2026-12-25, Q: "eine Sicht, wo man das Gebäude immer noch im zugeklappten Zustand sieht"): a switch shows the building closed, with
  windows that tell the same: too warm, closed, lit.
- **What can be changed:** each lift, each cooling unit, each pump, each office floor (closed or open), the canteen. Everything can be undone.
- **What comes of it:** a short chain of cause and effect ("Pump 1 stopped → no cold water above level 9 → level 13 is at 27.8° → 41 people moved"),
  three numbers next to those of the normal day, and the normal streams pale below the changed ones.

## Rules people follow

- Up to two floors: stairs. A long queue or a long wait: stairs, if it is not too far up; the longer the wait, the further.
- No lift in one's own core: another core. No lift at all: stairs.
- Canteen full or closed: eat outside.
- Own floor closed or too warm: a free desk on another floor, near first; none left: home.

## The cooling

Cooling units on the roof make cold water, two pumps beside the building push it up through the floors. Without a pump nothing moves. With one of two
there is less pressure, and the floors at the end of the line go without first: the top ones. With fewer cooling units everybody gets less. Every floor has one
temperature: sun, people, machines, outside air against what the water takes away. A simple model with invented numbers.

## How

- `tools/twinPlan.ts` (build time) writes `public/data/twin.json`: the ways on every floor as a tree to each core, who comes when, who meets whom. From the
  finished rows of 2026-05-19; tables and AI recordings do not change.
- `src/twin/sim.ts` (pure, runs in a web worker) runs the day second by second with a list of changes. Same changes, same day: a change at 09:10
  leaves everything before it as it was. The normal day and the changed one are both there, so one can jump in time and compare.
- `index.html` becomes this page. The scripted start page about the cooling units moves to `cooling.html`; nothing is deleted there.

## Not in this version

Weather, power, ventilation, doors, fire alarm, moving furniture or the canteen, start times, an AI one can write to.

## Done when

- [x] A stopped lift, pump, cooling unit, a closed floor and a closed canteen each show an effect that is right in direction and can be undone.
- [x] Before a change nothing differs from the normal day (test).
- [x] Everybody who came in goes home, no lift carries more than 13, nobody works on a closed floor (tests, also with changes).
- [x] It runs in the browser at laptop and phone size; typecheck, tests, build pass.
- [x] Docs are true again.

## Review notes

An independent agent read spec and code. Fixed: the page said "Nobody notices" while people waited longer after one lift had stopped; people who moved twice
counted twice; a pump with a broken bearing was called dead five minutes too early; breaking a pump that already stood made it run again; on a phone older changes
could not be undone; the footer cut off the legal links on tablets; a jump in time could get lost right after a change; keyboard focus got lost on the
card; a pump model that failed to load was asked for again and again. Not tested: a real phone, a computer with a graphics card.
