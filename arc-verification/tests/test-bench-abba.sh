#!/usr/bin/env bash
# Proves bench-abba.ts passes on identical workloads and fails closed on a planted slowdown.
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
SKILL="$ROOT/arc-verification"
if [ ! -d "$SKILL/node_modules/effect" ]; then
  (cd "$SKILL" && npm ci --no-audit --no-fund >/dev/null 2>&1) || (cd "$SKILL" && npm install --no-audit --no-fund >/dev/null 2>&1)
fi

if ! out_ok="$(node "$SKILL/scripts/bench-abba.ts" --base "node -e 'let s=0;for(let i=0;i<1e5;i++)s+=i'" --candidate "node -e 'let s=0;for(let i=0;i<1e5;i++)s+=i'" --pairs 2 --min-ms-delta 100 --max-time-pct 100 --max-ram-pct 100 2>&1)"; then
  echo "FAIL identical workload exited non-zero: $out_ok"
  exit 1
fi
grep -q "PASS interleaved A-B-B-A" <<<"$out_ok" || { echo "FAIL identical workload did not pass: $out_ok"; exit 1; }

if out_bad="$(node "$SKILL/scripts/bench-abba.ts" --base "sleep 0.02" --candidate "sleep 0.25" --pairs 1 --max-time-pct 25 --min-ms-delta 50 2>&1)"; then
  echo "FAIL planted slowdown was not caught: $out_bad"
  exit 1
fi
grep -q "time regressed" <<<"$out_bad" || { echo "FAIL unexpected failure output: $out_bad"; exit 1; }

echo "PASS interleaved ABBA bench gate"
