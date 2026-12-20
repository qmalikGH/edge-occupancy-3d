# The cooling breakdown becomes the start page

Status: approved by Q on 2026-12-20 (with the licence), implemented · Date: 2026-12-20 · Branch: `feat/building-manager` (together with the scene it puts online)

## Goal

Whoever opens the site's address sees the scene "the cooling breaks down" in two 3D buildings. The app as it is today stays complete, one click away, at
`/explore.html`.

## Why

Q found today's start page hard to understand: what the AI does, what one can do, how to tell good from bad. The scene is understood in a minute. Decided by Q on
2026-12-20.

## Scope

In:

1. **Addresses.** `/` is the scene, `/explore.html` is today's app, `/legal.html` stays. The app's only address setting is the test
   switch `?ao=`, which moves with it; an old link to `/` opens the scene.
2. **Ways between them.** Start page: a link "Explore the full simulation" in the header and, as a third choice, in the result at the end. App: "← The two
   buildings" in its header. The legal page leads back to `/`.
3. **What a public page needs.** On the start page: the project's name and one sentence on what this is; the "Simulated" notice as today; the credits; the author; legal
   notice and privacy; the cookie-free visitor count the privacy policy describes; an icon; title and description; no `noindex`.
4. **Link preview.** The start page gets a picture of its own (both buildings, left calm, right red, 1200 × 630, "Simulated data" in it); the app keeps today's
   `og-image.jpg`, which is also its picture without WebGL. Each page names its own address as canonical.
5. **It starts by itself.** Today the units only break after 40 seconds if nobody presses the button. On the start page they break after about ten, so that
   somebody who only looks sees the story, too. The button stays for the impatient and for "Again from the start".
6. **Two things for the eye** (proposed by Codex, recommended): the number after "Too hot for" larger; the red crosses on the roof larger while one sees the whole building.
7. **Licence** of the new things (people, furniture, patterns, light): CC BY 4.0 like the model, if Q agrees; then also in `ATTRIBUTION.md`.
   To be settled before the first push: the repository is public, so a pushed branch is published.
8. **README and docs** begin with the scene; a new picture at the top.

Out: an AI in the scene, more events, changes of today's app other than its address and the one link, moving it to React or sharing code between the pages.

## Files and interfaces

- `index.html` → `explore.html`, `scene.html` → `index.html` (moved with git, so their history stays). `vite.config.ts`: three inputs; title, canonical and picture per page.
- `src/scene/page.ts`, `scene.css`, `SceneView.ts` (crosses), `src/App.tsx` (link back), `src/legal/`: nothing but the test of the page list. `@vercel/analytics`: `inject` on the start page.
- `public/og-start.jpg` (new, below 300 kB). `public/edge.glb`, `public/manifest.json` and the recordings stay untouched.
- `.claude/hooks/verify.mjs`: the new page among the watched files. `README.md`, `CLAUDE.md`, `docs/ROADMAP.md`, `docs/VIEWER.md`, `ATTRIBUTION.md`.

## Plan

1. Move the pages, three inputs, links between them, per-page tags; a test on the built pages' heads (title, canonical, picture, no `noindex`). `legal.html` stays without preview tags and count, with `noindex`. What the app writes itself (notice, legal links) is checked in the
   browser.
2. Name, sentence, footer and visitor count on the start page; larger number and crosses; looked at on 1440 × 900, 1280 × 590, phone.
3. Preview picture with the credits in it, like today's; README, docs, licence.
4. Play the **built** site (`vite preview`), not only the development server: both pages, all links, floors loading, without WebGL, under a sub-path.
5. Review (Codex and an agent), one round of corrections, commit.
6. When Q says so: push and pull request. Vercel then makes a preview with an address of its own. **There Q tries a real phone and a laptop without a graphics card, and shows it to a
   few people who do not know the project.** Online for everybody only when Q merges. If something is wrong then: undo the
   merge on GitHub, or Vercel's "Instant Rollback"; nothing else depends on it.

## Done when

- [x] `npm run typecheck`, `npm test`, `npm run build` pass
- [x] In the built site `/` plays the whole scene and `/explore.html` works as before (floors, AI columns, disturbances, temperature); no console errors but those of the visitor
      count, which only answers on Vercel
- [x] First visit of `/`: at most 5 MB as transferred, measured in the built site with an empty cache until the end of the
      scene; floors one opens come on top and are measured, too (2.6 MB; a floor about 0.1 MB more)
- [x] Every page has the notice and leads to the legal page; the start page's preview tags are right with and without `SITE_URL`, also with a sub-path
- [x] Title, counter, both buildings and the newest sentence still fit on 1280 × 590 without scrolling
- [x] Looked at in the built site: loading error, reduced motion, without WebGL, phone; notice visible without scrolling, credits and legal links at the end of the page
- [x] Without a press the units break after about ten seconds
- [x] Nothing of the development helpers (`__scene`, `__step`) is in the built files

What Q looks at: the start page, the way to the app and back, the preview picture; then phone and laptop with the preview's address. At least four of five people who do not know the project can say after 30
seconds what happened, whom it hit and what was done.

## Boundaries

Hard rules 1 to 7. Above all: nothing scripted is called an AI; the notice and the attribution stay visible; no push, pull request or merge without Q. No paid call.

## Open questions

None. The licence of the new things is CC BY 4.0 (Q, 2026-12-20).

## Review notes

Checked as a draft on 2026-12-20 by Codex (GPT-6.3-Astra, reasoning high, read-only; first the goal alone, then the plan with the project). Taken in: the scene starts by itself, the
licence before the first push, what exactly is measured and checked, the way back. Not taken in: sending old links with `?ao=` to the app (a switch for tests, nobody shares it);
credits and legal links visible without scrolling on a phone (the notice is; today's app does it the same way).

The finished change was reviewed on 2026-12-20 by Codex (GPT-6.3-Astra, reasoning high, read-only, with pictures) and by one agent that played the built site. No serious findings. Taken in:
the link moved into the top line, because the bar wrapped and both buildings jumped when a floor was opened; the crosses always face the camera; the counter was cut off at tablet width; the
way back and the notice also while the app loads or fails; a test on the pages as Vite delivers them, and one on the figures of the run nobody presses for; wording in the README. Left as it
is: three small measuring functions stay in the built program, without access from the page. Left for Q, proposals by Codex: fold away the result at the end; "person-hours" instead of
"hours"; announce the automatic start on the red button.
