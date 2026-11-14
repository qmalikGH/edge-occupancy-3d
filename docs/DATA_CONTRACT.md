# Data contract

Three files in `public/` drive the app. The first two come from the model pipeline, the third from the
occupancy generator (roadmap step 2; until then `src/data/testdata.ts` produces the same shape in memory).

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
| `Gelaende`, `Strassen`, `Radwege`, `Gehwege`, `Gleise`, `Wasser`, `Gruen`, `Baum_NNN`, `Nachbar_*` | Surroundings | `hoehe_m` on neighbours |

Desks are **not** in the glb. The viewer draws them from the catalogue so it can colour them.

Materials are named `R_*` (e.g. `R_Fassade`, `R_Glas`, `R_Glas_Atrium`, `R_Solar`, `R_Holz`). `R_Glas_Atrium`
is the only transparent one; `R_Leuchtdecke` and `R_Lampe` are emissive.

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

## Occupancy (`public/occupancy.json`, to be generated)

```jsonc
{
  "synthetic": true,
  "generated": "2026-11-20T10:00:00Z",
  "slots": ["08:00","09:00", … ,"18:00"],
  "days": [{ "date": "2026-11-09", "label": "Mon", "states": { "E05-W-T013": "01111111100", … } }]
}
```

One character per slot and place:

| Code | State | Booked | Sensor says used |
|---|---|---|---|
| `0` | free | no | no |
| `1` | booked and used | yes | yes |
| `2` | booked, not used (no-show) | yes | no |
| `3` | used without booking | no | yes |
| `-` | no data | – | – |

KPIs (desks only, rooms are never mixed in), see `src/data/occupancy.ts`:

- booking rate = booked desks / desks with data
- utilisation = used desks / desks with data
- no-show rate = no-shows / booked desks
- peak = highest utilisation of the day

If the format has to change (more days make the file large), change the contract here first, then the code.
