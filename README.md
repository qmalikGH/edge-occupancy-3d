# Edge Occupancy 3D

Interactive 3D view of **simulated** workplace occupancy in a model of The Edge, Amsterdam.

![Building view](docs/screenshot-building.png)
![Open floor with desk states](docs/screenshot-floor.png)

> **Simulated data.** The building's outer shape comes from open geodata. Everything inside – floor layout,
> desk numbers, bookings, sensor readings – is invented. This project is not affiliated with the building's
> owner, operator or tenants.

## What it does

- Rotate the whole building, pull the 15 floors apart, open a single floor.
- Every desk and meeting room is coloured by state: free, booked and used, booked but not used (no-show),
  used without booking.
- Browse eight weeks of working days and pick a half hour; KPIs (utilisation, booking rate, no-show rate, peak)
  follow the current view. Public holidays are greyed out, special days are marked.
- Click a desk or room to see its day at a glance, and for a desk its team and team days.

Status: steps 1 and 2 of the roadmap (viewer, occupancy generator). See [docs/ROADMAP.md](docs/ROADMAP.md).

## Run it

Requires Node.js 22.18 or newer (the generator scripts are TypeScript run directly by Node).

```bash
npm install
npm run dev        # creates public/occupancy.json, then serves http://localhost:5173
npm test           # checks the KPI maths and the patterns in the generated data
npm run build      # creates the data, type-checks, static site in dist/
npm run generate   # only (re)create public/occupancy.json
```

## How the occupancy data is made

Every value is invented by [`tools/generate.ts`](tools/generate.ts) from a fixed seed: run it twice and you get
the same file, byte for byte. The simulation works with **people, not desks**, so the patterns come out of
their behaviour. All numbers below are round, made-up assumptions for a fictional hybrid office and live in
one file, [`tools/assumptions.ts`](tools/assumptions.ts).

- **Teams.** Each zone on the office floors (levels 2–14) is one team: 106 teams, about 2,100 people.
  A team has 1.2 to 1.5 people per desk, so not everybody fits in on the busiest days.
- **Weekdays.** On an ordinary day a team wants roughly 55% of its desks on Monday, 80% on Tuesday, 70% on
  Wednesday, 75% on Thursday and 30% on Friday.
- **Team days.** Every team has one or two fixed team days, mostly Tuesday to Thursday, when more people come.
- **People.** Everybody has two favourite days, comes more or less often than their colleagues, and has a
  usual arrival and leaving time that varies a little from day to day.
- **Booking.** 80% always book, 10% book now and then, 10% never book and just sit down ("used without
  booking"). Six in ten bookings cover the whole working day, the rest the person's usual hours.
- **Desks.** People book their usual desk; if it is taken, another desk of their team, then the nearest zone.
- **No-shows.** Per team 5–20% of bookings are not used at all – more on Mondays, Fridays and in the school
  holiday.
- **Lunch.** A desk sensor sees the desk empty while its user is at lunch, so a booked desk shows "booked, not
  used" for that half hour. The same holds before a late arrival or after an early departure.
- **Calendar.** Eight weeks, 6 April to 29 May 2026. Closed on Easter Monday, King's Day, Ascension Day and
  Whit Monday. Fewer people on Liberation Day, half as many on the bridge day after Ascension, and in the
  May school holiday many parents take the week off.
- **Guests.** Level 1 (conference and training) has guest desks without a team, mostly used without booking.
- **Meeting rooms.** Booked for 30–90 minutes (longer in large rooms and on levels 0 and 1), mostly
  mid-morning and mid-afternoon, and more often when their floor is busy. About 15% of room bookings are not
  used; now and then a room is used without booking.
- **Sensor gaps.** About one desk-day in 300 has no data.

What comes out (ordinary days, whole building): peak desk utilisation of about 68% on Tuesdays, 62% on
Thursdays, 57% on Wednesdays, 40% on Mondays and 18% on Fridays.

### Calibrated with an open dataset

Only the **shape of the working day** comes from real measurements: people counts from Building 59 at
Lawrence Berkeley National Laboratory ([dataset](https://doi.org/10.7941/D1N33Q), CC0;
[paper](https://doi.org/10.1038/s41597-022-01257-x)). From 170 ordinary weekdays (May 2018 to February 2019),
[`tools/calibrate.ts`](tools/calibrate.ts) derives the presence per half hour and fits a simple day pattern
to it: arrival around 08:45 (spread about an hour), leaving around 16:40, about a fifth leave in the late
morning, and 44% are away from their desk for lunch from about 12:05. The simulated day follows the measured
curve within about 2 percentage points on average. Only this summary is stored
([`tools/calibration.json`](tools/calibration.json)); the raw data are not part of the repository.

The weekday profile is deliberately **not** taken from Building 59: those counts are from before the pandemic,
when Fridays were only about 7% below an average day. In today's hybrid offices the gap is much larger, so the
weekday levels above are assumptions.

To repeat the calibration: download `Building_59.zip` from the dataset page, extract
`Bldg59_clean data/occ.csv`, then run `npm run calibrate -- "path/to/occ.csv"`.

## How it is built

| Part | Where | Notes |
|---|---|---|
| 3D model | `public/edge.glb` | Built by script in Blender from open data, see `model/` |
| Place catalogue | `public/manifest.json` | 1,644 desks and 192 rooms with id, position and outline |
| Occupancy generator | `tools/` | Simulation, assumptions, calibration; writes `public/occupancy.json` |
| Viewer | `src/viewer/` | three.js scene with a thin React wrapper |
| Data layer | `src/data/` | Types, catalogue and occupancy loaders, KPIs |
| UI | `src/App.tsx`, `src/styles.css` | Plain React and CSS |

Details: [docs/DATA_CONTRACT.md](docs/DATA_CONTRACT.md).

## Data sources and licences

See [ATTRIBUTION.md](ATTRIBUTION.md). In short: building outline and heights from 3DBAG (CC BY 4.0),
surroundings from OpenStreetMap (ODbL), time-of-day calibration from LBNL Building 59 (CC0).
Code licence: to be decided.
