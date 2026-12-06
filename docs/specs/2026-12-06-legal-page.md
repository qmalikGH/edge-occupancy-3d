# Legal notice and privacy page

Status: implemented · Date: 2026-12-06 · Branch: `claude/confident-planck-pcitm3` (name set by the cloud session)

> Q asked whether the site needs an Impressum (2026-12-06). After the answer (very likely yes: name and address
> under § 18 (1) MStV, and a privacy policy because Vercel processes IP addresses and the visitor count runs),
> Q approved the proposal in chat ("ja passt") and chose in the interview: English, visitor count without a
> consent banner, a production build fails without the data, implement in this session.

## Goal

The footer links to a plain page with a legal notice (Impressum) and a privacy policy (Datenschutzerklärung).
The operator's name, address and email appear on the live site but are never in the repository: Q enters them
in the Vercel project, and the build fills them in.

## Why

The site is on Q's CV and addressed to employers, so it no longer serves purely personal purposes; § 18 (1) MStV
then asks for name and address, and whether § 5 DDG applies to an application portfolio is disputed. A privacy
policy is needed in any case: the site is public, Vercel processes IP addresses, and Vercel Web Analytics counts
visitors. The repository is public, so an address committed once would stay in its history for good.

## Scope

- In:
  1. **`legal.html`**, a second static page next to `index.html` (no React, no three.js, no analytics script),
     English with the German terms in the headings: "Legal notice (Impressum)", "Privacy policy
     (Datenschutzerklärung)". `noindex`, so search engines do not list the address. A link back to the 3D view.
  2. **Operator data from the environment:** `IMPRINT_NAME`, `IMPRINT_ADDRESS` (lines separated by a line break
     or `|`), `IMPRINT_EMAIL`, read at build time and HTML-escaped. A production build on Vercel
     (`VERCEL_ENV=production`) stops with a clear message when one is missing, so the old version stays online.
     Every other build (preview, CI, local) shows a visible "[not set: …]" placeholder. An email that is not an
     address stops every build.
  3. **Privacy policy content:** controller (the person in the legal notice); in short (no cookies, nothing
     stored in the browser, no forms, nothing loaded from other providers than Vercel); hosting by Vercel
     (server data, Art. 6 (1) (f) GDPR, USA and the EU-U.S. Data Privacy Framework); Vercel Web Analytics
     (what is stored, the daily hash, how to avoid being counted); the GitHub link; the rights under
     Art. 15–18, 20, 21 and 77 GDPR; date of the last update.
  4. **Footer:** "Built by qmalikGH · Legal notice · Privacy", the last two linking to the page's sections. Also
     visible when WebGL is missing (the footer is part of the side panel), and at the bottom of the loading and
     error screens.
  5. **Build:** `vite.config.ts` builds both pages and fills in the data; the link-preview tags (canonical,
     `og:url`, images) stay on `index.html` only.
  6. `.gitignore` gets `.env`, so a local file with real values cannot be committed by mistake (`*.local`, the
     place the README recommends, is already ignored).
  7. Docs: README › Put it online (the three variables, where to set them, what happens without them), ROADMAP
     step 6, CLAUDE.md layout.
- Out (explicitly not part of this change):
  - Consent banner (Q chose none); phone number; a second language; a custom domain.
  - Legal review. The texts are a careful draft, not legal advice; Q may compare them with a free generator.

## Files and interfaces

- `legal.html` (new): the page, with the placeholders `<!--imprint:name-->`, `<!--imprint:address-->` and
  `<!--imprint:email-->`.
- `src/legal/imprint.ts` (new, pure): `imprintFrom(env)` reads and checks the variables, `renderLegal(html,
  imprint)` fills in the placeholders and fails if one is missing from the page. `src/legal/imprint.test.ts`.
- `vite.config.ts`: second build input; plugin `edge-legal-page`; `linkPreview` skips `legal.html`.
- `src/App.tsx`, `src/styles.css`: footer links; links on the loading and error screens.
- `.gitignore`, `README.md`, `docs/ROADMAP.md`, `CLAUDE.md`.
- Vercel project (Q): environment variables `IMPRINT_NAME`, `IMPRINT_ADDRESS`, `IMPRINT_EMAIL` for Production
  (and Preview, if previews should show them).

## Plan

1. `src/legal/imprint.ts` with tests: reading, checks, escaping, placeholders, production rule.
2. `legal.html` with the texts and a small inline style in the app's colours.
3. `vite.config.ts`: both pages as build inputs, the legal plugin, link-preview tags only on `index.html`.
4. Footer links; `.gitignore`.
5. Checks below in the browser and with builds; docs; independent review with the `reviewer` subagent; commit.

## Done when

Checks Claude can run itself, each with a pass/fail result:

- [x] `npm run typecheck`, `npm test` (53 tests) and `npm run build` pass
- [x] A build with made-up values (`IMPRINT_NAME=…` etc.) puts them, escaped, into `dist/legal.html`; a `<`
      in a value arrives as `&lt;`; the address shows one line per part
- [x] `VERCEL_ENV=production` without the variables stops the build and names the missing ones; with them it
      passes; a plain build shows the "[not set: …]" placeholders; an invalid email stops the build
- [x] `dist/legal.html` has `noindex` and no canonical or `og:url`; `dist/index.html` still has them with
      `SITE_URL`
- [x] In the browser (production build): footer links open the right sections; the page reads well at desktop
      and phone width, no horizontal scrolling; "Back to the 3D view" returns; the page loads nothing from
      other hosts and sets no cookies
- [x] With WebGL switched off the footer links are still there
- [x] A git-ignored `.env.local` feeds local builds
- [x] The loading screen and the "Could not start" screen show the two links; the link opens the legal notice

What Q looks at in the browser:

- [ ] After entering the three variables in Vercel and merging: the live page shows his data correctly

## Boundaries

- Hard rule 2: badge and attribution stay; the page repeats that the data is simulated and that the project is
  not affiliated with the building's owner, operator or tenants.
- Hard rule 4: no real name, address or email in the repository, in tests or in commit messages; tests and
  checks use made-up values.
- Hard rule 5: `public/edge.glb` and `public/manifest.json` are not touched.
- Hard rule 6: push and pull request only because Q asked for this change to go the usual way (branch, PR, he
  merges).

## Open questions

- Whether Vercel's data processing addendum covers the Hobby plan is not clear from Vercel's documents; the
  page therefore does not claim one. Q can ask Vercel for confirmation.
- Whether cookie-free analytics needs consent is disputed (German supervisory authorities lean no, EU
  guidelines lean yes). Q chose no banner; the page describes the counting openly.
- § 5 DDG may also ask for a second quick contact channel besides email; not added (Q's decision if wanted).

## Review notes

Reviewer subagent on `git diff origin/main...HEAD` (commit 25d4c56), 2026-12-06. It built every variant in a
scratch copy (plain, production with and without values, made-up values with `<>&"`, invalid email, `SITE_URL`)
and ran the 53 tests; no browser. No must-fix findings.

Applied anyway (small, inside this change):

- `vite.config.ts` imported `./src/legal/imprint` without an extension, which made every Vite and Vitest run
  print a warning about the next major's config loader. Now `./src/legal/imprint.ts`, with
  `allowImportingTsExtensions` in `tsconfig.json`; the warning is gone.
- "stores nothing in your browser" was not backed for Vercel's live analytics script (only checked locally,
  where the script is missing). Removed; the page still says that no cookies are set, which Vercel documents.
- The loading and error screens had no footer, so no legal links. Both now show them.
- `.gitignore` also ignores `.env.*` (Vite reads `.env.production` and the like).
- Tests: address lines are escaped; the real `legal.html` keeps every placeholder, `noindex` and no link-preview
  tags (55 tests).
- README and CLAUDE.md: the test descriptions mention the legal page; README says an invalid email stops every
  build.

Not checked: the live analytics script's use of browser storage (Q can look in DevTools › Application on the
deployed site).
