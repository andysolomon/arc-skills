#!/usr/bin/env bash
# Installs the skill's pinned packages when they are missing, then runs its typecheck and tests.
# No model. Without the network it skips, except in CI.
set -euo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")/.."
if [ ! -d node_modules ] && ! npm ci --no-audit --no-fund > /dev/null 2>&1; then
  if [ -n "${CI:-}" ]; then echo "FAIL cannot install arc-diff packages"; exit 1; fi
  echo "SKIP diff tests (run npm install in arc-diff)"; exit 0
fi
npm run --silent typecheck
npm run --silent test
