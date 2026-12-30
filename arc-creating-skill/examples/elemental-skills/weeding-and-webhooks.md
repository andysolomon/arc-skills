---
name: weeding-and-webhooks
description: Recipes for codebase weeding, module boundaries, UI property fuzzing, and event-driven agent triggers.
---

# Weeding, boundaries, fuzzing, and event triggers

Drop-in recipes for keeping a repository clean enough for agents to copy safely, proving UI invariants under random interaction, and waking agents on real events instead of clock polling.

## 1. Block first, then weed in small daily batches

Agents copy whatever exists in the codebase. A single workaround comment or `setTimeout(..., 0)` hack spreads across dozens of files within weeks.

Order of operations:

1. **Block new copies first** with a lint or boundary check whose error explains the safe alternative.
2. **Weed old copies in fixed batches** (for example, 10 per day) so cleanup stays reviewable.

```sh
# Built-in comment-virus and timing-hack scanner (from arc-skills)
node scripts/weed-repo.ts --root . --limit 10
node scripts/weed-repo.ts --root . --limit 10 --run-tools --json

# Dead files, unused exports, and unused dependencies
npx knip --no-progress

# Structural search and rewrite (not brittle text regex)
npx @ast-grep/cli --pattern 'setTimeout($FN, 0)' --lang ts src/
```

Add `--fail-on-findings` in CI once existing debt reaches zero.

## 2. Module boundaries that explain the safe alternative

When a sharp tool or cross-layer import causes repeated agent mistakes, fail the build and tell the agent what to use instead.

- For skill repos, `node scripts/check-boundaries.ts` blocks `scripts/` from importing skill folders, blocks cross-skill imports, and bans compiler or lint suppressions.
- For TypeScript apps, add `dependency-cruiser` (`npx depcruise --config .dependency-cruiser.cjs src`):

```cjs
// .dependency-cruiser.cjs
module.exports = {
  forbidden: [
    {
      name: "no-ui-importing-db",
      comment: "UI components must call service or query hooks instead of importing database clients directly.",
      severity: "error",
      from: { path: "^src/components/" },
      to: { path: "^src/db/" },
    },
    {
      name: "no-circular",
      comment: "Break dependency cycles by extracting shared types into src/types/.",
      severity: "error",
      from: {},
      to: { circular: true },
    },
  ],
};
```

## 3. UI property fuzzing with Bombadil

Unit tests only check paths someone thought to write. For stateful UIs (editors, virtualized lists, drag-and-drop canvases, modals), run `antithesishq/bombadil` to click, type, resize, and navigate at random while asserting invariants after every action:

- **No layout shift under cursor:** the focused row stays within 1 px while adjacent items load.
- **No dead-end modal or focus trap:** pressing Escape or closing a drawer always returns focus to a visible control.
- **No stuck loading state:** after network replies settle, no spinner stays mounted past the timeout budget.

When Bombadil finds a counterexample, save the exact reproduced step sequence as a deterministic Playwright or `arc-feature-map` regression test before fixing the bug.

## 4. Event-driven triggers instead of clock polling

A scheduled job that polls every hour wastes tokens on empty checks. Keep a weekly cron only for slow-moving audits (such as friction or dead-code reports). Trigger everything else from events:

- **CI failure on main:** GitHub Actions `workflow_run` webhook wakes a triage agent with the failing commit SHA and job log URL.
- **Error spike or crash rate jump:** Sentry or Datadog alert webhook posts the stack trace and release tag to a triage agent.
- **Bug label or new report:** Linear or GitHub Issues webhook groups duplicate reports by root cause before spawning a fix branch.
- **T3 Code webhook trigger:** use `schedule_task` with a webhook trigger (rather than a cron expression) when the task should wake only on incoming payloads.
