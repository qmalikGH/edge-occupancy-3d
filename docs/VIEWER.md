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

## The cooling failure (`cooling.html`, `src/scene/`)

Everything above is about the viewer of the app (`explore.html`). This page has a second, smaller one, `src/scene/SceneView.ts`; `EdgeScene.ts`
is not involved. It shares `look.ts`, `quality.ts` and `sun.ts`. Spec: `docs/specs/2026-12-24-start-page-you-decide.md`.

The page is a question: two of five cooling units fail at 10:00, what would you do? Four switches (blinds, less warm outside air, lights, windows)
work from 10:05; less air and windows exclude each other. One building shows the temperature at the time on the clock, a number and a curve say how
many people are too hot with the choice and if nobody reacts.

- **Modules.** `choices.ts` (pure): which switches are on, and the clock (the first view runs from 10:00 to 14:00, "Play the day" runs all of it, after
  8 s without input three switches go on by themselves, once, marked "One possible answer"; with reduced motion nothing moves by itself). `model.ts`:
  the calculation. `page.ts`: connects them with the page. `curve.ts`, `ramp.ts` (pure): the line in the chart and the colours. There is one loop, in
  `page.ts`: clock and numbers first, then `SceneView.frame`, so both appear together.
- **One canvas**, transparent, so the page's ground runs to the edges. Orthographic camera. The home pose is fitted to the corners of every storey's
  outline (`home`, `fit`), with room above for the label; so the whole building is in the picture at every size.
- **Model on paper.** Surroundings are removed by node name (`SURROUNDINGS`), materials of facade, glass, roof and furniture get pale, flat colours
  (`PAPER`), and the building has a soft shadow drawn from its footprint. No tone mapping and no glow, so floors have the colours of `ramp.ts`. Nothing
  in `edge.glb` or `manifest.json` changes.
- **Temperature is the only strong colour** (`ramp.ts`): pale up to 25.5°, straw towards 26°, orange to dark red above, with stripes above 26° so
  that it shows without colour (`ground.ts`; the legend has the same stripes). A floor never shows the other side of 26° than the count does.
- **It starts as the closed model.** Then facades, glass, ceilings and the atrium go (`shell`) and the floors glide apart; the roof parts belong to the
  storey above. `FarFloor.ts` is a floor in the whole building: the same rooms, desks and people as from close by (`placements.ts`), with the simple
  parts `Far_*` of the kit. `ground.ts` builds ground and walls for both versions; everything of one material on a floor is one mesh.
- The cooling units stand on the roof of the east wing; the two that stopped are dark, with a red cross that faces the camera (from far away one large
  cross, `raiseCrosses`). The label "2 of 5 cooling units have failed" is HTML, above the roof, with a line down to them (`anchor`, `page.ts`).
- Posts, heads, panes and blinds of an outer wall are there only while one looks at them from inside (`ground.ts › turn`), so they never hide people.
  `walls.ts › outerWalls` picks them by direction *and* size: an inner side between two wings faces the same way as an outer one.
- Shadows are redrawn only when the sun has moved ten minutes or the floors move. Blinds and the simple people cast none.
- Frame times are measured when the building has loaded, when it has opened and when a floor is there. Slow computers: ambient occlusion off, pixel
  ratio 1, then, below 20 pictures a second, single pictures; clock and numbers wait for them (`due`), so they never contradict the picture.
- The visitor gets the camera by dragging or zooming, not by a click; on phones a finger going up or down scrolls the page.
- Keyboard: on the building, left and right turn it, up or down opens the top floor and then goes through the floors, Enter goes from one group of
  desks to the next, Escape one step back. A click on a floor flies there.
- Without WebGL, or when the 3D view is lost, `page.ts › goFlat` shows `assets/still.webp` (the stage at 14:00 if nobody reacts, with its label, on a
  transparent ground). Switches, numbers, curve and the demonstration go on. Redo it when the look changes.
- In `npm run dev`: `__scene.capture()`, `__scene.frameTime()`, `__step(seconds)`, `__course`.

### The floor looked at (`NearFloor.ts`)

Any of the 13 office floors, loaded when it is opened (about 100 kB of light per floor); until then, and without its files, the simple version stays.
`setFloor(level)` closes the building below it (the model's facades) and shows it on top; a click on it looks at one place from close by. There is
one at a time, the last one is freed.

- `placements.ts` says what stands where (chairs, lamps, windows, railings, meeting tables, plants). `npm run scene` writes the same list to
  `model/Daten/scene_floors.json`, and `model/Skripte/build_kit.py` calculates the soft light under exactly these things. Changed one? Run both.
- `kit.glb`: things that look along −z and stand on y = 0. Materials called `Tint_*` are white and get a colour per person. A person is nine parts, each
  an `InstancedMesh`; `people.ts` (pure) gives looks and poses, `NearFloor.move` places the parts. Left arms are mirrored geometry.
- The floor's ground is the colour of its temperature; the oak and carpet of the pictures only give it grain (a mask drawn from the placements), with
  the light of the sky and of the lamps (two grey pictures, seen from above, corners in `BOUNDS`). Stripes above 26°, as everywhere.
- `views.ts` says what is there in which view (pure, tested).
- Phones get a shadow map of 2048 instead of 4096 pixels; the light pictures and the mask have one channel.
- Windows have a parapet all round; posts, glass and slats appear only where one looks at them from inside.
- The small light pictures of all floors are one sheet (`floors-sky.webp`, `floors-lamps.webp`; `ground.ts › placeInSheet`).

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

`public/og-start.jpg` (link preview of `cooling.html`, 1200×630): the page itself at that size at 14:00 with nobody reacting, as it opens. Below
300 kB, too (a test checks both). Redo it, and `src/scene/assets/still.webp`, when the look of the page changes.

## The twin (`index.html`, `src/twin/`)

A third view of the same building: one day that the visitor can change, seen from the south, where the entrance is. Spec:
`docs/specs/2026-12-25-twin-you-can-change.md`; data and rules: `docs/DATA_CONTRACT.md › The twin`.

- **Modules.** Pure, also run by Node (no parameter properties, no enums): `plan.ts` (entrance, lifts, canteen, what one can walk on), `ways.ts` (ways
  around things), `format.ts` (the file, changes), `climate.ts`, `sim.ts` (the day), `track.ts` (the record of a day), `course.ts` (clock), `story.ts` (cause and
  effect in words). With three.js: `TwinView.ts` (scene, camera, queues), `FloorView.ts` (one floor), `crowd.ts` (figures), `Streams.ts`, `Machines.ts`, `Facade.ts` (blinds,
  sunlight), `Sky.ts` (sun, clouds, rain, shadow).
  `engine.ts` runs the simulation, in `worker.ts` or, where a page may not start one, in the page; `page.ts` connects everything.
- **Two days at once.** The normal one is worked out once; every change works the whole day out again. The page goes on showing the old day until the new one has
  passed the clock by five minutes. Every picture is a function of the time, so one can jump anywhere.
- **Streams** (`Streams.ts`): one ribbon per piece of way and direction, width by people per minute, marks move the way they go; drawn through floors
  and walls, in the shader, from a texture with one number per piece. Below them, grey, the normal streams where they were clearly stronger.
- **Queues:** a block in front of the lifts from three people on, blue to red, with a number from eight on.
- **People** are figures only where they sit, in the lift one looks at, and in front of it. Too warm: reddish shirts. Nobody walks one by one.
- **Floors** turn orange from about 25.5° and red towards 30°, pale blue below 19.5°, each wing on its own (`FloorView.ts › feels`); closed ones are grey. Light per wing: on while somebody is there and a while longer.
- **Machines** (`Machines.ts`): units and pumps are larger than in reality, or one would not see them. From far away pumps are simple; the
  model with 27 parts (`assets/pump.glb`, 1.1 MB, our own design) loads when somebody first goes to a pump. It is cut open by a clipping plane. An opened unit
  loses its case, and the units in front of it are left out. The lift one looks at gets ropes, counterweight, wheels, drive and landings.
- **Outside** (`open(false)`): the closed model of `edge.glb` in paper colours. Every floor has windows of its own (`Facade.glaze`, in the shader): temperature per
  wing, blinds, closed, light at night, and the pointer. Cooling units, pumps and the pipes between them stay, lifts and the streams indoors do not. Going to a floor or a lift opens the building, going
  back closes it again. Floor numbers are left out where there is no room (phones).
- **Weather** (`Outdoors`, `weatherCard.ts`): the view takes it at once, the temperatures follow when the day is worked out (the slider waits 0.14 s).
  Sun, its path and the clouds hang behind the building like a backdrop in pixels: right is where the sun's direction points on the page, up is its height, scaled
  so that the summer noon stands above the roof. Light, sunlight on the floors and the shadow use the real direction. The page's ground takes the colour of the
  weather (`page.ts › sky`). Clicking the sun or the button under the clock opens the card; the building makes room for it (`reframe`).
- **Blinds** come from `climate.ts › blindDown`, the same function as for the temperatures: per direction a wall faces. Sunlight falls in where none is down.
- **Boiler:** a cabinet of boxes with flames as high as it works; its pipe is orange while somebody needs warmth. A leak leaves a puddle that grows.
- **Looks** (`Subject`): building, floor, machine. After a change the camera goes back to the building by itself.
- **Clock:** slow while many people are on the way (26 s of the day per second), quick while little happens (150 s); 4 s beside a lift, 60 s beside a pump, 110 s beside the boiler.
- The gap between the floors is chosen so that the open building fills the page (`chooseGap`); `page.ts › insets` says what the words at the edges need, on a
  phone as much as the words are high. Two more layouts: up to 760 px wide (a phone), and up to 540 px high (a phone held sideways, a strongly zoomed page).
- The story at the left shows as many steps as fit above the time line, three on a phone; what happens to people stays longest (`story.ts › shorten`).
- Opening a machine or a floor puts the keyboard on the card's title, so that a screen reader reads it; going back puts it on the picture.
- No shadow map (the shadow on the ground is the footprint, drawn out along the sun); ambient occlusion goes first on slow computers, then pixels. The page's own ground is the daylight outside:
  it shows through the picture, so `TwinView` changes the last pass to convert partly transparent colours correctly. Look at both ways of drawing (`fine`) after a change.
- Canteen, counter, reception and canopy are drawn by `FloorView.ts › groundFloor`; pumps, pipes and lift works by `Machines.ts`. None is in `edge.glb`.
- In `npm run dev`: `__twin.manual()`, `__twin.step(seconds)`, `__twin.seek(second)`, `__twin.look(subject)`, `__twin.change([{ thing, which, to }])`,
  `__twin.weather({ high, sky, season, blinds })`.
- `public/og-twin.jpg`: the page at 1200×630 at 14:00 with pump 1 stopped at 09:10, with the credits in the footer. Redo it when the look changes; below 300 kB.
