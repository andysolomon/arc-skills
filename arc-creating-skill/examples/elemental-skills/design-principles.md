---
name: design-principles
description: Durable tradeoffs, defaults, and hard invariants for <project>.
---

# Design principles

Use these principles to make autonomous decisions in `<project>`.

## Hard invariants

- `<invariant 1: rule that must never break, enforced in code/CI where possible>`
- `<invariant 2: allow or block on static checks; no ignored lint warnings>`
- `<invariant 3: no self-review on high-stakes changes>`

## Ranked tradeoffs

1. `<highest priority, e.g. data integrity and fail-closed checks>` over `<lower priority>`
2. `<second priority, e.g. runtime speed / latency budget>` over `<lower priority>`
3. `<third priority, e.g. simplicity / minimal dependencies>` over `<lower priority>`

## Defaults

- Stack and conventions: `<runtime, language, schema/validation library, test runner>`
- Autonomy boundary: `<what agents may land autonomously vs what requires human sign-off>`
