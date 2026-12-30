---
name: project-goals
description: Priority order and verification bars for repo subsystems.
---

# Project goals

How success is measured in arc-skills and what outranks what.

## Priority order

1. **Keep `main` green and every machine in sync.** Broken scripts fail every downstream repo.
2. **Shrink prose while raising mechanical enforcement.** Convert enforceable prose claims from `evals/text-ablation/REPORT.md` into checks.
3. **Prove skill edits earn their context.** Gate behavioral prose edits behind blinded A/B evals and prune unused or zero-lift rules.
4. **Prefer deterministic tooling** (Effect scripts, formal claims, layout verifiers) over new prose skills.

## Subsystem verification bars

| Subsystem | Verification bar |
|---|---|
| `scripts/` & rules | `bash scripts/ci.sh checks` passes with 0 failures and 0 skips on Linux and macOS. |
| Templates & overlays | Selected `scripts/ci.sh templates` jobs build, lint, and pass real checks. |
| `arc-diagram` / `arc-chart` | `formal-arc-diagram` and `arc-diagram/test/test-ci.sh` pass with nothing off-canvas. |
| `arc-html-response` | `lint.ts` and `check-layout.ts` (or `figure.ts`) pass at desktop and phone widths, dark and light. |
| Behavioral prose | Blinded A/B eval beats baseline on real tasks, or deferral is explicitly justified. |

## Out of scope

- Model-invoked background skills without explicit approval.
- Long static reference encyclopedias inside operational `SKILL.md` files.
