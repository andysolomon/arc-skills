# GitHub Issue #14 (fixture)

**Title:** [W-000014] Retry failed queue dispatch

**State:** OPEN

## User Story
**ID:** W-000014

When a queue dispatch fails on a transient git error, I want it retried with backoff, so that stories are not stranded in Backlog.

## Acceptance Criteria

- [ ] A dispatch that fails once with a transient git error is retried and the story moves to `in_progress` with a created worktree
  - Verify: unit test in `arc-story-queue/test/queue.test.ts` stubs one transient failure, then asserts the story state is `in_progress`
- [ ] A permanent repository error stops retrying, keeps the story queued, and records an error on the run
  - Verify: unit test stubs a permanent error and asserts state `queued` plus one recorded error after the last attempt

## Context
Retry wrapper goes around `git worktree add` in `mcp-server/queue.ts`; emit a `story.update` line per retry attempt.

## Blocked by
None, can start immediately
