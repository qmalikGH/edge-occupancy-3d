# <Title>

Status: draft · Date: YYYY-MM-DD · Branch: `<type>/<slug>`

> One spec per change. A brief handed over from another chat (for example the Blender session) is a spec too.
> Copy this file to `docs/specs/YYYY-MM-DD-<slug>.md`. Status goes draft → approved (by Q) → implemented.

## Goal

What a visitor of the app sees or can do afterwards. Two or three sentences.

## Why

The problem this solves, in Q's words.

## Scope

- In:
- Out (explicitly not part of this change):

## Files and interfaces

Files that will change, new files, and anything other code relies on (table columns, model node names, props).

## Plan

Filled in by the implementing session before any code is written, approved by Q. Numbered steps, each small
enough to check.

## Done when

Checks Claude can run itself, each with a pass/fail result:

- [ ] `npm run typecheck`, `npm test` and `npm run build` pass
- [ ] ...

What Q looks at in the browser:

- [ ] ...

## Boundaries

Hard rules from `CLAUDE.md` that matter for this change, files that must not be touched.

## Open questions

## Review notes

Filled in by the fresh-session review: findings, what was fixed, what was left and why.
