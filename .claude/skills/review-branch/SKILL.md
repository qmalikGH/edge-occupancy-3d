---
name: review-branch
description: Review the current branch against its spec and the hard rules with several independent agents, before a pull request is opened.
disable-model-invocation: true
---

Review the current branch. Spec: $ARGUMENTS

This runs in the same session that wrote the change. The review is independent because the agents start fresh:
they get the spec path and the diff, never the conversation, a summary of the change or your opinion of it.

1. `git fetch`, then `git status`, `git log --oneline origin/main..HEAD`, `git diff --stat origin/main...HEAD`. If
   the branch is `main` or the tree is dirty, stop and tell Q.
2. Start the reviewers in parallel (one message with several Agent calls). Each gets the same input: the spec path
   (if there is one), the instruction to review `git diff origin/main...HEAD`, that it did not write the change, that
   it must not edit files, and that every finding needs file and line, what is wrong, how to check it, and "must
   fix" or "optional".
   - `reviewer` agent: spec, tests, hard rules and docs (its own instructions in `.claude/agents/reviewer.md`).
   - A bug hunter: wrong behaviour and broken edge cases, numbers on screen that the code does not compute the way
     the app says, tests that would still pass without the change. It may run code and tests to show a finding.
   - Only if the change is visible: texts and use. Wording on screen against the code and the spec, keyboard and
     screen reader, phone width.
3. Merge the findings and drop duplicates. Then start one more agent that tries to refute each finding by reading the
   code and running checks, with one verdict per finding: confirmed, refuted (with the reason) or unclear. Report
   confirmed and unclear findings to Q; note refuted ones briefly in the review notes. Do not argue away a finding
   about something you decided yourself; if you disagree with the verdict, tell Q both sides.
4. Run `npm run typecheck`, `npm test` and `npm run build` yourself and keep the output.
5. Show Q the findings in German, most serious first, each with file and line. Separate "must fix" (wrong
   behaviour, spec not met, hard rule broken) from "optional".
6. Fix the must-fix findings on this branch, re-run the checks, commit. Leave optional findings alone unless Q
   asks; do not add abstractions or defensive code that no finding required.
7. Write what was found, refuted, fixed and left into the spec's "Review notes" and commit that.
8. Tell Q whether the branch is ready for `/open-pr`.
