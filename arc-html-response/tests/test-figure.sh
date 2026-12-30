#!/usr/bin/env bash
# Checks the Effect TS page tools: component.ts prints one kit block without the rest of the file,
# and figure.ts embeds a diagram, runs the checks and writes one combined screenshot. It installs
# the skill's packages (and arc-design's, for the token check) when node_modules/effect is missing; without the network it skips, except in CI.
set -u
skill="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
work="$(mktemp -d)"; trap 'rm -rf "${work:?}"' EXIT
pass=0; fail=0
ok() { echo "PASS $1"; pass=$((pass + 1)); }
no() { echo "FAIL $1"; shift; echo "$@" | sed 's/^/  /'; fail=$((fail + 1)); }

. "$skill/tests/packages.sh"; need_packages "$skill" "page figure tests"; need_packages "$skill/../arc-design" "page figure tests"

if (cd "$skill" && npm run typecheck --silent > "$work/typecheck.log" 2>&1); then ok "page tools typecheck"; else no "page tools typecheck" "$(cat "$work/typecheck.log")"; fi

out="$(node "$skill/scripts/component.ts" steps 2>&1)"
if grep -q "component: steps" <<<"$out" && grep -q "steps-bar" <<<"$out" && ! grep -q "component: stats" <<<"$out"; then ok "component.ts prints one block"; else no "component.ts prints one block" "$out"; fi
if node "$skill/scripts/component.ts" nope > /dev/null 2>&1; then no "component.ts rejects an unknown name" "exit 0"; else ok "component.ts rejects an unknown name"; fi
if node "$skill/scripts/component.ts" > /dev/null 2>&1; then no "component.ts prints usage on no arguments" "exit 0"; else ok "component.ts prints usage on no arguments"; fi

node --input-type=module -e '
import { readFileSync, writeFileSync } from "node:fs";
const t = readFileSync(process.argv[1], "utf8");
const body = `<main><h1>Diagram check</h1><div class="dd-wrap" data-diagram="main"><!-- figure:main --></div><p class="note dd-hint">Scroll sideways.</p></main>`;
writeFileSync(process.argv[2], t.replace(/<main>[\s\S]*<\/main>/, body));
' "$skill/template.html" "$work/page.html"

out="$(node "$skill/scripts/figure.ts" "$work/page.html" --shots "$work/shots" 2>&1)"; code=$?
if [ "$code" -eq 0 ] && grep -q "^lint:" <<<"$out" && grep -q "^layout:" <<<"$out" && grep -q "^tokens:" <<<"$out"; then ok "figure.ts checks a hand-drawn page"; else no "figure.ts checks a hand-drawn page" "$out"; fi
if [ -f "$work/shots/sheet.png" ]; then ok "figure.ts writes one combined screenshot"; else no "figure.ts writes one combined screenshot" "$out"; fi

mkdir -p "$work/repo/src"
printf 'line 1\nline 2\nline 3\n' > "$work/repo/src/app.ts"
node --input-type=module -e '
import { readFileSync, writeFileSync } from "node:fs";
const t = readFileSync(process.argv[1], "utf8");
const okBody = `<main><h1>Refs ok</h1><p>See <code>src/app.ts:1-3</code>.</p></main>`;
const badBody = `<main><h1>Refs bad</h1><p>See <code>src/app.ts:1-9</code> and <span class="at">src/missing.ts:4</span>.</p></main>`;
writeFileSync(process.argv[2], t.replace(/<main>[\s\S]*<\/main>/, okBody));
writeFileSync(process.argv[3], t.replace("</style>", ".at{color:var(--dim)}\n</style>").replace(/<main>[\s\S]*<\/main>/, badBody));
' "$skill/template.html" "$work/refs-ok.html" "$work/refs-bad.html"

out="$(node "$skill/scripts/figure.ts" "$work/refs-ok.html" --root "$work/repo" --shots "$work/shots-ok" 2>&1)"; code=$?
if [ "$code" -eq 0 ] && grep -q "^refs: ok (1 verified)" <<<"$out"; then ok "figure.ts verifies valid path:line refs"; else no "figure.ts verifies valid path:line refs" "$out"; fi
out="$(node "$skill/scripts/figure.ts" "$work/refs-bad.html" --root "$work/repo" --shots "$work/shots-bad" 2>&1)"; code=$?
if [ "$code" -eq 0 ] && grep -q "exceeds file length (3 lines)" <<<"$out" && grep -q "file not found" <<<"$out"; then ok "figure.ts warns on out-of-range and missing path:line refs"; else no "figure.ts warns on out-of-range and missing path:line refs" "$out"; fi

if [ -f "$skill/../arc-diagram/src/cli.ts" ] && [ -d "$skill/../arc-diagram/node_modules" ]; then
  printf 'flowchart TB\n  A([Browser]) -->|request| B[API]\n  B --> C[(Store)]\n' > "$work/flow.mmd"
  out="$(node "$skill/scripts/figure.ts" "$work/page.html" --diagram "$work/flow.mmd" --shots "$work/shots2" 2>&1)"; code=$?
  if [ "$code" -eq 0 ] && grep -q 'data-arc-diagram="flowchart"' "$work/page.html" && grep -q 'data-diagram="main"' "$work/page.html"; then ok "figure.ts renders and embeds a diagram"; else no "figure.ts renders and embeds a diagram" "$out"; fi
else
  echo "SKIP figure.ts diagram embed (arc-diagram packages not installed)"
fi
echo "--- $pass passed, $fail failed"
[ "$fail" -eq 0 ]
