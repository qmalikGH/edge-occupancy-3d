# A normal day in the building

Status: superseded by `2026-12-25-twin-you-can-change.md` (was implemented; approved by Q, 2026-12-25, in chat) · Date: 2026-12-25 · Branch: `claude/sleepy-archimedes-2e4a1l`

## Goal

A page that shows one completely normal day of the building in 3D. People come in through the entrance, take the lift to their floor, sit
at their desk, go to meetings and to lunch, and go home; cleaners go through the floors in the evening and the light goes out. One watches,
moves the clock and clicks a floor or a person. There is almost nothing to read.

## Why

Q: the point of the project is that one can *see* what happens. The AI, the comparison with a rule, closed floors and failures are left out
for now ("wir konzentrieren uns auf den digital twin. Mehr nicht."). The day has to work before anything else is put on top of it.

Until now a person in the data had a desk and nothing else: rooms were in use without anybody in them, and nobody had a way from the
entrance to the desk.

## Scope

- In: one day (Tuesday 19 May 2026, an ordinary busy one). Ways through the building, six lifts that really have to pick people up, meetings
  with participants, a canteen, lunch outside, cleaners. A page of its own.
- Wording: "simulated digital twin". Always with "simulated"; nothing is connected to the real building.
- Out: AI, rules, failures, technical systems, other days. The start page (`index.html`) and `explore.html` stay as they are; which page
  comes first is decided once Q has seen this one.

## Decisions

- **The existing tables do not change.** The new day is worked out from one finished day of `tools/simulate.ts`, with random numbers of its
  own, so the AI recordings stay valid.
- **Six lifts**, two in each of the three cores. Above level 12 only the west core goes on.
- **Meetings get participants** from the people who are in the building at that time, mostly from one team.
- **Canteen on the ground floor**, in the atrium, next to the lifts. It is drawn by the page; the model stays as it is.
- The building is seen from the south, where the model has its entrance.
- The clock runs slowly while many people move and quickly while little happens.
- Colours say what people are doing (desk, meeting, lunch, on the way, cleaning); a legend with the numbers is the only text over the day.

## Files

New: `tools/normalDay.ts` (the calculation), `src/day/` (plan and ways of the building, format, clock, 3D view, page), `day.html`.
Changed: `tools/assumptions.ts` (a block `NORMAL_DAY`), `tools/generate.ts` (writes `public/data/day.json`), `vite.config.ts`, docs.

## Done when

- [ ] `npm run typecheck`, `npm test` and `npm run build` pass; the AI recordings are untouched
- [ ] Nobody is in two places, walks through a wall or a core, or jumps
- [ ] No lift carries more than it holds; everybody who waits is picked up
- [ ] No room has more people than chairs; the canteen neither
- [ ] Everybody is at their desk when the tables say so, within a few minutes, unless they are in a meeting
- [ ] Same seed, same day
- [ ] Seen in the browser at laptop and phone size, morning, lunch, afternoon and night

What Q looks at: does one understand what happens without reading?

## Review notes
