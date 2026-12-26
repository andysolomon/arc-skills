#!/usr/bin/env bash
# Breaks each rule in scripts/check-layout.mjs once and sees it fail. Needs Chromium or
# Chrome; without one it prints SKIP, except in CI, where that is a failure.
set -u
skill="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
work="$(mktemp -d)"; trap 'rm -rf "${work:?}"' EXIT
pass=0; fail=0
try() { # try <label> <exit code> <expected text> <css> <body>
  printf '<!doctype html><html lang="en"><head><meta charset="utf-8"><title>t</title><style>body{margin:0;background:#fff;color:#111;font:16px sans-serif}%s</style></head><body><main>%s</main></body></html>' "$4" "$5" > "$work/page.html"
  local out code; out="$(node "$skill/scripts/check-layout.mjs" "$work/page.html" 2>&1)"; code=$?
  if [ $code -eq 3 ]; then [ -n "${CI:-}" ] && { echo "FAIL $out"; exit 1; }; echo "SKIP $out"; exit 0; fi
  if [ $code -eq "$2" ] && grep -qF -- "$3" <<<"$out"; then echo "PASS $1"; pass=$((pass + 1))
  else echo "FAIL $1"; echo "$out" | sed 's/^/  /'; fail=$((fail + 1)); fi
}
try "a plain page passes" 0 "ok  layout" "" "<h1>Hello</h1><p>Text</p>"
try "a wide box fails" 1 "scrolls sideways" ".w{width:600px}" '<div class="w">wide</div>'
try "a wide table in its own scroller passes" 0 "ok  layout" ".s{overflow-x:auto}.w{width:900px}" '<div class="s"><div class="w">wide</div></div>'
try "clipped text fails" 1 "text is cut off" ".c{width:60px;overflow:hidden;white-space:nowrap}" '<p class="c">a long line of text that does not fit</p>'
try "faint text fails" 1 "contrast" ".f{color:#bbb}" '<p class="f">faint</p>'
try "faint text in dark only fails, and names the view" 1 "320 dark" "@media (prefers-color-scheme:dark){body{background:#000}}" "<p>dark on dark</p>"
try "shrunken SVG text fails" 1 "text renders at" "svg{width:100%}" '<svg viewBox="0 0 2000 200"><text x="10" y="50" font-size="14">tiny</text></svg>'
try "arc-diagram in .dd-wrap passes" 0 "ok  layout" ".dd-wrap{width:100%;overflow-x:auto}.dd-wrap>svg[data-arc-diagram]{display:block;max-width:none;height:auto}" '<div class="dd-wrap"><svg data-arc-diagram="flowchart" viewBox="0 0 688 100" width="688" height="100"><text x="10" y="50" font-size="10.5">DB</text></svg></div>'
try "shrunken arc-diagram fails" 1 "text renders at" "svg{width:100%;height:auto}" '<svg data-arc-diagram="flowchart" viewBox="0 0 688 100" width="688" height="100"><text x="10" y="50" font-size="10.5">Ingest</text></svg>'
try "tiny svg text fails" 1 "text renders at" "" '<svg width="100" height="40" viewBox="0 0 100 40"><text x="5" y="25" font-size="8.5">too small</text></svg>'
try "a kit block without its CSS fails" 1 "no CSS on the page for .stats" "" '<div class="stats">1</div>'
try "a kit block with its CSS passes" 0 "ok  layout" ".stats{display:flex}" '<div class="stats">1</div>'
try "a diagram wider than a phone passes with a note" 0 "note: a diagram is wider than a phone" ".dd-wrap{overflow-x:auto}.dd{width:100%;min-width:680px}" '<div class="dd-wrap"><svg class="dd" viewBox="0 0 680 80"></svg></div>'
node "$skill/tests/worst-case.mjs" "$work/worst.html" >/dev/null
if node "$skill/scripts/check-layout.mjs" "$work/worst.html" > "$work/out" 2>&1; then echo "PASS worst-case page"; pass=$((pass + 1)); else echo "FAIL worst-case page"; cat "$work/out"; fail=$((fail + 1)); fi
# Fonts differ between machines, and the fallback ones are wider.
sed 's#</style>#body{letter-spacing:.2em}</style>#' "$work/worst.html" > "$work/wide.html"
if node "$skill/scripts/check-layout.mjs" "$work/wide.html" > "$work/out" 2>&1; then echo "PASS worst-case page in a wider font"; pass=$((pass + 1)); else echo "FAIL worst-case page in a wider font"; cat "$work/out"; fail=$((fail + 1)); fi
for f in template components scripted; do
  if node "$skill/scripts/check-layout.mjs" "$skill/$f.html" > "$work/out" 2>&1; then echo "PASS $f.html"; pass=$((pass + 1)); else echo "FAIL $f.html"; cat "$work/out"; fail=$((fail + 1)); fi
done
echo "--- $pass passed, $fail failed"
[ "$fail" -eq 0 ]
