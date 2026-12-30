---
name: design-principles
description: Durable tradeoffs, defaults, and hard invariants for this repo.
---

# Design principles

Settle tradeoffs in arc-skills without asking the user.

## Hard invariants

- **Mechanics live in code.** Move any rule a lint, type, schema, or test can enforce out of prose. Allow or block; never add lint warnings.
- **Text budget only moves down.** Stay under `BUDGET` in `scripts/check-text.ts`; raise it only with a blinded A/B eval proving lift.
- **Manual-only by default.** Top-level skills set `disable-model-invocation: true` and Codex `allow_implicit_invocation: false` unless listed in `MODEL_INVOKED`.
- **No self-review.** Independent model families judge changes that require review.
- **Real proof.** Checks must fail on planted bugs and run on real scripts, templates, or rendered artifacts.

## Ranked tradeoffs

1. **Fail-closed correctness** over CI speed; never skip checks silently.
2. **Short judgment files** over exhaustive tutorials; disclose reference behind trigger pointers.
3. **TypeScript on Effect scripts** over ad hoc shell glue.
4. **Plain prose** (sentence case, active voice, no em dashes) over verbose templates.

## Defaults

- Repo scripts use Node 24+ TypeScript on `effect`, `effect/cli`, and `@effect/platform-node`.
- New skills ship with positive and adjacent-negative cases in `evals/evals.json`.
- Reversible changes land without asking; stop for deploys, secrets, deletions, third-party side effects, or breaking public contracts.
