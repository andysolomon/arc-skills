---
name: arc-pr-babysit
description: Monitor an open GitHub PR through checks and review feedback, fix scoped failures and report readiness. Use when asked to babysit or wait for a PR.
---

# Babysit a pull request

1. Resolve the PR, base and current head. Read existing checks, required approvals and unresolved threads before waiting. Record the head each result applies to.
2. Keep one watcher per PR. In T3 Code, push pending fixes, register `watch_pull_request` and yield until its event. Elsewhere run `scripts/pr-wait <PR-URL> --until green` with Python 3 and authenticated gh on Unix. Use `--until ready` for repositories requiring Greptile or Macroscope. The bundled watcher and its [MIT license](scripts/LICENSE) come from [tstack](https://github.com/t3dotgg/tstack/tree/1a1d7b076a633d31a33b2f3b984b7f9a9351246d/skills/babysit-pr). Exit 0 means inspect readiness or merged state, 1 needs investigation, and 2 needs argument or existing-watcher inspection.
3. Inspect failures and feedback against the latest source. Fix reproducible in-scope defects, verify and push. Retry an infrastructure failure after identifying evidence of a flake. Reply to inaccurate or superseded findings with the reason. Carry unresolved older findings forward until checked. Report unrelated requests separately.
4. Refresh the PR before handoff. For a behind or conflicting branch, integrate the current base and rerun verification. Confirm current-head checks, required approvals and resolved blocking threads. Resume waiting while any are pending. If a human decision is needed, report who or what is blocking. Unregister a T3 watcher at final handoff. Return the PR URL, head and status to the caller, who owns merge authority.
