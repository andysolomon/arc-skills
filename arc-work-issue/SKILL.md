---
name: arc-work-issue
description: Implements a GitHub issue and ships the PR.
disable-model-invocation: true
---

# Work Issue

Open an isolated git worktree, implement one **open** GitHub issue, then ship it. The leading word is **worktree-first**: never implement on the main checkout. PR mechanics (push, PR creation, merge) are delegated to `arc-git-pr-check`.

Load [WORKTREE.md](WORKTREE.md) before creating the worktree. Load `arc-conventional-commits` before committing for commit type and message format.

**Handoffs:** arc skills are manual-only, so the Skill tool refuses them. When a step here hands work to another arc skill, read `../<skill>/SKILL.md` and follow it: starting this skill is the user's go-ahead for that. For work outside this skill, name the skill and let the user start it.

## Input

The user invokes this skill with a work-item reference and an optional ship mode:

- `#14` or `14` — GitHub issue number
- `W-000014` — story ID in the issue title or body
- `--ship merge` (default) — squash-merge the PR and clean up the worktree
- `--ship auto` — enable squash auto-merge, stop; worktree stays until merge completes
- `--ship pr` — open the PR and stop; leave the worktree and branch alive so `arc-pr-review-loop` can review and iterate there

If no reference is present, ask for one and stop.

## Steps

1. **Resolve the GitHub issue.**
   - Map `#N` / `N` directly to issue `N`.
   - Map `W-XXXXXX` by searching open issues for that ID in title or body.
   - Fetch with `gh issue view` and confirm `state` is `OPEN`.
   - Check what blocks it: the issue's `## Blocked by` section, any `Depends on: W-XXXXXX` line, and native blocking links. If any blocker is still open, stop before creating anything: name each blocker with its state, and tell the user work can start once those close, or now if they say to proceed.

   Completion criterion: you have issue number, title, body, and comments, and every blocker is closed or the user said to proceed; or you report the issue is missing, closed, ambiguous, or blocked.

2. **Extract the W- ID and branch name.**
   - Prefer `W-XXXXXX` from the issue title; otherwise use `issue-<number>`.
   - Derive `feat/<id>-<short-kebab-slug>` from the title.

   Completion criterion: branch name is chosen before `git worktree add`.

3. **Create or reuse the worktree.**
   - If the session already runs in a linked worktree (`git rev-parse --git-dir` differs from `--git-common-dir`) that is clean, on a non-default branch, and has no commits beyond the base, reuse it: rename its branch to the step 2 name with `git branch -m` and skip creation. Harnesses such as T3 Code and Claude Code start sessions this way.
   - Otherwise, from the repository root, add a new worktree and branch per [WORKTREE.md](WORKTREE.md). Never nest a worktree inside another worktree.
   - Treat the worktree path as the sole working directory for all reads, edits, tests, and commits.

   Completion criterion: `git worktree list` shows the worktree on the step 2 branch and your shell cwd is inside it.

4. **Ground on existing plan material.**
   - Read issue body and comments for an implementation plan and acceptance criteria, including each criterion's `Verify:` line (the format in `arc-creating-user-stories/STORY_FORMAT.md`).
   - If no plan exists and scope is non-trivial, run `arc-planning-work` in the worktree context before coding.

   Completion criterion: you can state what "done" means from the issue or a posted plan.

5. **Implement and verify in the worktree.**
   - Make the smallest correct change that satisfies acceptance criteria.
   - Run each criterion's `Verify:` method from the worktree and record `PASS`, `FAIL`, or `NOT_RUN` (with the reason) per criterion. A criterion without a `Verify:` line gets the check you used, named.
   - Run the repo's test/lint/typecheck commands from the worktree.

   Completion criterion: every criterion has a recorded status and the repo checks pass; any `FAIL` is fixed or reported as a blocker before shipping.

6. **Commit with Conventional Commits.**
   - Follow `arc-conventional-commits` for type and message format (`feat:`, `fix:`, etc.).
   - Use a subject that matches the issue; include `Closes #<number>` in the commit body.
   - Stage and commit only issue-scoped files; never commit on the default branch.

   Completion criterion: the feature branch has at least one conventional commit on the worktree branch.

7. **Ship with the selected mode.**
   - Write the PR body to a temp file: a change summary, one line per acceptance criterion that starts with the literal word `FAIL`, `NOT_RUN`, or `PASS` (never prose like "not run"), ordered `FAIL`, then `NOT_RUN`, then `PASS`, followed by the criterion and the check behind it (the reason, for `NOT_RUN`), and `Closes #<number>`.
   - If the user requests independent review before shipping, first open the PR with `arc-git-pr-check --ship pr`. Run `arc-pr-review-loop` on that PR and carry forward the reviewed head and any verification evidence from fixes. For an approved review, resume the selected ship mode. Report unresolved blocking findings before proceeding.
   - Run the `arc-git-pr-check` script from the worktree with the chosen mode:
     `run.sh --ship <merge|auto|pr> --title "<conventional title>" --body-file <path> --staged-only`, adding `--update-main` in merge mode so the script cleans up after the merge. Leave it off when step 3 reused a harness worktree: the harness owns that worktree's cleanup
   - In merge mode, if checks or required approvals are pending, follow the waiting procedure in `arc-pr-review-loop` and retry the merge on the verified head when ready.
   - Do not push, create, or merge the PR with raw `gh` commands; the script owns those mechanics.

   Completion criterion, by mode — `merge`: the PR is squash-merged and the linked issue closes; `auto`: auto-merge is enabled and the PR URL is reported; `pr`: the PR is open with its URL reported for review. Otherwise report the exact blocker the script returned.

8. **Clean up the worktree (merge mode only).**
   - When the PR is merged, `--update-main` has fast-forwarded the default branch and removed this clean worktree and its local branch. If it refused (a dirty tree, a default branch with no clean worktree), leave everything in place and report why; never force-remove. A reused harness worktree stays for the harness to clean up.
   - In `pr` and `auto` modes: leave the worktree and branch in place — review iteration happens there — and report the worktree path plus PR URL as the handoff.

   Completion criterion: merged work leaves no worktree behind; unmerged work reports worktree path and PR URL.

## Boundaries

- Use `arc-planning-work` for plan-only requests; this skill implements and ships.
- Use `arc-parallel-implement` for multiple issues at once.
- Use `arc-git-pr-check` for all push/PR/merge mechanics.
- Use `arc-pr-review-loop` to review and iterate on a PR opened with `--ship pr`.
- Do not modify files in the main checkout or an unrelated worktree.
- Do not start work on closed issues.
- Do not leave the worktree behind after a successful merge, unless the cleanup safety checks refused and you reported why.
- Do not start an issue whose blockers are open unless the user says to.
