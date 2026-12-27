#!/usr/bin/env bash
# Runs what CI runs (.github/workflows/ci.yml), on this machine.
#
#   bash scripts/ci.sh             everything
#   bash scripts/ci.sh checks      the fast checks: skills install, tokens, evals files, page and inventory tests
#   bash scripts/ci.sh templates   the template and overlay tests (each runs npm ci; needs the network)
#
# The template tests use mktemp, so set TMPDIR to a disk with a few GB free when /tmp is small.
# Not run here or in CI: the eval cases themselves and evals/text-ablation. Both need a model.
set -uo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT"
what="${1:-all}"
pass=0; fail=0
step() { # step <label> <command...>
  local label="$1"; shift
  local log; log="$(mktemp)"
  if "$@" > "$log" 2>&1; then echo "PASS $label"; pass=$((pass + 1))
  else echo "FAIL $label"; tail -25 "$log" | sed 's/^/  /'; fail=$((fail + 1)); fi
  rm -f "$log"
}

CHECKS=(
  "skills install as open agent skills|bash scripts/check-skills.sh"
  "repo text: links, pins, repeats, budget|node scripts/check-text.mjs"
  "machine sync|bash scripts/test-sync.sh"
  "CI job selector|node scripts/test-ci-jobs.mjs"
  "token copies match arc-design|node arc-design/scripts/check-tokens.mjs"
  "component kit tokens match arc-design|node arc-design/scripts/check-tokens.mjs arc-html-response/components.html"
  "Salesforce token module matches arc-design|node arc-salesforce-engineering/template/scripts/sync-tokens.mjs arc-design/tokens.css --check"
  "skills are manual-only and follow the rules|node scripts/check-skill-rules.mjs"
  "evals files are well formed|node scripts/check-evals.mjs"
  "arc-sf limits tables agree|node scripts/check-sf-limits.mjs"
  "page lint tests|bash arc-html-response/tests/test-lint.sh"
  "page layout tests|bash arc-html-response/tests/test-layout.sh"
  "page figure tests|bash arc-html-response/tests/test-figure.sh"
  "app program lint tests|bash arc-web-production/tests/test-program-lint.sh"
  "page theme tests|bash arc-html-response/tests/test-themes.sh"
  "plan page lint tests|bash arc-plan-design/tests/test-lint.sh"
  "page chart tests|bash arc-html-response/tests/test-chart.sh"
  "chart tool|bash arc-chart/tests/test-chart.sh"
  "page capture tests|bash arc-html-response/tests/test-capture.sh"
  "architecture inventory test|bash arc-system-architecture/tests/test-inventory.sh"
  "feature map tool and example|bash arc-feature-map/tests/test-map.sh"
  "formal verification tool|bash arc-formal-verification/tests/test-formal.sh"
  "verification inventory|bash arc-verification/tests/test-inventory.sh"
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
run() { local entry; for entry in "$@"; do step "${entry%%|*}" bash -c "${entry#*|}"; done; }

case "$what" in
  checks) run "${CHECKS[@]}" ;;
  templates) run "${TEMPLATES[@]}" ;;
  all) run "${CHECKS[@]}"; run "${TEMPLATES[@]}" ;;
  *) echo "usage: bash scripts/ci.sh [checks|templates]"; exit 2 ;;
esac
echo "--- $pass passed, $fail failed"
[ "$fail" -eq 0 ]
