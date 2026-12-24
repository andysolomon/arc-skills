---
name: arc-ci-scope
description: Scopes PR CI jobs to affected paths while keeping full main runs.
disable-model-invocation: true
---

# CI Scope

Scope pull-request CI to what a diff can break. The leading word is **conservative**: when a dependency is shared or uncertain, run the job.

**Not for:** choosing which tests a codebase needs (`arc-verification`), or opening and merging a pull request (`arc-git-pr-check`).

**Handoffs:** arc skills are manual-only, so the Skill tool refuses them. When a step here hands work to another arc skill, read `../<skill>/SKILL.md` and follow it: starting this skill is the user's go-ahead for that. For work outside this skill, name the skill and let the user start it.

## Steps

1. **Trace real dependencies.** Read the CI workflows and every job's build or test script, not just folder names. Record every path each job reads: its own directory, shared packages, templates, design tokens, root configs, lockfiles, and harnesses. Classify each job as `always` (fast repo-wide checks) or `scoped` (slow per-area or matrix jobs). Completion: every CI job is classified as `always` or `scoped`, and each `scoped` job's watched paths trace back to files its script reads.

2. **Set the scope rules.** Apply four invariants:
   - `always` jobs run on every PR.
   - Non-PR triggers (`push` to the default branch, `schedule`, `workflow_dispatch`) run every job.
   - Workflow files, the selector script, and shared root build configs trigger every job (`run-all` paths).
   - On a PR, a `scoped` job runs if any file in the PR diff against its base commit matches a watched path; narrow shared sibling directories to exact files when they mix code with unrelated docs.

   Completion: `always` jobs, `run-all` paths, and per-job paths are decided, with every shared sibling dependency narrowed where possible.

3. **Put the map in code and wire the workflow.** Keep the job-to-paths map in a small repo script instead of an unpinned third-party path-filter action. Run `always` checks in parallel with scoped jobs, skip the scoped job cleanly on an empty selection, and keep required status checks from stalling when a matrix entry is skipped. Read [references/github-actions.md](references/github-actions.md) when editing GitHub Actions workflows. Completion: the workflow parses as valid YAML, the selector runs from the CLI, and non-PR triggers select every job.

4. **Test the selector in the `always` job.** Add an automated test run by the `always` job covering:
   - every declared test script and watched path exists (and stays in sync with any local CI runner list);
   - single-area diffs select only that area;
   - shared-dependency diffs fan out to every dependent (and non-shared sibling docs do not);
   - `run-all` edits select every job;
   - unrelated diffs select zero jobs.

   Completion: the selector test runs inside the `always` job and passes.

5. **Verify and report.** Run the selector test, dry-run the selector on single-area, shared-dependency, and full-run inputs, and run the repo's fast CI checks. Report `always` jobs, each `scoped` job's watched paths, and any branch-protection check name the user must update if individual matrix jobs were required. Completion: the selector test, dry-runs, and fast CI checks pass, and any branch-protection impact is stated.

## Output contract

Produce the selector script, its test, and the workflow edits when working in a repo; stop at a design only when asked for one. When a dependency is ambiguous, include the job rather than risking a silent skip.
