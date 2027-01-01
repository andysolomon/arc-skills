#!/usr/bin/env bash
# Runs what CI runs (.github/workflows/ci.yml), on this machine.
#
#   bash scripts/ci.sh             everything
#   bash scripts/ci.sh checks      the fast checks: skills install, tokens, evals files, page and inventory tests
#   bash scripts/ci.sh templates   the template and overlay tests (each runs npm ci; needs the network)
#
# The template tests use mktemp, so set TMPDIR to a disk with a few GB free when /tmp is small.
# Not run here or in CI: the eval cases themselves and evals/text-ablation. Both need a model.
# The checks in scripts/ are TypeScript on Effect. This installs their packages (scripts/package.json)
# once, when scripts/node_modules/effect is missing. Without the network it skips them, except in CI.
set -uo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT"
what="${1:-all}"
pass=0; fail=0; skip=0
step() { # step <label> <command...>
  local label="$1"; shift
  local log; log="$(mktemp)"
  if "$@" > "$log" 2>&1; then echo "PASS $label"; pass=$((pass + 1))
  else echo "FAIL $label"; tail -25 "$log" | sed 's/^/  /'; fail=$((fail + 1)); fi
  rm -f "$log"
}

CHECKS=(
  "skills install as open agent skills|bash scripts/check-skills.sh"
  "repo text: links, pins, repeats, budget|node scripts/check-text.ts"
  "machine sync|bash scripts/test-sync.sh"
  "CI job selector|node scripts/test-ci-jobs.ts"
  "mutation gate on repo scripts|node scripts/check-mutations.ts"
  "deterministic issue workflow|node scripts/test-issue-workflow.ts"
  "friction audit tool|node scripts/test-friction-audit.ts"
  "repo weeding scanner|node scripts/test-weed-repo.ts"
  "module boundary tests|node scripts/test-boundaries.ts"
  "module boundaries and suppressions|node scripts/check-boundaries.ts"
  "scripts typecheck|npm --prefix scripts run --silent typecheck"
  "token copies and the component kit match arc-design; its rules|bash arc-design/tests/test-tokens.sh"
  "Salesforce token module matches arc-design|node arc-salesforce-engineering/template/scripts/sync-tokens.mjs arc-design/tokens.css --check"
  "skills are manual-only and follow the rules|node scripts/check-skill-rules.ts"
  "evals files are well formed|node scripts/check-evals.ts"
  "arc-sf limits tables agree|node scripts/check-sf-limits.ts"
  "page lint tests|node arc-html-response/tests/test-lint.ts"
  "page layout tests|node arc-html-response/tests/test-layout.ts"
  "page figure tests|node arc-html-response/tests/test-figure.ts"
  "app program lint tests|bash arc-web-production/tests/test-program-lint.sh"
  "page theme tests|node arc-html-response/tests/test-themes.ts"
  "plan page lint tests|bash arc-plan-design/tests/test-lint.sh"
  "page chart tests|node arc-html-response/tests/test-chart.ts"
  "chart tool|bash arc-chart/tests/test-chart.sh"
  "diff tool|bash arc-diff/tests/test-diff.sh"
  "sport chart tool|bash arc-sport-chart/tests/test-chart.sh"
  "page capture tests|node arc-html-response/tests/test-capture.ts"
  "architecture inventory test|bash arc-system-architecture/tests/test-inventory.sh"
  "feature map tool and example|bash arc-feature-map/tests/test-map.sh"
  "formal verification tool|bash arc-formal-verification/tests/test-formal.sh"
  "verification inventory|bash arc-verification/tests/test-inventory.sh"
  "interleaved ABBA bench gate|bash arc-verification/tests/test-bench-abba.sh"
  "plan progress scripts|bash arc-planning-work/tests/test-progress.sh"
  "arc-3d entry guard|bash arc-3d/tests/test-entry-guard.sh"
  "diagram film storyboard, timing and camera|bash arc-diagram-content/tests/test-unit.sh"
  "eval runner and tally|bash arc-eval/tests/test-eval.sh"
  "Salesforce JWT exchange|bash arc-sf-jwt-bearer/tests/test-jwt.sh"
)
TEMPLATES=(
  "arc-web-production template|bash arc-web-production/tests/test-template.sh"
  "arc-salesforce-engineering template|bash arc-salesforce-engineering/tests/test-template.sh"
  "arc-interaction overlay|bash arc-interaction/tests/test-overlay.sh"
  "arc-realtime overlay|bash arc-realtime/tests/test-overlay.sh"
  "arc-3d overlay|bash arc-3d/tests/test-overlay.sh"
  "arc-feature-map app CLI|bash arc-feature-map/tests/test-app.sh"
  "arc-feature-map example, driven|bash arc-feature-map/tests/test-example.sh"
  "arc-feature-map terminal example, driven|bash arc-feature-map/tests/test-tui.sh"
  "arc-formal-verification example, checked|bash arc-formal-verification/tests/test-example.sh"
  "arc-diagram renderer|bash arc-diagram/test/test-ci.sh"
  "arc-diagram-content example film, built|bash arc-diagram-content/tests/test-film.sh"
  "arc-interaction and arc-3d together|bash arc-3d/tests/test-combine.sh"
)

# Installs the packages that the TypeScript checks in scripts/ need. Sets NEEDS_PACKAGES when it can't.
NEEDS_PACKAGES=""
install_packages() {
  [ -d scripts/node_modules/effect ] && return 0
  local log; log="$(mktemp)"
  if (cd scripts && npm ci --no-audit --no-fund) > "$log" 2>&1; then rm -f "$log"; return 0; fi
  if [ -n "${CI:-}" ]; then
    echo "FAIL cannot install the packages of scripts/ (npm ci in scripts/), so no TypeScript check can run"
    tail -15 "$log" | sed 's/^/  /'; rm -f "$log"; exit 1
  fi
  rm -f "$log"; NEEDS_PACKAGES=1
  echo "note: the packages of scripts/ are not installed and npm ci failed (no network?): the checks that run scripts/ are skipped"
}
run() {
  local entry command
  for entry in "$@"; do
    command="${entry#*|}"
    if [ -n "$NEEDS_PACKAGES" ] && [[ "$command" == "node scripts/"* || "$command" == "npm --prefix scripts "* ]]; then
      echo "SKIP ${entry%%|*} (packages of scripts/ not installed)"; skip=$((skip + 1)); continue
    fi
    step "${entry%%|*}" bash -c "$command"
  done
}

case "$what" in
  checks|all) install_packages ;;
esac
case "$what" in
  checks) run "${CHECKS[@]}" ;;
  templates) run "${TEMPLATES[@]}" ;;
  all) run "${CHECKS[@]}"; run "${TEMPLATES[@]}" ;;
  *) echo "usage: bash scripts/ci.sh [checks|templates]"; exit 2 ;;
esac
echo "--- $pass passed, $fail failed$([ "$skip" -gt 0 ] && echo ", $skip skipped")"
if [ "$pass" -eq 0 ] && [ "$fail" -eq 0 ]; then
  echo "FAIL zero-work guard: no checks ran"
  exit 1
fi
if [ -n "${CI:-}" ] && [ "$skip" -gt 0 ]; then
  echo "FAIL zero-work guard: $skip check(s) skipped in CI"
  exit 1
fi
[ "$fail" -eq 0 ]
