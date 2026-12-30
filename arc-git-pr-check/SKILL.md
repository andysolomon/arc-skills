---
name: arc-git-pr-check
description: Commits, pushes, opens a PR and merges it.
disable-model-invocation: true
allowed-tools: Bash(git:*), Bash(gh:*), Bash(*/arc-git-pr-check/bin/run.sh *)
---

# ARC Git PR Check

Take the current branch to a shipped PR through one script. The leading word is **idempotent**: it skips whatever is already done, so it is safe to run again.

**Handoffs:** arc skills are manual-only, so the Skill tool refuses them. When a step here hands work to another arc skill, read `../<skill>/SKILL.md` and follow it: starting this skill is the user's go-ahead for that. For work outside this skill, name the skill and let the user start it.

`<skill-dir>` is this skill's folder.

## Steps

1. **Pick the ship mode.**

   | Mode | What happens after the PR is open |
   |---|---|
   | `--ship auto` (default) | Enables squash auto-merge and stops. Fails where the repo doesn't allow auto-merge; use `queue` or `merge` there. |
   | `--ship queue` | Fail-closed exact-SHA lander: verifies base is current, joins merge queue/auto-merge when available, or squash-merges on exact SHA when green. |
   | `--ship merge` | Squash-merges now. Fails if checks or branch protection block it, or if the PR's base has commits this branch lacks. |
   | `--ship pr` | Stops with the PR open, for review through `arc-pr-review-loop`. |

   Add `--update-main`, only with `--ship merge`, to fast-forward the local default branch and remove this linked worktree and its branch after the merge. Read [UPDATE_MAIN.md](UPDATE_MAIN.md) before using it. Completion: the mode is the one the user or the calling skill asked for, or the default.

2. **Stage the right files.** Stage only what is in scope and pass `--staged-only`, or let the script add everything. `--staged-only` refuses to run on the default branch, so create a feature branch first. Without it, changes on the default branch are stashed, moved to a new `<type>/v<next-semver>-<slug>` branch and restored. Completion: `git status` shows that only in-scope files will be committed.

3. **Write the PR's title and body.** The title states the outcome as a Conventional Commit (format in `arc-conventional-commits`). The body file opens with the user's problem and explains the fix. Under Verification it lists the checks that ran, their results, and the regression a retained test covers, or the evidence used when no test was kept. Keep the caller's closing references (`Closes #<number>`) and its PASS, FAIL and NOT_RUN lines. Leave out model and harness attribution. Completion: the title, body and attachments hold no credentials or private data.

4. **Run it** from the worktree being shipped:

   ```bash
   <skill-dir>/bin/run.sh --ship pr --title "feat: add intake parser" --body-file /tmp/pr-body.md
   <skill-dir>/bin/run.sh --ship merge --staged-only --type feat --summary "add intake parser"
   <skill-dir>/bin/run.sh --dry-run
   ```

   `--type` and `--summary` make the commit message, and the script prompts for them when a commit needs them. `--base <branch>` changes the PR's base. If restoring the stash conflicts, stop and have the user resolve it. Completion: the script's summary shows each stage as done or skipped. On a failure, report its exact message instead of working around it with raw `gh` commands.

5. **Report** the PR URL, the mode and its result. Completion: the reply says whether the PR is open, set to auto-merge or merged.

## Maintaining this skill

After changing `bin/run.sh`, run `bash arc-git-pr-check/tests/test-update-main.sh`.
