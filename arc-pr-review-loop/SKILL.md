---
name: arc-pr-review-loop
description: Reviews a PR and repeats until it is approved.
disable-model-invocation: true
---

# PR review loop

Iterate a PR to plan-alignment through independent review. The leading word is **converge**: every round must approve or produce concrete blocking findings backed by live repros.

This pairs with `arc-work-issue --ship pr`. Merge authority stays with the caller unless `--merge-on-approve` is passed.

**Handoffs:** arc skills are manual-only, so the Skill tool refuses them. When a step here hands work to another arc skill, read `../<skill>/SKILL.md` and follow it: starting this skill is the user's go-ahead for that. For work outside this skill, name the skill and let the user start it.

## Input

- PR number or URL (required). If absent, ask and stop.
- `--plan <file|issue>`: plan source override.
- `--max-rounds <N>`: review rounds before escalating (default `2`).
- `--blinded`: for high-stakes tasks, run two independent builder models in separate worktrees and have one independent reviewer judge both diffs blindly without model identities.
- `--merge-on-approve`: squash-merge on approval through `arc-git-pr-check --ship merge`.

## Steps

1. **Resolve the PR and its plan.**
   - Read `gh pr view <n> --json title,body,headRefName,url,files` and `gh pr diff <n>`.
   - Find the plan: `--plan`, else the issue from `Closes #<n>` (and any `arc-planning-work` comment), else the PR body. Also read repo-local `.agents/skills/design-principles` if present.
   - Locate the branch's worktree (`git worktree list`) or check it out fresh.
   - Completion: diff, acceptance criteria (or explicit note that none exist), and a writable checkout are ready.

2. **Review round: diff vs plan.**
   - Discover callable models from the runtime catalog (in T3 Code, `orchestrator_capabilities`). Allowlist: latest Neon, Sol, Opus, or Fable only. Exclude the implementation model (and its aliases) and honor any user-picked reviewer. For Neon, select only the Cursor harness route. Never silently downgrade; report if no independent reviewer is available.
   - Delegate a fresh read-only review with the plan, relevant source, head SHA, and diff. On re-checks, review changes since the prior head plus open findings; reassess affected criteria if base or scope moved.
   - Track findings by stable ID, severity, location, expected result, and disposition (`open`, `fixed`, `disputed`, `declined`).
   - **Block only on live repros or hard violations:** a blocking finding requires a live repro (failing test, command output, or observed broken behavior), missing before/after live proof on a user-visible fix, or a direct violation of the plan, acceptance criteria, or a hard invariant. A permanent test request blocks only for a realistic regression existing checks miss. Style opinions and speculative issues are **nits**, never blockers.
   - Verdict is **approve** when no blocking findings remain.
   - Completion: verdict plus findings list naming file, problem, repro or violated criterion, and done condition for every blocker.

3. **Post the round to the PR.**
   - If the authenticated user authored the PR, post a comment review (leaving GitHub-required independent approval pending). Otherwise approve with `gh pr review <n> --approve --body "<summary>"` (go to step 6) or request changes with `gh pr review <n> --request-changes --body "<summary>"` and one comment per blocking finding.
   - Completion: every blocking finding is posted as an actionable PR comment.

4. **Address blocking findings.**
   - Fix only what blocking comments name in the PR worktree; file unrelated defects with `arc-bug-finder`.
   - Justify any diff growth against a finding. After two failed replies on a disputed blocker, escalate with both positions.
   - Run the repo's checks, keep evidence, and commit/push only the scoped fix (e.g. `fix: address review round 2`).
   - Completion: every blocking comment has a pushed fix or a concrete non-actionable reply.

5. **Loop.**
   - Return to step 2. After `--max-rounds` (default 2) without approval, stop: post unresolved blockers to the PR, summarize to the caller, and escalate (re-spec, stronger builder, or human call).
   - Completion: exits via approval, dispute escalation, unavailable reviewer, or round cap.

6. **Hand off.**
   - With `--merge-on-approve`: verify readiness below, run `arc-git-pr-check --ship merge`, and confirm.
   - Otherwise: report verdict, rounds used, findings resolved, and PR URL.
   - Completion: caller gets verdict, rounds, PR URL, and merge happened only if requested.

## Waiting for checks or reviews

Read current head, checks, required approvals, and unresolved threads. In T3 Code, push fixes, register one `watch_pull_request`, and yield; with `gh`, run `gh pr checks --watch`. Verify reported failures against current source, fix scoped defects, re-run checks, and re-verify deltas with the independent reviewer. Unregister the watcher before final handoff.

## Boundaries

- Never implement an issue from scratch (`arc-work-issue --ship pr` owns that) and never run `gh pr merge` directly (`arc-git-pr-check` owns merges).
- Do not force-push or rewrite PR history so comment anchors survive.
