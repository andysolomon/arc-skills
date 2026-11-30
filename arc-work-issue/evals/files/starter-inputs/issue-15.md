# GitHub Issue #15 (fixture)

**Title:** [W-000015] Show retry attempts in the queue dashboard

**State:** OPEN

## User Story
**ID:** W-000015

When a dispatch is being retried, I want the dashboard to show the attempt count, so that I can tell a slow story from a stuck one.

## Acceptance Criteria

- [ ] A story row shows "retry 2 of 5" while its dispatch is on its second attempt
  - Verify: component test renders a row with two `story.update` retry events and asserts the text "retry 2 of 5"

## Context
Reads the `story.update` retry lines that W-000014 adds.

## Blocked by
- #14 (W-000014)
