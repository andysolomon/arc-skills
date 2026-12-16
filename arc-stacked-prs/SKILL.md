---
name: arc-stacked-prs
description: Splits a large change into a stack of small PRs.
disable-model-invocation: true
---

# Stacked PRs by Concern

**Handoffs:** arc skills are manual-only, so the Skill tool refuses them. When a step here hands work to another arc skill, read `../<skill>/SKILL.md` and follow it: starting this skill is the user's go-ahead for that. For work outside this skill, name the skill and let the user start it.

Split large work into a chain of small, reviewable pull requests that build on each other, using GitHub's official stacked PR CLI (`gh stack`). Each PR holds one concern, so reviewers see only that layer's diff.

## 1. When to Stack

Stack when any of these hold:
- The diff is roughly 400+ changed lines (excluding generated files and lockfiles).
- The change mixes concerns: a refactor plus new behavior, schema plus logic, backend plus UI.
- Parts could be reviewed or merged independently, or by different reviewers.

Stay with one PR for small, single-concern changes, hotfixes, and pure dependency bumps.

## 2. Setup

```sh
gh extension install github/gh-stack   # once per machine (needs gh 2.0+, git 2.36+)
gh extension upgrade stack            # keep current
```

`gh stack init` turns on `git rerere` so conflict resolutions are reused across rebases. In scripts or CI, set `GH_STACK_NO_UPDATE_NOTIFIER=1`.

## 3. Plan the Stack Before Coding

Write the layer list first, bottom (closest to trunk) to top. Each layer must:
- Hold exactly one concern and say it in one sentence.
- Build, pass lint, and pass its tests on its own, on top of the layers below it.
- Never depend on a layer above it.
- Carry its own tests. Never collect all tests in a final PR.
- Aim for about 100 to 400 changed lines.

### Generic layer order
1. **Prep refactors with no behavior change:** renames, moves, extracted helpers, formatting. Keep these out of behavior PRs.
2. **Schema and config:** migrations, metadata, types, feature flags (default off).
3. **Data access:** queries, repositories, clients.
4. **Business logic:** domain rules and services.
5. **Entry points:** API routes, controllers, jobs, handlers.
6. **UI:** components and pages.
7. **Cleanup:** remove dead code and old paths, turn on the flag, update docs.

### Salesforce / Apex layer order (pairs with arc-sf-layered-apex)
1. **Metadata:** custom objects and fields, permission sets, custom metadata, named credentials.
2. **Selectors:** `<Objects>Selector` classes and their tests.
3. **Domain:** `<Objects>` domain classes, one-line triggers, trigger tests.
4. **Unit of Work and Services:** the UoW wrapper (if new), `<Area>Service` methods, `StubProvider` unit tests.
5. **Entry points:** `@AuraEnabled` controllers, `@InvocableMethod` actions, Queueable/Batch, `@RestResource`, with thin tests.
6. **LWC / Flow / UI:** components, flows, page layouts, Jest tests.
7. **Cleanup:** delete replaced legacy code, deactivate old automation, update docs.

Merge or skip layers that are empty for the change. Don't create empty PRs.

## 4. Build the Stack

```sh
git checkout main && git pull
gh stack init <prefix>-<layer1>            # e.g. feat-x-metadata; trunk = default branch (use --base to change)
# ...commit layer 1...
gh stack add <prefix>-<layer2>             # must be on the top branch
# ...commit layer 2...
gh stack add -Am "Add service layer" <prefix>-<layer3>   # stage + commit + branch in one step
```

- To adopt existing branches, run `gh stack init branch-a branch-b branch-c`.
- To split an existing large branch, rebuild it layer by layer from trunk: check out each concern's files or hunks (`git checkout <big-branch> -- <paths>` or `git add -p`) onto each new layer, then confirm the top of the stack matches the original branch (`git diff <big-branch> <top-branch>` should be empty).
- To get around, use `gh stack up`, `down`, `top`, `bottom`, and `gh stack view`.

## 5. Verify Each Layer

Before submitting, check out each branch from bottom to top and run the repo's build, lint, and tests (for Salesforce, a deploy validation or scratch-org test run when available). Fix a failing layer on that branch, then run `gh stack rebase` to cascade the fix upward.

## 6. Submit

```sh
gh stack push                 # atomic push of all branches with --force-with-lease
gh stack submit               # one PR per branch, each based on the branch below, linked as a Stack
gh stack submit --auto        # non-interactive: auto titles, PRs created as drafts (add --open for ready)
```

Each PR description should cover:
- This layer's single concern, and what is deliberately left to later layers.
- Its position (for example, "2 of 5"), with links to the PRs below and above.
- How to test this layer on its own.

## 7. Keep the Stack Healthy

- **Review feedback on a lower layer:** check out that branch, commit the fix, then `gh stack rebase` (resume with `gh stack rebase --continue` after resolving conflicts) and `gh stack push`.
- **Trunk moved or PRs merged:** `gh stack sync` (fetch, cascade rebase, push, reconcile with GitHub; add `--prune` to delete merged local branches). It's safe to run in automation and aborts instead of guessing when local and remote have diverged.
- **Restructure** (reorder, fold, drop, rename): `gh stack modify`.
- **Pull down someone else's stack:** `gh stack checkout <stack-number | pr-number | branch>`.
- **Remove the stack link:** `gh stack unstack`.

## 8. Merging

- Never merge without an explicit go-ahead from the repo owner.
- When approved, merge from the bottom up: `gh stack merge <pr-number>` merges every PR up to and including that one, all or nothing. Choose the method with `--squash`, `--rebase`, or `--merge`; `--yes` skips the prompts.
- Branch protection and required checks still apply; stacked merges cannot bypass them. On a merge-queue branch, the stack joins the queue instead of merging directly.
- After merging, run `gh stack sync --prune` to clean up local branches.

## 9. Checklist

- [ ] Layer plan written before coding: one concern per layer, bottom to top.
- [ ] No layer depends on a layer above it, and refactors are kept apart from behavior changes.
- [ ] Every layer builds and passes its own tests.
- [ ] Each PR is about 100 to 400 lines, and each description says its concern and its position in the stack.
- [ ] Top of the stack matches the intended final state.
- [ ] Nothing is merged without the owner's explicit approval.

Done when every item in the checklist passes.
