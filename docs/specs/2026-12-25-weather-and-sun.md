# Weather and sun

Status: implemented (approved by Q, 2026-12-25, in chat: "Plan so bauen")

## Why

Everything one could change so far was in the building. The weather is the biggest thing from outside: it touches every floor at once, and it decides whether a
broken pump matters. Next step of the twin (docs/specs/2026-12-25-twin-you-can-change.md).

## What one sees

The same Tuesday with other weather. It holds for the whole day; pumps, lifts and floors are changed on top of it as before.

- **What can be set:** highest temperature of the day (-10° to 40°), sky (clear, cloudy, rain), season (spring, summer, winter: where the sun stands, and a
  usual temperature to start from), blinds (automatic, up, down).
- **A new machine: the boiler** beside the pumps. It can be opened, stopped and broken (a leak: it gives less and less for half an hour).
- **Outside:** the sun goes along its path, clouds and rain come up, blinds go down on the sunny side, windows turn red where it is too warm and blue where
  it is too cold, the building's shadow turns with the sun.
- **Inside:** west, south and east of every floor have a temperature of their own. The sun falls in where no blind is down.
- **People:** leave a desk where it is too warm or too cold, for another one or for home. In the rain fewer go out for lunch, and the canteen fills up.
- The normal day it is compared with stays the mild, clear one.

## How

- `tools/assumptions.ts › TWIN`: all numbers. `src/twin/format.ts › Outdoors`: what is set; `TODAY` is the normal day.
- `src/twin/climate.ts`: one temperature per wing. Blinds per direction a wall faces, by the sun on that wall; the page draws them from the same function.
  Heating: radiators below 21.5° and warmth for the incoming air; if the boiler makes too little, everybody gets less.
- `src/twin/Sky.ts`: sun, its path, clouds, rain, shadow.
- Tables, AI recordings and `twin.json` do not change.

## Not in this version

Weather that changes during the day, wind, snow, ice, real weather data, electricity of heating and cooling.

## Done when

- [x] A hot day with a broken pump is worse than either alone; a winter day without heating gets cold; with heating it does not (tests).
- [x] With the blinds up on a hot day the east is warmest in the morning, the south in the afternoon, the west has passed the east by the evening
  (test). A room warms up behind the sun: the south gets most sun at 13:40 and leads from about 14:00.
- [x] In the rain more people eat in the canteen (test).
- [x] Everybody who came in goes home, in every weather (test).
- [x] It can be set and undone on a laptop and on a phone, and one sees the sun, the blinds and the colours change.
- [x] Typecheck, tests, build pass; docs are true again.

## Review notes

An independent agent read spec and code. Fixed: with other weather a lift stopped later was blamed for all waiting since the morning ("2,828% longer"); "The sun shines
in" was said at night and in the rain; the shadow asked for new graphics memory with every picture; in the rain too many people counted as turned away from a
closed canteen; the README promised too much; the test left out the south. Found on the way: the sun's glow had a hard edge on fast computers. Not
tested: a real phone, a computer with a graphics card.

### Review of the whole branch before the pull request

Three independent agents (spec, tests, rules and docs; bugs; texts and use), then a fourth that tried to refute each of their 27 findings: none refuted, one partly right.

**Fixed:** no credits on the preview picture · pump and preview missing in ATTRIBUTION · the page pointed to red on the time line where there was none, and said
"Nobody notices" before a closed canteen's lunch · the story ran over the time line on small laptops · on a phone "went home" was the line left out · "The others still
make up for it" after people had gone · keyboard focus lost when a machine or floor opens · a phone held sideways could not reach the blinds · colours too pale in the
rain · a change after the end of the day did nothing · hardly any building on an upright tablet with the weather open · no tests for switching on again and for the
seed · stale README, ROADMAP, DATA_CONTRACT.

**Left, all optional:** at dusk the contrast is low for about 12 simulated minutes · without 3D the hint to click a lift comes back after an undo · if the 3D view is
lost while a machine is open, its card stays until a reload · names for screen readers leave out numbers and the chosen machine · "1 people" on the floor card ·
signs of lifts, units, pumps and boiler partly cover each other · no failing test for chairs per meeting, taking the stairs, looking for a desk when cold, leaving a closed
canteen, a detour to another core, and the sentence about climbs · the pump has no source file in the repository · small leftovers in comments.
