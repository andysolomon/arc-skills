#!/usr/bin/env bash
# Installs arc-diagram's pinned packages and runs its typecheck and tests: the parser, themes,
# CLI, end-to-end pipeline, and the fast-check layout properties (fixed seed, 1000 runs each).
# Needs Node 24 and the network for npm ci.
#
#   bash arc-diagram/test/test-ci.sh
set -euo pipefail

cd "$(dirname "${BASH_SOURCE[0]}")/.."
npm ci --no-audit --no-fund
npm run check
