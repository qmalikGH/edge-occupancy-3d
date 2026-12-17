---
name: implement
description: Implement an approved spec from docs/specs/ on its own branch - plan, wait for Q's OK, code, verify, commit.
disable-model-invocation: true
---

Implement: $ARGUMENTS

The argument is the path of a spec in `docs/specs/`, or one sentence for a change small enough to need no spec.

1. Read the spec (or the sentence), `CLAUDE.md`, and the files the spec names. Change nothing yet.
2. The spec's status must be `approved`; if it is not, ask Q. If this session wrote the spec, you are already on
   its branch: stay there. Otherwise make sure the working tree is clean, `git fetch` and create the branch named
   in the spec from the current main: `git switch -c <type>/<slug> origin/main`.
3. Write the numbered plan into the spec's "Plan" section (for a change without a spec: into the chat). Show it
   to Q in German and wait for his OK. If the spec is unclear or wrong, say so now instead of guessing.
4. Implement step by step against the plan. Add or update tests for behaviour that changed. Run
   `npm run typecheck` and `npm test` as you go; the Stop hook runs them again and does not let the turn end
   while they fail. Fix the cause; never weaken, skip or delete a test to get green.
5. For anything visible: `npm run dev`, open the app, look at it, compare with "Done when". For viewer changes
   take a screenshot.
6. Update `README.md`, `docs/ROADMAP.md`, `docs/DATA_CONTRACT.md` and `docs/VIEWER.md` where behaviour changed.
   Set the spec's status to `implemented`.
7. Commit on the branch with a message that says what changed and why. Do not push.
8. Report to Q in German: what was done, the evidence (command output, what you looked at), and what you did
   not check.
9. Go straight on with the review in this session, as `.claude/skills/review-branch/SKILL.md` describes (Q can also
   type `/review-branch <spec path>`). Do not start another session for it.
