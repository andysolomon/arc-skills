---
name: arc-pr-review-loop
description: Reviews a PR and repeats until it is approved.
disable-model-invocation: true
---

# PR Review Loop

Iterate a PR to plan-alignment through review comments. The leading word is **converge**: every round must either approve or produce actionable comments that shrink the gap to the plan — never a rubber stamp, never vague feedback.

This is the review counterpart to `arc-work-issue --ship pr`: implementation produces an open PR, then this loop supplies the judgment. Merge authority stays with the caller unless `--merge-on-approve` is passed.

**Handoffs:** arc skills are manual-only, so the Skill tool refuses them. When a step here hands work to another arc skill, read `../<skill>/SKILL.md` and follow it: starting this skill is the user's go-ahead for that. For work outside this skill, name the skill and let the user start it.

## Input

- PR number or URL (required). If absent, ask and stop.
- `--plan <file|issue>` — plan source override.
- `--max-rounds <N>` — review rounds before escalating (default 3).
- `--merge-on-approve` — squash-merge on approval through `arc-git-pr-check --ship merge`. Without it, approval is reported and the caller decides whether to merge.

## Steps

1. **Resolve the PR and its plan.**
   - `gh pr view <n> --json title,body,headRefName,url,files` plus the diff (`gh pr diff <n>`).
   - Find the plan: `--plan` if given; else the issue referenced by `Closes #<n>` and any implementation-plan comment on it (per `arc-planning-work`); else the PR body's stated intent.
   - Locate the working copy for fixes: the branch's existing worktree (`git worktree list`) or check the branch out fresh.

   Completion criterion: the loop has a diff, a plan with acceptance criteria (or the explicit note that none exists), and a writable checkout of the PR branch.

2. **Review round: diff vs plan.**
   - Discover exact reviewer IDs through the runtime's model catalog (in T3 Code use orchestrator capabilities). The allowlist is the latest Neon, Sol, Opus or Fable only. Resolve the current release of each family using provider metadata or its documented latest alias, then intersect with callable models. Skip families whose current release cannot be verified. List eligible IDs, exclude the implementation model (including aliases), and honor any reviewer the user specified. If no independent match exists, report the blocker. Never silently downgrade.
   - For Neon, list and select only the Cursor harness route. Bind every Neon review and re-check to that route and its verified model ID. If the user requested Neon and Cursor cannot run its latest release, report the unavailable route.
   - Delegate a read-only review to the selected model with the plan, relevant source, head SHA and diff. Start a fresh review for each re-check. Review the whole PR first, then changes since the reviewed head and open findings. Reassess affected criteria if the base or scope changes.
   - Track findings by stable ID, severity, location, expected result and disposition (open, fixed, disputed or declined). A request for a permanent test needs a realistic regression that existing checks miss to be blocking.
   - Judge only what the plan and acceptance criteria require plus correctness/safety of the changed code; do not expand scope.
   - Classify each finding **blocking** (violates plan, acceptance criterion, or correctness) or **nit** (better, not required).
   - Verdict: **approve** when no blocking findings remain.

   Completion criterion: a verdict plus a findings list where every blocking finding names the file, the problem, and what done looks like.

3. **Post the round to the PR.**
   - When the authenticated account authored the PR, post the verdict as a comment review. Keep any GitHub-required independent account approval pending. Otherwise use the following review actions.
   - Approve with `gh pr review <n> --approve --body "<summary>"`, then go to step 6; request revisions with `gh pr review <n> --request-changes --body "<round summary>"` and one `gh pr comment` (or inline review comments) per blocking finding.

   - After posting either kind of review, proceed to handoff on approval or address the findings on revisions.

   Completion criterion: every blocking finding exists as a PR comment an agent can act on without reading this conversation.

4. **Address the comments.**
   - Apply fixes in the PR branch's worktree — directly or by delegating with the comments as the bounded task contract.
   - Fix only what the comments name; unrelated improvements are new work items.
   - Compare diff statistics with the previous round and justify growth against a finding. After two unsuccessful replies on a disputed blocker, escalate with both positions.
   - Run the repo's test/lint commands and keep the evidence. Inspect the diff, then commit and push only the scoped change with a conventional message referencing the round (e.g. `fix: address review round 2`).

   Completion criterion: every blocking comment has a corresponding pushed change or a reply explaining why it is not actionable.

5. **Loop.**
   - Return to step 2. After `--max-rounds` rounds without approval, stop: summarize the unresolved blocking findings to the caller and post them as a PR comment, then recommend escalation (stronger implementation model, or human decision).

   Completion criterion: the loop exits via approval, unresolved dispute, unavailable reviewer or the round limit — never by silently accepting unresolved blocking findings.

6. **Hand off.**
   - With `--merge-on-approve`: check readiness using the procedure below, run `arc-git-pr-check --ship merge`, then confirm the result.
   - Otherwise: report verdict, rounds used, findings resolved, and the PR URL; the caller retains the merge decision.

   Completion criterion: the caller receives verdict, round count, and PR URL, and the merge happened only if explicitly requested.

## Waiting for checks or required reviews

When asked to monitor a PR, or while an authorized merge waits, read the current head, checks, required approvals and unresolved threads. In T3 Code, push any pending fixes, register one `watch_pull_request` for the PR and yield until an event arrives. Elsewhere use the host’s PR watcher; with GitHub CLI, `gh pr checks --watch` waits for CI. Inspect reviews and threads separately after CI finishes.

Verify reported failures against the current source. Fix scoped defects, rerun the affected checks and push. If a change alters the reviewed diff, send the delta and open findings to the independent reviewer. Before handoff or merge, refresh the head and required reviews. Report any outstanding human decision and unregister the watcher at final handoff. A monitoring request alone ends with a readiness report.

## Boundaries

- Use `arc-work-issue --ship pr` to produce the PR this loop consumes; this skill never implements the original issue from scratch.
- Merge only through `arc-git-pr-check`; never run `gh pr merge` directly.
- Use `arc-bug-finder` for defects discovered outside the PR's scope — file them, don't fix them here.
- Do not force-push or rewrite the PR branch's history; reviewers' comment anchors must survive.
