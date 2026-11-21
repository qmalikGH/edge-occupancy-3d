---
name: review-branch
description: Fresh-session review of the current branch against its spec and the hard rules, before a pull request is opened.
disable-model-invocation: true
---

Review the current branch. Spec: $ARGUMENTS

Run this in a session that did not write the code.

1. `git status`, `git log --oneline main..HEAD`, `git diff --stat main...HEAD`. If the branch is `main` or the
   tree is dirty, stop and tell Q.
2. Use the `reviewer` subagent. Give it only the spec path (if there is one) and the instruction to review
   `git diff main...HEAD`. Do not add your own summary of the change.
3. Run `npm run typecheck`, `npm test` and `npm run build` yourself and keep the output.
4. Show Q the findings in German, most serious first, each with file and line. Separate "must fix" (wrong
   behaviour, spec not met, hard rule broken) from "optional".
5. Fix the must-fix findings on this branch, re-run the checks, commit. Leave optional findings alone unless Q
   asks; do not add abstractions or defensive code that no finding required.
6. Write what was found, fixed and left into the spec's "Review notes" and commit that.
7. Tell Q whether the branch is ready for `/open-pr`.
