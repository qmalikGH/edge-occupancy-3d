# Model requests

`public/edge.glb` and `public/manifest.json` are written by the Blender scripts in `model/` (`export_glb.py`). Do
not edit them by hand. If the app needs something from the model, add a line here; Q takes it to the Blender
session, which works in `model/` and opens its own pull request.

| Date | Request | Status |
|---|---|---|
| | English node and key names (currently German) | open, optional |
| | Solar panels without module grid | done in model v6 (module rows) |
| | Atrium furniture is blocky | open, cosmetic |
| 2026-11-15 | Model looks cheap: endless flat map, hair-thin fins, sharp edges | done in model v6 (island on a base, chunky facade, bevelled edges, 70 trees, street lamps, wavy water). Viewer look still to do, see Q's brief |
