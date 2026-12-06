---
name: arc-full-send
description: Take an explicitly requested full send from the current change or GitHub issue through review, checks and confirmed squash merge.
disable-model-invocation: true
---

# Full send

1. Confirm the user explicitly requested full send for this change. This grants authority to implement, test, push the scoped branch, open and review the PR, address feedback and merge once ready. Honor narrower user limits. A request just to open or review a PR ends at that step.
2. For an issue, use `arc-work-issue --ship pr`. For an existing change, finish it, verify its acceptance criteria and use `arc-git-pr-check --ship pr`. Resume an existing open PR when present. Record the PR URL and tested commit.
3. Run `arc-pr-review-loop` on the open PR. Proceed when an independent reviewer clears the current diff and all blocking findings have evidence of resolution.
4. Run `arc-pr-babysit` until checks and required reviews clear. If fixes or a base update change the reviewed diff, have the reviewer check those changes and repeat the readiness check on the new head.
5. From the clean, verified PR checkout run `arc-git-pr-check --ship merge`. Confirm the PR is merged and record its merge commit. Report its URL, verification evidence and decisions taken. If a required decision or external approval prevents completion, identify it explicitly.
