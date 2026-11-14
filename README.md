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
- Pick a weekday and a time; KPIs (utilisation, booking rate, no-show rate, peak) follow the current view.
- Click a desk or room to see its day at a glance.

Status: step 1 of the roadmap (viewer with placeholder data). See [docs/ROADMAP.md](docs/ROADMAP.md).

## Run it

Requires Node.js 20 or newer.

```bash
npm install
npm run dev        # http://localhost:5173
npm run build      # static site in dist/
npm run typecheck
```

## How it is built

| Part | Where | Notes |
|---|---|---|
| 3D model | `public/edge.glb` | Built by script in Blender from open data, see `model/` |
| Place catalogue | `public/manifest.json` | 1,644 desks and 192 rooms with id, position and outline |
| Viewer | `src/viewer/` | three.js scene with a thin React wrapper |
| Data layer | `src/data/` | Types, catalogue loader, occupancy contract, placeholder data |
| UI | `src/App.tsx`, `src/styles.css` | Plain React and CSS |

Details: [docs/DATA_CONTRACT.md](docs/DATA_CONTRACT.md).

## Data sources and licences

See [ATTRIBUTION.md](ATTRIBUTION.md). In short: building outline and heights from 3DBAG (CC BY 4.0),
surroundings from OpenStreetMap (ODbL). Code licence: to be decided.
