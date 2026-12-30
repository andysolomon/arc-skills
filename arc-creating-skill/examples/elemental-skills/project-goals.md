---
name: project-goals
description: Priority order and verification bars for <project> subsystems.
---

# Project goals

How success is measured in `<project>` and what outranks what.

## Priority order

1. `<top goal, e.g. reliability of core user flow>`
2. `<second goal, e.g. measurable performance or cost bar>`
3. `<third goal, e.g. shipping velocity with mechanical gates>`

## Subsystem verification bars

| Subsystem | Verification bar |
|---|---|
| `<core engine / API>` | `<exact command, invariant, latency or mutation score>` |
| `<UI / client>` | `<real browser scenario + before/after visual proof>` |
| `<CI / release>` | `<exact-SHA checks, zero skipped tests, clean rollback>` |

## Out of scope

- `<explicit non-goals that prevent scope creep>`
