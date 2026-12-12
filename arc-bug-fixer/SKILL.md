---
name: arc-bug-fixer
description: Fixes a filed bug and opens a PR.
disable-model-invocation: true
---

# Bug Fixer

Take a filed bug ticket to a PR that closes it. The leading word is **hypothesis**: a ticket is one, not a work order. Confirm the bug and its cause yourself before changing a line.

**Handoffs:** arc skills are manual-only, so the Skill tool refuses them. When a step here hands work to another arc skill, read `../<skill>/SKILL.md` and follow it: starting this skill is the user's go-ahead for that. For work outside this skill, name the skill and let the user start it.

## Steps

1. **Read the ticket.** Fetch it with the command in [TRACKERS.md](TRACKERS.md). Given only a symptom, search the tracker for the error string, route or W-number. If no ticket exists, don't diagnose the bug here: say so, hand off to `arc-bug-finder` to research and file it, then return here. Completion: you have its steps to reproduce, acceptance criteria, root cause and recommended fix, or the list of which are missing.

2. **Review it before you repair it.**
   - Reproduce the bug on the current default branch, with the failing test or a minimal repro you don't commit.
   - Open the cited `file:line`. If the code has moved, find it again by symbol or error string. Trace the path and confirm this cause produces this symptom.
   - Check `git log` and merged PRs since the ticket was filed for an existing fix.
   - Check the recommended fix against the official docs and any framework skill installed. You may override it; record why.
   - Check the severity and who else calls the broken code.

   Write the verdict:

   ```
   REVIEW VERDICT
   - Reproduced: yes/no (how)
   - Root cause confirmed: yes/no, now at `path:NN` (moved from `path:MM`)
   - Already fixed: no | yes (PR #..)
   - Fix approach: adopt Option A | switch to <X> because <reason>
   - Severity: confirmed S2 | adjusted S2 to S3
   ```

   Then take one branch:
   - **Real:** continue. If the ticket's cause was wrong, comment with the true one first.
   - **Already fixed, or can't be reproduced:** write no code. Comment with the evidence, ask before closing if there is doubt, and stop.
   - **Not a bug:** comment with the findings, recommend `wontfix` or `invalid`, and stop.

   Completion: every verdict line is filled from something you ran or read, and the branch is named.

3. **Decide the fix.** Pick the smallest change at the place the defect starts, not where it shows. For a multi-file or risky fix, hand off to `arc-planning-work` and post the plan on the ticket. Completion: one or two sentences say what changes, where, and which regression test will guard it.

4. **Implement on a branch.** Use `fix/W-XXXXXX-<short-slug>` off the up-to-date default branch, or reuse a clean branch for this ticket. Match the code around it. File an adjacent defect through `arc-bug-finder` instead of fixing it here. Completion: the diff holds only what this fix and its test need.

5. **Prove the fix.**
   - The reproduction from step 2 now passes.
   - A regression test fails on the old code and passes on the new.
   - The project's tests and lint pass, and coverage stays above the project's threshold.
   - The other call sites from step 2 still work.
   - For a UI bug, the screen renders correctly in the running app, with an after-screenshot.

   Completion: each line has quoted output. If any fails, go back to step 4; never ship on a red suite.

6. **Open the PR.**
   - Commit by `arc-conventional-commits`: `fix: <summary> (W-XXXXXX)`.
   - On GitHub ship through `arc-git-pr-check` with `--ship pr`; on GitLab through `arc-gitlab-glab`.
   - The body gives the root cause with `file:line`, what changed, the evidence from step 5, follow-up tickets, and the closing reference from [TRACKERS.md](TRACKERS.md).
   - Merge, enable auto-merge or deploy only when the user explicitly asks.

   Completion: the PR is open and links the ticket, and its URL is known.

7. **Update the ticket and report.** Comment with the verdict, the resolution, the PR link and the tests added, attach the after-screenshot, and set the state from [TRACKERS.md](TRACKERS.md). Tell the user the verdict, the root cause, what changed (`file:line`), the test results, the PR URL and any new tickets. Completion: the ticket and the reply both carry the PR link.

## Boundaries

- One ticket, one PR. For several tickets, read "Work a backlog" in [TRACKERS.md](TRACKERS.md).
- A new bug, or "why is this happening", belongs to `arc-bug-finder`. New features belong to `arc-defining-work`.
- Read `LINEAR_API_KEY` and `GITLAB_TOKEN` from the environment. Never commit or print them, and delete temp files that hold secrets or screenshots.
