#!/usr/bin/env bash
# Installs the skill's pinned packages when they are missing, then runs its typecheck and tests
# (the storyboard check, the timing and the camera). No renderer, no voice. Without the network it
# skips, except in CI.
#
#   bash arc-diagram-content/tests/test-unit.sh
set -euo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")/.."
if [ ! -d node_modules/effect ] && ! npm ci --no-audit --no-fund > /dev/null 2>&1; then
  if [ -n "${CI:-}" ]; then echo "FAIL cannot install arc-diagram-content packages"; exit 1; fi
  echo "SKIP film tests (run npm install in arc-diagram-content)"; exit 0
fi
npm run --silent typecheck
npm run --silent test
