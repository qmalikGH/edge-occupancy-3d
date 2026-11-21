---
name: open-pr
description: Push the current branch and open a pull request. Only when Q asks for it.
disable-model-invocation: true
---

Open a pull request for the current branch. $ARGUMENTS

1. Stop if the branch is `main`, the tree is dirty, or `/review-branch` has not been run for this branch.
2. `git push -u origin <branch>`.
3. `gh pr create --base main` with a title that says what changes and the body from
   `.github/pull_request_template.md`: the spec linked, every box honestly ticked or left open, a screenshot
   for visible changes.
4. Wait for CI with `gh pr checks --watch`. If it fails, read the log, fix the cause on the branch, push again.
5. Give Q the link and say in German what he should look at. Do not merge; Q merges on GitHub.
