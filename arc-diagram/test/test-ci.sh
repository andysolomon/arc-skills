#!/usr/bin/env bash
# Installs arc-diagram's pinned packages and runs its typecheck and tests: the parser, themes,
# CLI, end-to-end pipeline, and the fast-check layout properties (fixed seed, 1000 runs each).
# Then verifies the formal-arc-diagram claims: each one runs on the real code, every listed
# break is caught, and no covered file changed since the claim was last synced.
# Needs Node 24 and the network for npm ci.
#
#   bash arc-diagram/test/test-ci.sh
set -euo pipefail

cd "$(dirname "${BASH_SOURCE[0]}")/.."
npm ci --no-audit --no-fund
npm run check

cd ..
# The claims don't depend on each other, so they run side by side. Each report is printed whole.
formal=.agents/skills/formal-arc-diagram
reports=$(mktemp -d)
trap 'rm -rf "$reports"' EXIT
pids=()
for claim in "$formal"/claims/*/; do
  node "$formal/scripts/formal.mjs" verify "$(basename "$claim")" > "$reports/$(basename "$claim")" 2>&1 &
  pids+=("$!")
done
failed=0
for pid in "${pids[@]}"; do wait "$pid" || failed=1; done
cat "$reports"/*
exit "$failed"
