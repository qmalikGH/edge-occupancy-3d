# Viewer notes

How the 3D view is put together, so changes do not have to rediscover it. Code: `src/viewer/`.

## Scene structure

- Model frame (x east, y north, z up) → three.js `(x, z, −y)`. The glb already is Y-up; only catalogue data is
  converted (`toThree`).
- `EdgeScene.load` sorts glb nodes by name: `Etage_NN` shells and `Etage_NN_Innen` interiors go into one group
  per floor; `Atrium_*` nodes are split into glazing and interior pieces. The viewer depends on these names and
  on the extra `z_max`, and on the materials `R_Glas`, `R_Glas_Innen`, `R_Glas_Atrium`, `R_Leuchtdecke`,
  `R_Lampe`, `R_Parkett`, `R_Raumboden`, `R_Wand`, `R_Kern`, `R_Atriumboden`, `R_Holz`.
- Desks and rooms are `InstancedMesh`es built from the catalogue, one pair per floor, coloured per state via
  `setStates` (`STATE_COLOR`; a closed floor's places are dark slate `#475569`, rooms a little lighter like all rooms). Interior materials are shared across floors; that is fine because only one interior is visible
  at a time.
- Views: `building` (everything), `exploded` (floor groups offset by `GAP`, atrium hidden), `floor n` (shells
  below n, interior and desks of n, atrium pieces with `z_max` below the open floor).
- Orthographic camera, `OrbitControls`, `NeutralToneMapping` (AgX washed out the state colours).
- `PCFSoftShadowMap` no longer exists in three 0.187 – use `PCFShadowMap`.
- Picking: a pointer-up closer than 5 px to the pointer-down counts as a click. Hidden shells are left out; in the temperature view
  its blocks take their place. The atrium glass counts in the building view only.
- The real sun comes from the south, so a north-west camera sees shaded façades by day; that is intended
  (realistic), the hemisphere light keeps them readable.

## Day and night

- The app keeps the clock in minutes (data slot = minute ÷ 30). `sun.ts` gives the real sun position over the
  site for a date and time and turns it into a `Daylight` (direction, sun, warmth, night 0…1).
- One directional light is the sun by day and the moon by night: direction, colour and strength blend over
  twilight, shadows get softer at night (`shadow.radius`). The shadow camera covers the whole island.
- Night-only lights: a weak pink rim light from the opposite side, two warm point lights in the atrium (model
  (2, 0, 9) and (−12, 4, 26)), and warm light pools on the ground under the 25 street lamps. The pools are
  additive discs (`look.ts › lanternPools`), not real lights, to keep the frame rate.
- Windows: every floor shell has its own copies of `R_Glas`/`R_Glas_Innen`, so floors can glow on their own. At
  night all windows glow at 35% of full strength, busy floors (people or cleaning) up to 100%. A floor closed in the
  shown run (`setClosedFloors`, by the fixed rule, the AI or the visitor) has no base glow: it stays dark, lit only while
  the cleaning crew is there. A floor without power (a disturbance) stays dark even then.
- Desks and rooms glow in their state colour after dark (`glowInInstanceColour`, an `onBeforeCompile` patch).
- With a floor open, atrium light and bloom go down so the desk colours stay readable.

## Backdrop and reflections

- Background: a radial gradient painted on a small canvas (`look.ts › Backdrop`), light and calm by day,
  `#0b1030` → `#04050d` at night; the dark edge works as a soft vignette.
- Reflections: `RoomEnvironment` by day; at night `nightEnvironmentScene` (a blue sky band, small warm lights, a
  pink accent and a moon placed where the water reflects the sky in the default view). The switch happens at
  night = 0.5, where both intensities are 0, so it does not pop. Water: roughness 0.08, darker and more
  reflective at night. This is a stylised look, not a physical sky.

## Post-processing

`look.ts › createPost`: RenderPass into a multisampled HalfFloat target → GTAOPass (ambient occlusion) at half
resolution → UnrealBloomPass (high threshold, so only windows, lamps and the lit ceilings glow) → OutputPass
(tone mapping and colour space). Transparent meshes and objects with `userData.noAO` are hidden from the
ambient-occlusion pass. Bloom and AO strength follow `night`.

## Rendering on demand and frame rate

- The scene renders only while something changes. `invalidate()` asks for a few frames; orbit controls,
  animations and every public setter call it. Anything new that changes the picture must call it too.
- After loading, frames are timed (`quality.ts › FrameProbe`, pure and unit-tested): the first three are skipped
  (shader compilation), the verdict comes after 60 frames or 2 seconds, whichever is first. Slower than 28 ms
  per frame → ambient occlusion off and test again; still slow → pixel ratio 1. Slower than 100 ms (under
  10 fps) → both at once. A hidden tab restarts the test. `?ao=0` / `?ao=1` force ambient occlusion off / on
  (no test then). Measured on a desktop GPU: about 3 ms per frame with AO, 2 ms without. With software
  rendering (headless Chromium, no GPU) the fallback is done 4.7 s after the model appears; before it took
  112 s. Not yet tried on a laptop without a dedicated GPU.

## When WebGL is missing or lost

- three.js throws when it cannot get a WebGL 2 context. `EdgeViewer` catches that, shows
  `public/og-image.jpg` with a short message and a reload button inside `.viewer`, and reports
  `onUnavailable('unsupported')`; the app then hides the loading text, the view buttons, the hint and the legend. The switch to the
  temperature view stays: the floor list follows it.
  Header, side panel, time controls and footer keep working. Try it with Chromium started with
  `--disable-gpu --disable-3d-apis`.
- A context lost at runtime (`webglcontextlost`, e.g. after sleep or a driver reset) shows the same picture with
  "The 3D view stopped" (`onUnavailable('lost')`). three.js could restore the context, but the environment maps
  would be gone, so the message offers a reload instead. Try it with
  `canvas.getContext('webgl2').getExtension('WEBGL_lose_context').loseContext()`.

## Temperature view

- `setTemperatures(list)` switches it on and recolours it, `null` switches it off (`heatView.ts`). Every wing with a temperature is a plain
  block (its outline from the catalogue, extruded to the storey height minus 0.35 m) in the group of its floor, so it moves with the
  exploded view; the facades of these floors are hidden. An open floor gets a coloured plate per wing, and desks and rooms take the
  colour of a free desk. The blocks are built once at load; afterwards only material colours and visibility change.
- Colours must match the scale (`heat.ts`: 22° to 28° in half degrees, one hue, equal steps of lightness). So the blocks are not lit
  (`MeshBasicMaterial`), `setMood(…, plain)` turns bloom and ambient occlusion down to zero without touching the frame-rate probe's
  switches, the atrium glass in front of them is hidden, and `beforeToneMapping` undoes the neutral tone mapping. That only works for
  colours whose brightest channel stays below 0.76 (linear); a test checks it. Measured on captured images, by day and by night:
  within 1 of 255.
- Labels and floor list show degrees for the time on the clock, not for the busiest half hour of the day.

## Floor labels

- In the exploded view each floor gets a small HTML label beside it (`setFloorLabels`; text, value and mark come
  from the app, the same as the floor list). They live in `.floor-labels` inside the viewer and are moved by
  `placeLabels` whenever a frame is drawn, so rendering stays on demand.
- Placement (`labels.ts`, pure and tested): at load the convex hull of all floor shells seen from above is taken
  once (the tower outline). Each frame it is lifted to every floor's mid height plus its exploded offset and
  projected; the label sits at the outline's left tip, in one column 10 px left of it. Using one outline keeps the
  labels evenly spaced although the two top floors are smaller. When the view turns and another corner becomes the
  leftmost, the points that are nearly as far left are blended, so the labels glide instead of jumping.
- Labels are hidden in the other views, when two floors are closer than 14 px on screen (phones, while the floors
  slide together) and when the WebGL context is lost. A click opens the floor. They are hidden from screen readers
  and the keyboard; the floor list has the same content.

## Framing

- The building view fits the whole island with a margin, for any rotation around the building (`fitIsland`).
- The app reports how much of the view is covered by the legend and time panel (`setInsets`); the picture is
  shifted up with `setViewOffset` and fitted into the free part. On phones those controls sit below the view.
- Pan is off (the pivot stays in the building), zoom cannot go much further out than the fit, and the camera
  cannot look from below the base.

## The start page (`index.html`, `src/scene/`)

Everything above is about the viewer of the app (`explore.html`). This is a second, smaller one, `src/scene/SceneView.ts`; `EdgeScene.ts` is not involved. It shares `look.ts`, `quality.ts` and `sun.ts`.

- One canvas behind both halves, one camera, one post-processing chain of the size of one half. `draw` renders twice, with viewport and scissor at the place of
  each half's `.stage` element; so side by side or stacked is only CSS. Both stages must have the same size.
- What differs between the halves exists twice (people, blinds, bands of warm air, cooling units) or is set right before its half is drawn (`prepare(side)`: lamps, heat).
  Building, furniture and surroundings are shared.
- It starts as the closed model. When it opens, facades, glass, ceilings and the atrium go (`shell`) and the floors glide apart; the roof parts belong to the storey above.
- `FarFloor.ts` is a floor in the whole building: the same rooms, desks and people as from close by (`placements.ts`), with the simple parts `Far_*` of the kit. Its
  ground is paler than from close by, so that only heat is a strong colour, and gets darker with less light, because one cannot see the lamps from there.
- `ground.ts` builds ground and walls for both versions. Everything of one material on a floor is one mesh (six for the walls): as single parts they cost half of every picture.
- The cooling units stand in front on the roof of the east wing; the ones that stop get dark, with a red cross; the crosses face
  the camera, and from far away they meet in one large one (`raiseCrosses`).
- Warm air (`air.ts`): one silky band per storey, three storeys for half of the usual air, six for the usual amount, nine with open windows. They cross the facade that
  faces the camera and leads across the picture, and turn about their length towards the camera. Not red, which means "too hot"; no particles.
- Posts, heads, panes and blinds of an outer wall are there only while one looks at them from inside (`ground.ts › turn`), so they never hide people. `walls.ts › outerWalls` picks them
  by direction *and* size: an inner side between two wings faces the same way as an outer one.
- Shadows are redrawn only when the sun has moved ten minutes or the floors move, once for both halves: what casts one has the same shape in both. Blinds and the simple
  people cast none; if that changes, each half needs a shadow map of its own.
- There is one loop, in `page.ts`: clock and counters first, then `SceneView.frame`, so both appear together. Frame times are measured again when the building has opened
  and when a floor is there. A camera on its way arrives even if the visitor turns the building meanwhile.
- Camera, gliding and the story use the same small time steps, so a pause or a hidden tab stops all of them together. The visitor gets the camera by dragging or zooming,
  not by a click; on phones a finger going up or down scrolls the page.
- Slow computers: ambient occlusion off, pixel ratio 1, then, below 20 pictures a second, single pictures. With software rendering one takes about 1 s
  at 1440 × 900, about one a second or fewer is shown, and clock and counter wait for it (`due`), so they never contradict the picture.
- Keyboard: the menu "Look inside" opens any floor; left and right turn the building, up and down change the floor, Enter goes from one group of desks to the next, Escape one step back.
- Without WebGL, or when the 3D view is lost, `page.ts › goFlat` shows one still picture per half (`assets/still-left.webp`, `still-right.webp`, and `still-open.webp` for the left one with the windows open: screenshots of the stages
  at 14:30 after a failure at 10:05, 693 × 565, without the labels). Clock, counters, sentences and result go on. Redo them when the look changes.
- In `npm run dev`: `__scene.capture()`, `__scene.frameTime()`, `__scene.visiblePeople()`, `__step(seconds)`, `__story()`.

### The floor looked at (`NearFloor.ts`)

Any of the 13 office floors, loaded when it is opened (about 100 kB of light per floor); until then, and without its files, the simple version stays. `setFloor(level)` closes the
building below it (the model's facades) and shows it on top; a click on it looks at one place from close by. There is one at a time, the last one is freed.

- `placements.ts` says what stands where (chairs, lamps, windows, railings, meeting tables, plants). `npm run scene` writes the same list to
  `model/Daten/scene_floors.json`, and `model/Skripte/build_kit.py` calculates the soft light under exactly these things. Changed one? Run both.
- `kit.glb`: things that look along −z and stand on y = 0. Materials called `Tint_*` are white and get a colour per person. A person is nine parts, each an
  `InstancedMesh`; `people.ts` (pure) gives looks and poses, `NearFloor.move` places the parts. Left arms are mirrored geometry.
- The floor's shader mixes oak and carpet (a mask drawn from the placements), multiplies by the light of the sky and adds that of the lamps (two grey pictures,
  seen from above, corners in `BOUNDS`). Above 26° it turns red with stripes; that belongs to the wing, as everywhere.
- Furniture exists once. `prepare(side)` sets lamps, heat, blinds and which people are visible before a half is drawn. Both halves use the same shadows:
  the people sit at the same desks; arms, paper and slats, which differ, cast none. Only the shadow of a body that leans back from the heat is a few centimetres off.
- Warm air comes in at one, two or three of three places along the walls (`air.ts › spotsAt`), in the same bands as on the whole building.
- `views.ts` says what is there in which view (pure, tested).
- Phones get a shadow map of 2048 instead of 4096 pixels; the light pictures and the mask have one channel.
- Windows have a parapet all round; posts, glass and slats appear only where one looks at them from inside.
- The small light pictures of all floors are one sheet (`floors-sky.webp`, `floors-lamps.webp`; `ground.ts › placeInSheet`).
- Frame: 3 to 5 ms for a floor, 5 to 7 ms for the whole building at 1440 × 900 (RTX 4070 SUPER), about 1 s with software rendering.

## Development helper

In `npm run dev` only, `window.__edge.capture()` renders one frame and returns it as a PNG data URL. The README
images were made with it (canvas only, cropped to the area above the time panel). In the Claude desktop app's
browser pane, screenshots can show a stale canvas; to check the 3D view there, put the captured image (and a copy of
`.floor-labels`) over the viewer and take the screenshot of that.

`public/og-image.jpg` (link preview and the picture shown without WebGL, 1200×630) was made the same way: start
view at 21:30 with `?ao=1`, `setInsets(0)`, camera zoom 1.2 × the island fit, captured at a 1520×796 view and
pixel ratio 1.5, scaled down, with one line of text at the bottom ("Simulated data · not affiliated …" and the
3DBAG / OpenStreetMap credits, Inter). Redo it when the look of the night view changes; keep it under 300 kB so
messengers show it.

`public/og-start.jpg` (link preview of the start page, 1200×630): the page itself at that size at 14:10 after a failure at 10:05, with larger type, without buttons and
labels, and with the notice and the credits in a line at the bottom. Below 300 kB, too (a test checks both).
