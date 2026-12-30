---
name: arc-work-issue
description: Implements a GitHub issue and ships the PR.
disable-model-invocation: true
---

# Work issue

Open an isolated git worktree, implement one **open** GitHub issue, and ship it. The leading word is **worktree-first**: never edit the main checkout. PR and merge mechanics belong to `arc-git-pr-check`.

Load [WORKTREE.md](WORKTREE.md) before creating a worktree and `arc-conventional-commits` before committing.

**Handoffs:** arc skills are manual-only, so the Skill tool refuses them. When a step here hands work to another arc skill, read `../<skill>/SKILL.md` and follow it: starting this skill is the user's go-ahead for that. For work outside this skill, name the skill and let the user start it.

## Input

Provide an issue reference (`#14`, `14`, or `W-000014`) and optional ship mode (if missing, ask and stop):

- `--ship merge` (default): squash-merge and remove the worktree.
- `--ship auto`: enable squash auto-merge (or join merge queue); leave the worktree until merge finishes.
- `--ship pr`: open the PR and stop for `arc-pr-review-loop`.

## Steps

1. **Resolve the GitHub issue.** Map `#N`/`N` directly or search open issues for `W-XXXXXX`. Run `gh issue view` and confirm `state` is `OPEN`. Check `## Blocked by`, `Depends on: W-XXXXXX`, and native blocking links; if any blocker is open, stop and list blockers unless the user explicitly says to proceed. Completion: issue metadata is loaded and unblocked (or reported blocked/closed/missing).
2. **Derive branch name.** Prefer `W-XXXXXX` from title, else `issue-<number>`, as `feat/<id>-<short-kebab-slug>`. Completion: branch name is chosen before creating a worktree.
3. **Create or reuse the worktree.** If already in a clean linked worktree (`--git-dir` differs from `--git-common-dir`) on a non-default branch with no commits past base, rename its branch with `git branch -m`. Otherwise add a new worktree from repo root per [WORKTREE.md](WORKTREE.md) (never nest worktrees). Do all edits, tests, and commits inside it. Completion: `git worktree list` shows the branch and cwd is inside it.
4. **Ground scope and boundaries.** Read the issue body, comments, acceptance criteria (`Verify:` lines per `arc-creating-user-stories/STORY_FORMAT.md`), and any repo-local `.agents/skills/design-principles` or `project-goals`. If non-trivial and unplanned, run `arc-planning-work` first. Explicitly state **what is out of scope and must not be touched** before editing. Completion: done criteria and do-not-touch boundaries are stated.
5. **Implement and verify with live proof.** Make the smallest scoped change. Run every `Verify:` check and repo test/lint/typecheck commands in the worktree, recording literal `PASS`, `FAIL`, or `NOT_RUN` (with reason) per criterion. For UI or user-visible bug fixes, capture real before and after proof on the running app (screenshot, video, or live command output), not unit tests alone. Completion: checks pass, proof is recorded, and no `FAIL` remains unfixed or unreported.
6. **Commit.** Follow `arc-conventional-commits`, include `Closes #<number>` in the body, and stage only issue-scoped files. Completion: feature branch has a scoped conventional commit.
7. **Ship.** Write the PR body to a temp file: change summary, before/after proof for user-visible fixes, literal `FAIL`, `NOT_RUN`, then `PASS` lines per criterion (with check or reason), and `Closes #<number>`. If independent review was requested, open with `--ship pr`, run `arc-pr-review-loop`, and carry forward the reviewed head and evidence. Run `arc-git-pr-check` (`run.sh --ship <mode> --title "<conventional title>" --body-file <path> --staged-only`, adding `--update-main` in `merge` mode unless step 3 reused a harness worktree). If checks or approvals block `merge`, wait per `arc-pr-review-loop` and retry on the verified head. Never run raw `gh pr create`/`merge`. Completion: mode result and PR URL (or exact script blocker) are confirmed.
8. **Clean up.** In `merge` mode, confirm `--update-main` fast-forwarded the default branch and removed non-harness worktrees (never force-remove on refusal; report why). In `pr` and `auto` modes, leave the worktree alive and report its path and PR URL. Completion: merged non-harness worktrees are removed; open PRs report path and URL.

## Boundaries

- Plan-only: `arc-planning-work`. Batch issues: `arc-parallel-implement`. Push/PR/merge: `arc-git-pr-check`. Review: `arc-pr-review-loop`.
- Never edit the main checkout, touch closed issues, or start blocked issues unasked.
