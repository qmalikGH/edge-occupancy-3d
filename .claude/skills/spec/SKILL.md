---
name: spec
description: Explore the code read-only, interview Q, and write a spec to docs/specs/. First step of every change that does not fit in one sentence.
disable-model-invocation: true
---

Write a spec for: $ARGUMENTS

Do not edit any code while writing the spec.

1. Read `CLAUDE.md`, `docs/ROADMAP.md` and the code and docs this idea touches. If that means reading many
   files, use a subagent to explore and report back.
2. Tell Q in German, in a few lines, how the relevant part works today and what the idea would change.
3. Interview Q in German with the AskUserQuestion tool. Ask only what the code cannot answer: behaviour in edge
   cases, what is out of scope, what "done" looks like on screen, trade-offs. For design questions propose
   something concrete and let him correct it. Keep going until nothing important is open.
4. Pick the branch name `<type>/<slug>`. With a clean working tree, `git fetch` and
   `git switch -c <type>/<slug> origin/main` (never commit on `main`). Copy `docs/specs/TEMPLATE.md` to
   `docs/specs/<today>-<slug>.md` and fill in everything except "Plan" and "Review notes". Write the spec in
   English. "Done when" must contain checks you can run yourself. Commit the draft spec on the branch.
5. Show Q the path and a five-line German summary, then stop and wait for his OK. When he approves, set the status
   to `approved` and commit. Implementation follows in this session with `/implement <path>`, on this branch; spec
   and code go into one pull request.
