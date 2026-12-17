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

Names are German because the model scripts are. `src/data/manifest.ts` and `src/viewer/EdgeScene.ts` are the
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

### From events to half-hour states (`src/data/derive.ts`)

- A slot is **booked** when a booking covers at least half of it.
- A slot is **used** when sensor presence adds up to at least half of it.
- Any sensor gap in a slot makes it **no data**.

| Code | State | Booked | Used |
|---|---|---|---|
| `0` | free | no | no |
| `1` | booked and used | yes | yes |
| `2` | booked, not used (no-show) | yes | no |
| `3` | used without booking | no | yes |
| `-` | no data | – | – |

A booked desk whose owner is out for lunch therefore shows `2` for that half hour – that is what a desk sensor
would report. A **whole-day no-show** is a desk booking without any presence at that desk on that day.

KPIs (desks only, rooms are never mixed in), see `src/data/occupancy.ts`:

- booking rate = booked desks / desks with data
- utilisation = used desks / desks with data
- no-show rate = no-shows / booked desks
- peak = highest utilisation of the day

The side panel shows them for the selected half hour. When no desk in the whole building is booked or used in it
(nights, early mornings), it shows them for the building's busiest half hour of the day instead and says so
(`reportSlot` in `src/data/occupancy.ts`); the 3D view keeps showing the selected time. With a floor open the
figures are that floor's at the building's busiest half hour, so the floor's own "peak today" can name another time.

### Whole-day counts and the floors-needed rule

`deriveOccupancy` also counts, for every open day and floor, from the events (not from the half-hour states, so a
desk whose sensor delivered nothing still counts as booked): booked desks, used desks, booked desks nobody used all
day (desks with a sensor gap left out) and booked desks with a sensor gap (`OccupancyDay.floorCounts`).

Floors needed (`src/data/floorsNeeded.ts`), for the office floors (the floors with teams, levels 2–14):

1. booked = office desks with a booking that day;
2. needed = booked × 1.2, rounded up, at most all office desks (`FLOOR_BUFFER`; 20% for people who come without
   booking);
3. open floors = the fewest floors with at least that many desks; among equals the one with the most bookings on
   it, then more desks, then the lower floors.

The rule uses only the bookings, which are known in the morning. The desks really used that day are shown next to
it as a check afterwards. On the simulated data no open day has more used office desks than the open floors hold.

If the model has to change, change `src/data/tables.ts` and this page first, then the generator and the app.
