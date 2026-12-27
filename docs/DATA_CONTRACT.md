# Data contract

Files in `public/` drive the app. `edge.glb` and `manifest.json` come from the model pipeline, the tables in
`public/data/` from the occupancy generator (`npm run generate`, see `tools/`).

## Coordinate frames

- **Model frame** (manifest, scripts): metres, x = east, y = north, z = up. Origin = centre of the registered
  footprint (RD New 119201.693 / 483376.477), z = 0 at ground level.
- **three.js**: `(x, y, z) → (x, z, −y)`. The glb is exported Y-up and already follows this.

## `edge.glb` – node names

| Pattern | Meaning | `extras` (→ `userData`) |
|---|---|---|
| `Etage_NN` | Floor shell NN (00 = ground floor … 14): facade, slab, roof on the top floor of a wing | `ebene`, `z_unten`, `z_oben`, `teile` |
| `Etage_NN_Innen` | Floor interior: floor finish, cores, room walls cut at 1.5 m | `ebene` |
| `Atrium_Glasdach`, `Atrium_Nordglas_*`, `Atrium_Ostglas` | Atrium glazing, each with a `…_Rahmen` child (mullions) | – |
| `Atrium_Boden` | Atrium floor, always visible | – |
| `Atrium_Terrasse_N`, `Atrium_Treppe`, `Atrium_Kernturm`, `Atrium_Bruecke_NN`, `Atrium_Moebel`, `Atrium_Baum_NN`, `Atrium_Leuchten` | Atrium interior | `z_max` = highest point; hide when it is above the open floor |
| `Anbau_*`, `Sockelplatte` | Low annex and paving at the foot of the building | – |
| `Gelaende`, `Strassen`, `Radwege`, `Gehwege`, `Gleise`, `Wasser`, `Gruen`, `Baum_NNN`, `Nachbar_*` | Surroundings on the island (ground from −125 to +125 m in x and y, top at z = 0) | `hoehe_m` on neighbours |
| `Insel_Sockel` | Rock base under the island, down to z = −12 m | – |
| `Laternen` | Street lamps (one mesh); lamp heads at z = 6 m | `anzahl` (25), `orte`: flat list x, y in model metres |

Desks are **not** in the glb. The viewer draws them from the catalogue so it can colour them. It also adds a warm
light pool on the ground at each place in `Laternen.orte`.

Materials are named `R_*` (e.g. `R_Fassade`, `R_Glas`, `R_Glas_Atrium`, `R_Solar`, `R_Holz`, `R_Erde`, `R_Fels`).
`R_Glas_Atrium` is the only transparent one; `R_Leuchtdecke`, `R_Lampe` and `R_Laterne` are emissive. The viewer
tunes some of them at runtime: `R_Glas`/`R_Glas_Innen` (per-floor copies that glow at night), `R_Wasser`
(roughness 0.08, darker and more reflective at night), the lamp materials (dimmed by day).

Names are German because the model scripts are. `src/data/manifest.ts`, `src/scene/SceneView.ts` and `src/viewer/EdgeScene.ts` are the
only places that depend on them.

## `manifest.json` – place catalogue (German keys)

```jsonc
{
  "etagen":  [{ "ebene": 5, "name": "5. OG", "nutzung": "Buero", "z_unten": 19.54, "z_oben": 23.22,
                "z_boden": 19.84, "teile": ["West","Sued","Ost"], "umrisse": [[[x,y],…],…],
                "tische": 152, "raeume": 14 }],
  "plaetze": [{ "id": "E05-W-T013", "art": "tisch" | "raum", "ebene": 5, "fluegel": "W" | "S" | "O",
                "zone": "W2", "mitte": [x,y], "umriss": [[x,y]×4], "z": 19.84, "plaetze": 6 /* rooms only */ }],
  "kerne":   [{ "ebene": 5, "fluegel": "W", "umriss": [[x,y]×4] }]
}
```

- Ids: `E<floor>-<wing>-T<nnn>` for desks, `E<floor>-<wing>-R<nn>` for rooms. Wing `O` (Ost) is shown as `E`.
- `zone` groups about three desk clusters along a wing. Treat a zone as a team neighbourhood.
- `umriss`: p0→p1 runs along the wing, p0→p3 across it.
- The loader maps this to the English types in `src/data/types.ts`.

## Occupancy data (`public/data/`, version 3)

A small star schema, one [Parquet](https://parquet.apache.org) file per table, written by `tools/generate.ts`
from `manifest.json`, `tools/calibration.json` and a fixed seed. Same inputs → byte-identical files.
The folder is not committed; `npm run dev` and `npm run build` create it first. Table and column definitions
in code: `src/data/tables.ts` (single source for writer and reader).

The fact tables hold **events with real times** (minutes after midnight), not half-hour cells. The half-hour
view in the app is derived from them with the rules below, so every coloured desk can be traced to a booking
and a sensor reading.

```mermaid
erDiagram
  dim_date ||--o{ fact_booking : date
  dim_date ||--o{ fact_presence : date
  dim_date ||--o{ fact_sensor_gap : date
  dim_date ||--o{ fact_cleaning : date
  dim_floor ||--o{ dim_place : floor
  dim_floor ||--o{ fact_cleaning : floor
  dim_team ||--o{ dim_place : team_id
  dim_team ||--o{ dim_person : team_id
  dim_place ||--o{ fact_booking : place_id
  dim_place ||--o{ fact_presence : place_id
  dim_place ||--o{ fact_sensor_gap : place_id
  dim_person |o--o{ fact_booking : person_id
  dim_person |o--o{ fact_presence : person_id
```

`dim_slot` (the 48 half hours of a day) has no key in the facts; facts carry exact minutes and are mapped to
slots by the derivation rules.

### Dimensions

| Table | One row per | Columns |
|---|---|---|
| `dim_date` | weekday of the period | `date`, `weekday` (Mon…Fri), `week` (1…8), `is_open`, `holiday` (name if closed), `note` (e.g. "School holiday"), `school_holiday` |
| `dim_slot` | half hour of the day | `slot` (0…47), `start_min`, `label` ("08:30"), `part_of_day` (night, morning, midday, afternoon, evening) |
| `dim_floor` | floor | `floor` (0…14), `name`, `use`, `desks`, `rooms` |
| `dim_place` | desk or meeting room | `place_id`, `kind` (desk, room), `floor`, `wing` (W, S, E), `zone`, `seats` (rooms), `team_id` (desks on office floors) |
| `dim_team` | team (= zone on an office floor) | `team_id` ("5-W2"), `floor`, `zone`, `people`, `desks`, `team_days` ("Tue,Thu") |
| `dim_person` | simulated person (no names) | `person_id` ("P0001"), `team_id`, `booking_habit` (always, sometimes, never), `favourite_days`, `usual_arrival_min`, `usual_departure_min` |

### Facts

| Table | One row per | Columns |
|---|---|---|
| `fact_booking` | booking of a desk or room | `booking_id`, `date`, `place_id`, `person_id` (empty for rooms and guests), `start_min`, `end_min` |
| `fact_presence` | sensor session: somebody at a desk / people in a room | `date`, `place_id`, `person_id` (empty for rooms and guests), `start_min`, `end_min` |
| `fact_sensor_gap` | time a sensor delivered nothing | `date`, `place_id`, `start_min`, `end_min` |
| `fact_cleaning` | cleaning round of a floor | `date`, `floor`, `crew`, `start_min`, `end_min` |

Times are minutes after midnight, local time; `end_min` is exclusive. A lunch break splits a desk visit into
two presence rows. Closed days are in `dim_date` (with `is_open = false`) but have no facts.

`meta.json` next to the tables: `synthetic: true`, `version: 3`, `seed`, `slotMinutes` (30), the derivation
rule in words, and the row count of every table. Size for eight weeks: about 0.7 MB in total (Parquet is
already compressed).

`run-figures.json` next to it: for every open day the four figures (see Runs below) of "All open" and the fixed rule, for
the app's view over all days; under `days` without a disturbance, under `disturbances.<id>` with each of them. Also written by
`npm run generate`.

### From events to half-hour states (`src/data/derive.ts`)

- A slot is **booked** when a booking covers at least half of it.
- A slot is **used** when sensor presence adds up to at least half of it.
- Any sensor gap in a slot makes it **no data**.
- A slot is **closed** when the place's floor is closed by an action for at least half of it (see Actions below);
  this wins over everything else, also over "no data".

| Code | State | Booked | Used |
|---|---|---|---|
| `0` | free | no | no |
| `1` | booked and used | yes | yes |
| `2` | booked, not used (no-show) | yes | no |
| `3` | used without booking | no | yes |
| `-` | no data | – | – |
| `x` | closed (only in a day recalculated with actions) | – | – |

A booked desk whose owner is out for lunch therefore shows `2` for that half hour – that is what a desk sensor
would report. A **whole-day no-show** is a desk booking without any presence at that desk on that day.

KPIs (desks only, rooms are never mixed in), see `src/data/occupancy.ts`:

- booking rate = booked desks / desks with data
- utilisation = used desks / desks with data
- no-show rate = no-shows / booked desks
- peak = highest utilisation of the day

A closed desk counts as a desk with data that is free.

The side panel shows them for the selected half hour. When no desk in the whole building is booked or used in it
(nights, early mornings), it shows them for the building's busiest half hour of the day instead and says so
(`reportSlot` in `src/data/occupancy.ts`); the 3D view keeps showing the selected time. With a floor open the
figures are that floor's at the building's busiest half hour, so the floor's own "peak today" can name another time.

### Whole-day counts and the floors-needed rule

`deriveOccupancy` also counts, for every open day and floor, from the events (not from the half-hour states, so a
desk whose sensor delivered nothing still counts as booked): booked desks, used desks, booked desks nobody used all
day (desks with a sensor gap left out) and booked desks with a sensor gap (`OccupancyDay.floorCounts`). They count
desks, not bookings: on a day recalculated with actions a moved booking covers two desks, so the app takes the
share of bookings nobody used all day (in "How this is calculated") from the unchanged day, like "Floors needed".

Floors needed (`src/data/floorsNeeded.ts`), for the office floors (the floors with teams, levels 2–14):

1. booked = office desks with a booking that day;
2. needed = booked × 1.2, rounded up, at most all office desks (`FLOOR_BUFFER`; 20% for people who come without
   booking);
3. open floors = the fewest floors with at least that many desks; among equals the one with the most bookings on
   it, then more desks, then the lower floors.

The rule uses only the bookings, which are known in the morning. The desks really used that day are shown next to
it as a check afterwards. On the simulated data no open day has more used office desks than the open floors hold.

## The twin (`public/data/twin.json`, version 1)

What the twin on the start page starts from: one ordinary day (Tuesday 19 May 2026). Written by `npm run generate` (`tools/twinPlan.ts`), not committed.
Types and reader: `src/twin/format.ts`. Numbers behind it: `tools/assumptions.ts › TWIN`, all invented.

It is a **layer on top of the tables**, worked out from the finished rows of that day with random numbers of its own. It changes no table, so the
apps and the AI recordings are not touched. It holds:

- **Ways** (`edges`, `nodes`): on every floor the ways from all seats to each of the three cores, around desks, rooms and cores, merged into trees. So
  people who go the same way are on the same piece, and a stream is a count per piece.
- **Who comes when** (`people`): desk, times in the building, meetings, whether they eat in the canteen. The rows of a room get participants: people
  who are in the building then, mostly of one team, at most as many as there are chairs.
- **Cleaning** (`cleaning`): floors and times of `fact_cleaning`, for the light.

**The day itself is worked out in the browser** (`src/twin/sim.ts`, in a web worker), second by second, with the visitor's list of changes
`{ at, thing, which, to }` (lift, pump, unit, boiler, floor, canteen; on, off, broken) and the weather
`{ high, sky, season, blinds }` for the whole day (`Outdoors`; `TODAY` is the normal day). Same changes, same day: a change leaves everything before it as it was
(`tools/twin.test.ts`). The rules:

- Up to two floors people take the stairs. A long queue or a long wait: the stairs, if it is not too far; the longer the wait, the further. No lift in
  one's own core: another core.
- Lifts: six, two per core, 13 people each. They pick up whoever waits, in their direction. Above level 12 only the west core goes on.
- Own floor closed, or too warm or too cold at the desk for 10 to 20 minutes (from 26.5° to 28.5° up, from 17.5° to 15° down, everybody is different): the
  nearest free desk where it is at least 1.5° better, also in another wing. None left: home, if it is one degree more than they bear, or if their floor is closed.
- Canteen full or closed: outside. In the rain 60% of those who would go out for lunch go to the canteen.
- Cooling (`climate.ts`): five units make cold water, two pumps push it up. Both pumps: every floor gets the same share of what it asks for. One pump:
  half the water, the lowest floors first. Every wing has one temperature: sun, people, machines, light and outside air against the water. A pump with
  a broken bearing runs for another 15 minutes.
- Sun: the real position for the season's date (19 May, 23 June, 22 December 2026), on every outer wall by the direction it faces. From 230 W/m² on
  a wall its blinds come down by themselves and keep out three quarters, unless they are set to stay up or down.
- Air outside: warmest at 16:00 as set (-10° to 40°; the normal day 25°), 12° colder at night under a clear sky, 7° under clouds, 5° in the rain.
- Heating: one boiler warms the incoming air to 18° and the radiators of every wing below 21.5°. If it makes too little, everybody gets the same share. A leaking
  one gives less and less for half an hour. In frost without a boiler the ventilation goes on and brings the cold in; a real building would shut it off.

`track.ts` keeps what is shown per minute: people per floor, queues, streams, temperature, water, and totals.

**Where it differs from the tables on purpose:** somebody in a meeting is not at their desk, while the table still counts the desk as used (the
sensor view knows no participants). Arrivals can be a few minutes off, because a lift may keep somebody waiting. The temperature is a model of its own,
not the one of `explore.html`. So the numbers on the start page are not the ones of `explore.html`.

## Actions: closing a floor during the day

The tables are the day as it would run without anybody intervening. A day can be recalculated with **actions**
(`src/data/actions.ts`): `{ kind: 'close' | 'open', floor, minute }`, office floors only (levels 2–14). The
simulation (`tools/simulate.ts › simulateDay`) draws the day exactly as for the tables, then applies the actions in a
step that uses no random numbers. The app does this in the browser for the selected day (`src/data/whatIf.ts`); the
Parquet files never change and nothing is stored. The simulation takes any minute; the app's Close and Reopen buttons
use the start of the half hour on the clock, so a closed floor's desks turn grey at once (the half rule above).

Actions are taken in time order; actions at the same minute take effect together (nobody is sent to a floor that
closes at that minute). Closing a closed floor, opening an open one, and a close and an open of the same floor at the
same minute change nothing and are dropped. Rules, with a floor F closed at minute t:

1. **People with a desk on F** who have a booking that has not ended, or who arrived before t and leave after t (also
   when at lunch), move at t, in the order of their desks on F. Somebody at the desk at t gets up at t and sits down
   at the new desk after a walk (`moves.walkMinutes` in `tools/assumptions.ts`, 10 minutes); lunch break and leaving
   time stay as they were. A booking is split at t: the old desk until t, the new desk for the rest.
2. **People without such a booking who arrive at or after t** while F is closed look for a desk when they arrive
   (no walk).
3. **The new desk** is an office desk that is free at that moment, on a floor that is open at that moment. Free means: no
   booking on it is running or still to come, and nobody who sits there today is still there, at lunch or still to come.
   So a desk becomes free when its person has left for the day, has moved away, or never came and the booking has ended.
   Same wing first, then the nearest floor (the lower one on a tie), then the lowest desk number (catalogue order). There
   is at most one person per desk at a time; a desk can have several during a day.
4. **No free desk:** the person goes home; their booking and presence end at t.
5. **Meeting rooms on F:** a booking or presence running at t ends at t; rows that would start while F is closed do
   not take place. Meetings that start after F is reopened take place as planned.
6. **Reopening F at t2:** people without a booking who arrive at or after t2 sit on F again, at the desk they had in
   the unchanged run. Nobody moves back.

Not affected: everything before t, guests on level 1, sensor gaps (a desk without data shows no presence, also for
somebody who moved there), cleaning rounds. The half-hour states mark F's slots as closed (`x`) from t on.

Returned with the day's rows (`DayChanges`): the actions that took effect, the closures per floor, every move
(person, old desk, new desk or none, minute), **moved** (people whose booking or seat moved and who kept a desk,
including bookings of people who then do not come – the building cannot know that at t) and **without a desk**.
Together they are everybody with a desk or booking on F after t.

## Disturbances: what can go wrong on a day

A day can also run with one **disturbance** from a fixed list (`src/data/disturbances.ts`); it then happens in every run. The
numbers are in `tools/assumptions.ts`. The Parquet files do not contain any of it: the app recalculates the day.

| Id | What happens | Reported at |
|---|---|---|
| `floor-fails` | No power on one office floor from 11:00 until the end of the day | 11:00 |
| `floor-out` | No power on that floor from 09:00 to 13:00 | 09:00 and 13:00 |
| `more-people` | 150 additional people without a booking arrive between 09:00 and 10:30 | 08:00 |
| `early-leave` | 70% of the people go home between 14:00 and 15:30 | 14:00 |

1. **The floor that fails** is the office floor with the most bookings of the day, the lower one on a tie, so it is the same in
   every run. It behaves like a floor closed by an action (above), but every action on it while it is out is dropped
   (`withOutage`). Floors opened at the same minute already count when its people look for a desk. Afterwards it stays closed
   until an action opens it; in "All open" that is the same minute. It does not count in the open floor hours.
2. **Additional people** have ids `X0001` to `X0150`, which are not in `dim_person`. Arrival is spread evenly, leaving time and
   lunch come from the calibrated pattern. They look for a desk when they arrive, beginning at a random office floor, with the
   usual search: never at a desk with a booking still to run or that somebody of the drawn day will still use. Their first
   desk is in `DayChanges.firstDesks`, not in `moves`; who finds none goes home and counts as **without a desk**. If their floor
   closes later they move like everybody else and count as moved.
3. **Leaving early:** each person at a desk that day leaves with a chance of 70% at a minute between 14:00 and 15:30, if they
   would have stayed longer; their booking ends with that half hour. Who is at lunch then comes back for ten minutes first.
   Bookings of people who never came stay until their end. Meeting rooms and the guests on level 1 are not affected.

The random numbers come from streams of their own, so the drawn day is the same as without a disturbance, and nothing differs
before the first report (tested for every day with the rule and all five recordings).

### What the building knows at a minute

`src/data/snapshot.ts` counts, per office floor and for one minute t: desks, desks with a booking running or still to come,
desks in use now, desks whose booking is running but nobody is there, desks that look free (neither booked nor in use), how
many of those were used earlier, desks without sensor data, desks wanted for the rest of the day (in use, or with a booking
running or still to come); plus the people moved and left without a desk up to t. Bookings
are known in the morning. Nothing in it depends on what happens after t: a test cuts everything later from the rows of all 36
days and gets the same numbers. The fixed rule's evening step, its reaction to a disturbance and the AI operator read only this.

"Looks free" is more than the simulation's "free": the building cannot know who is at lunch or who will still come without a
booking.

### Runs: who operates the building

A **run** is a list of actions applied to the unchanged day (`src/data/runs.ts`); the app compares the runs of the
selected day and shows one of them.

- **All open:** no actions, the day as in the tables. Only a failed floor closes, and opens again as soon as it can be used.
- **Fixed rule**, two steps, nothing in between:
  1. At 06:00 (`earliestArrival` in `tools/assumptions.ts`, before anybody can arrive) it closes every office floor the
     floors-needed plan of the unchanged day does not keep open. The bookings of the closed floors move at 06:00, people
     without a booking look for a desk when they arrive.
  2. At 18:00 (`EVENING_MINUTE`) it counts the desks on the open office floors that are in use or have a booking running,
     adds 10% (`EVENING_BUFFER`) and keeps the fewest open floors with that many desks (`floorsNeeded` again: among equals
     the one with the most such desks, then more desks, then the lower floors). It closes the rest.
  With a disturbance it repeats one of these steps when it is told (`reactionMinute`), without any new setting:
  - A floor fails, is back, or more people are announced: step 1 at the minute of the report. Instead of the day's bookings it
    takes the desks wanted now (above; those on the failed floor, too) plus the announced people, adds the same 20%, and plans
    with all floors that work. It opens and closes what differs.
  - People leave early: step 2 already at 16:00, the first full hour after the last of them is gone, and again at 18:00.
- **AI:** one of the recorded runs of the AI operator (next section).
- **Yours:** the actions of the run the visitor was looking at plus their own. The opposite action on the same floor
  at the same minute is taken back instead, also when it is the base run's (reopening at 06:00 keeps the floor open).
  Taking one back brings back whatever it had covered, for example the rule's close at 06:00 after a close at 05:00.
  The base run does not react: the rule's later steps and an AI recording stay as they were. Own changes belong to a day with
  one disturbance (or none).

The settings of the rule (20%, 18:00, 10%) were chosen by trying them on the same 36 days the app shows.

Figures of a run:

- **open floor hours** = the hours each office floor is open between 06:00 and 21:00 (`earliestArrival` to
  `latestDeparture`), added up; all open: 13 × 15 = 195, less when a floor fails;
- **moved** and **without a desk** = the counts in `DayChanges` above; all open: 0, unless a floor fails;
- **fullest half hour** = the highest share, over the half hours from 06:00 to 21:00, of office desks in state `1`, `2`
  or `3` among those not `x` or `-` (the first one on a tie). A booked desk counts when it is empty, too: nobody else
  can take it.

Not in "without a desk": the drawn day already turns away people without a booking who find their own floor full; they
do not look on other floors (21 people: 12 on 7 April, 5 on 19 May, 4 on 26 May). It happens before any action, so it
is the same in every run.

### The AI operator and its recordings (`public/ai-runs.json`)

`tools/operate.ts` lets a Claude model run the simulated days once; the app replays the result and asks no model.

- **Asked** at every full hour from 06:00 to 20:00 (15 times a day). It is shown the numbers above for that minute, the
  weekday, date and calendar note, and its own earlier answers of the day (`tools/operator.ts › question`). It answers with
  one call of the tool `decide`: levels to close, levels to reopen (both empty: no change), and a reason. The answer takes
  effect at that minute, before the next question.
- **Never shown:** anything later than that minute, people, other days or runs, the fixed rule or its plan.
- **Told** (`tools/operator-instruction.md`, the same for every run): how the building works, the goal in this order (nobody
  without a desk, few open floor hours, few moves), and that desks for the bookings plus 20% were almost always enough.
- **Checked** by the simulation: only office floors, no closing of a closed floor, no reopening of an open one, a reason of
  at most 300 characters. A refused answer goes back with the reason; after three the hour passes without a change.
- **Recorded:** every open day five times, independent of each other. A run is started again only for technical reasons, never
  because of its result.

The file (types and parser: `src/data/recordings.ts`; without a valid file the app has no AI column):

```jsonc
{
  "version": 1,
  "model": "Claude Haiku 5.5", "modelId": "claude-haiku-5-5",
  "recorded": "2026-12-18",        // day of the last recording
  "instruction": "77f4dae1a328",   // hash of tools/operator-instruction.md
  "costUsd": 1.46, "restarted": 0, // of all recordings together
  "days": { "2026-04-07": [ /* 5 recordings */ {
    "answers": [ /* 15 */ { "minute": 360, "close": [4, 6], "open": [], "reason": "…",
                            "refused": 1 /* only if any */, "invalid": true /* only after three refused answers */ } ],
    "figures": { "openFloorHours": 81, "moved": 490, "withoutDesk": 0, "fullest": { "share": 0.95, "taken": 950, "desks": 1000, "slot": 22 } },
    "seen": "0123456789ab"         // hash of the 15 questions
  } ] }
}
```

A test replays all recordings: the figures must come out the same, and the 15 questions built again must give the same hash. If
the simulation, the snapshot or the instruction changes, it fails, and the runs have to be recorded again. `npm run operate --
--record` makes the same comparison first: finished runs that no longer fit are set aside and recorded again.

### The AI operator with a disturbance (`public/ai-runs-<id>.json`)

- **The run goes on from a recording:** run 3 with a disturbance has the answers of recording 3 up to the report. These questions
  and answers are sent again as they were, without the model's thinking, which was not stored. From the report on the
  model is asked again: 10 (`floor-fails`), 12 (`floor-out`), 13 (`more-people`) or 7 times (`early-leave`).
- **News:** the question at the hour of a report has one more paragraph with the facts the rule gets as well
  (`tools/operator.ts › news`). The instruction is the same and does not say that something can go wrong.
- **A failed floor** is shown as "out of order" and left out of the sums; closing or reopening it is refused.

One file per disturbance, with the same head as `ai-runs.json` plus `"disturbance": "<id>"`. `answers` holds only the ones from
the report on (the parser `parseDisturbed` adds the earlier ones from `ai-runs.json`), `figures` are those of the whole day, and
`seen` is the hash of all 15 questions. The app loads a file when the visitor picks the disturbance; without it there is no AI
column. `tools/recordings.<id>.test.ts` replays them like the others.

**All days** (`src/data/allDays.ts`): the sums of open floor hours, moved and without a desk over the 36 open days. The AI
column adds up the recordings with the same number; the spread is the lowest and highest of the five sums (for one day: of the
five recordings). Who did better is decided for each of the five by the goal's order, and the app says in how many and which figure
decided. It also makes the comparison day by day: every recording of every day against the rule on that day.

## Temperature and energy

Worked out from a finished day (`src/data/climate.ts › createClimateModel`); nothing of it goes back into the day, the tables, the four
figures of a run or what rule and AI are shown. All values: `tools/assumptions.ts › climate`. They are invented, like the weather.

**Weather** (`src/data/weather.ts`): per calendar day from 6 April to 29 May a mean temperature, a swing and how clear the sky is, from the
streams `weather|<date>` with two draws (deviation, then clouds); 70% of the deviation carries over to the next day. Warmest at 16:00. The
sun's position is the real one (`src/viewer/sun.ts`), its strength a simple formula.

**Wings:** every wing of every office floor by itself (36). Area and walls come from `etagen[].umrisse` in `manifest.json`; walls are as high
as the storey. Outer walls are the sides with both ends within 0.5 m of the same side of the convex hull around level 2; the others
have neither sun nor loss.

**Per wing and half hour,** from the half-hour states:

1. People = desks in state `1` or `3`. Rooms have no head count; the people in them are taken to be the ones counted at their desks. Desks
   without data count as empty.
2. Light = the share of the wing's team zones with a desk or room in use; while the floor is cleaned all of it, for the share of the
   half hour the cleaning takes (the larger of the two counts).
3. Open, cleaned and without power count for the exact share of the half hour. A floor without power has no light, air, heating, cooling
   and nothing that is always on. A floor can be closed with its power back.
4. Heating and cooling follow the temperature at the start of the step and rise evenly to full power over one degree. Fresh air comes in
   at 18° (warmed by a heat exchanger, no extra electricity) or at the outside temperature if that is higher.
5. The temperature moves towards the one at which everything would be in balance, as fast as the stored heat lets it. Every day starts with
   23° everywhere.

**Electricity of a run,** kWh from 00:00 to 24:00: always on, light, devices, fresh air, cooling, heating, and back to 23° (what the heat
pump needs to bring every wing back from its temperature at midnight). Only the total is rounded; sums over days add up the rounded
totals. **Desk hours** below 20° or above 26° use the temperature at the end of each half hour; the limits themselves are fine.

The app shows temperatures for the time on the clock: exact at the half hours, on a straight line in between.

**`public/energy.json`** (types, parser and fingerprint: `src/data/energyFile.ts`), written by `npm run energy`, never by hand:

```jsonc
{
  "synthetic": true, "version": 1,
  "assumptions": "3d8b318b",       // fingerprint of the climate assumptions, the seed and the opening hours
  "cases": { "none": { "2026-04-21": {
      "kwh":           { "open": 4811, "rule": 4451, "ai": [4369, 4493, 4498, 4468, 4459] },
      "uncomfortable": { "open": 0, "rule": 0, "ai": [0, 0, 0, 0, 0] }  // desk hours below 20° or above 26°
  } }, "floor-fails": { … }, … }
}
```

The app works out the runs on screen itself and needs the file for the spread of the five recordings and the sums over all days. A file
that is missing, not complete or made with other assumptions is not used. The tests that replay the recordings compare every value.

If the model has to change, change `src/data/tables.ts` and this page first, then the generator and the app.
