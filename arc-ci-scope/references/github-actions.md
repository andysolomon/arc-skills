# GitHub Actions Pattern

Use this reference when wiring a `plan` -> dynamic `matrix` workflow in GitHub Actions.

## Diffing safely on pull requests

Check out full history (`fetch-depth: 0`) in the `plan` job and pass `github.event_name` and `github.event.pull_request.base.sha` through `env:` instead of interpolating `${{ ... }}` inside `run:`:

```yaml
jobs:
  plan:
    runs-on: ubuntu-latest
    timeout-minutes: 5
    outputs:
      matrix: ${{ steps.select.outputs.matrix }}
      has-jobs: ${{ steps.select.outputs.has-jobs }}
    steps:
      - uses: actions/checkout@v4
        with:
          fetch-depth: 0
      - id: select
        env:
          EVENT_NAME: ${{ github.event_name }}
          BASE_SHA: ${{ github.event.pull_request.base.sha }}
        run: |
          if [ "$EVENT_NAME" = "pull_request" ]; then
            node scripts/select-ci-jobs.mjs --base "$BASE_SHA"
          else
            node scripts/select-ci-jobs.mjs --all
          fi
```

Inside the selector, diff with `git diff --name-only "${base}...HEAD"` (three-dot merge-base diff). It isolates the PR's own changes even if the base branch moved forward, and matches local dry-runs against `main`.

## Guarding empty matrices

GitHub Actions fails if `matrix.include` is `[]`. Emit `has-jobs=true|false` alongside `matrix={"include":[...]}` and gate the matrix job:

```yaml
  scoped:
    name: ${{ matrix.name }}
    needs: plan
    if: needs.plan.outputs.has-jobs == 'true'
    runs-on: ubuntu-latest
    strategy:
      fail-fast: false
      matrix: ${{ fromJson(needs.plan.outputs.matrix) }}
```

Keep fast `checks` independent of `plan` (no `needs: plan`) so both start immediately.

## Branch protection and required checks

Never require an individual dynamically skipped matrix job name in branch protection; a PR that skips it will stay `Pending` forever. When branch protection needs a required check covering scoped jobs, add one lightweight aggregator job and require only that check name:

```yaml
  ci-gate:
    name: ci-gate
    needs: [checks, scoped]
    if: always()
    runs-on: ubuntu-latest
    steps:
      - env:
          CHECKS: ${{ needs.checks.result }}
          SCOPED: ${{ needs.scoped.result }}
        run: |
          [ "$CHECKS" = "success" ] || exit 1
          [ "$SCOPED" = "success" ] || [ "$SCOPED" = "skipped" ] || exit 1
```
