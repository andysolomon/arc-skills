#!/usr/bin/env bash
# Tests for scripts/check-tokens.ts: installs the skill's packages when node_modules/effect is missing
# (without the network it skips, except in CI), typechecks them, checks that the repo's own copies
# match tokens.css, then breaks each rule once and sees it fail. Needs Node 24.2 or newer.
#
#   bash arc-design/tests/test-tokens.sh
set -u
skill="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
repo="$(dirname "$skill")"
check="$skill/scripts/check-tokens.ts"
work="$(mktemp -d)"; trap 'rm -rf "${work:?}"' EXIT
pass=0; fail=0

if [ ! -d "$skill/node_modules/effect" ] && ! (cd "$skill" && npm ci --no-audit --no-fund > /dev/null 2>&1); then
  if [ -n "${CI:-}" ]; then echo "FAIL cannot install arc-design packages"; exit 1; fi
  echo "SKIP token tests (run npm install in arc-design)"; exit 0
fi
(cd "$skill" && npm run typecheck --silent) || { echo "FAIL typecheck"; exit 1; }

run() { # run <want exit> <label> <expected text> <args...>
  local want="$1" label="$2" text="$3" out code; shift 3
  out="$(cd "$work" && node "$check" "$@" 2>&1)"; code=$?
  if [ "$code" -eq "$want" ] && grep -qF -- "$text" <<<"$out"; then echo "PASS $label"; pass=$((pass + 1))
  else echo "FAIL $label (exit $code, wanted $want)"; echo "$out" | sed 's/^/  /' | head -8; fail=$((fail + 1)); fi
}

run 0 "the repo's known copies match" "PASS arc-html-response/template.html"
run 0 "the component kit matches" "PASS arc-html-response/components.html" "$repo/arc-html-response/components.html"
run 0 "tokens.css matches itself" "PASS arc-design/tokens.css" "$skill/tokens.css"
run 0 "--help prints the usage line" "usage: node check-tokens.ts" --help
run 1 "a missing file fails" "FAIL $work/none.css: file not found" "$work/none.css"

sed 's/--hi: *[^;]*;/--hi: #123456;/' "$skill/tokens.css" > "$work/changed.css"
run 1 "a changed dark and light value fails" "dark --hi is #123456, expected" "$work/changed.css"
run 1 "…and names the light one" "light --hi is #123456, expected" "$work/changed.css"
grep -v -- '--c2:' "$skill/tokens.css" > "$work/dropped.css"
run 1 "a .css copy may not drop a token" "dark --c2 is missing" "$work/dropped.css"
grep -v -- '--on-hi:' "$repo/arc-html-response/template.html" > "$work/dropped.html"
run 0 "an .html page may drop a token" "PASS $work/dropped.html" "$work/dropped.html"
sed 's/--hi: *[^;]*;/--hi: #123456;/' "$repo/arc-html-response/template.html" > "$work/changed.html"
run 1 "an .html page may not change one" "dark --hi is #123456" "$work/changed.html"
sed '/prefers-color-scheme: *light/,$ s/--bg: *[^;]*;/--bg: #fefefe;/' "$skill/tokens.css" > "$work/light.css"
run 1 "a changed light value fails" "light --bg is #fefefe" "$work/light.css"
printf ':root{--bg: var(--host-bg, #09090b);}' > "$work/fallback.css"
dark_bg="$(grep -m1 -- '--bg:' "$skill/tokens.css" | sed 's/.*--bg: *\([^;]*\);.*/\1/')"
printf '<style>:root{--bg: var(--host-bg, %s);}</style>' "$dark_bg" > "$work/fallback.html"
run 0 "a host fallback is unwrapped before it is compared" "PASS $work/fallback.html" "$work/fallback.html"

film="$skill/film/design.md"
run 0 "the film's design.md matches" "PASS arc-design/film/design.md" "$film"
sed 's/^  hi: *"[^"]*"/  hi: "#000001"/' "$film" > "$work/film-hi.md"
run 1 "a film colour that differs fails" "dark --hi (hi) is #000001" "$work/film-hi.md"
sed 's/fontFamily: *"Geist"/fontFamily: "Inter"/' "$film" > "$work/film-font.md"
run 1 "a film typeface that differs fails" "sans fontFamily is Inter" "$work/film-font.md"
grep -v 'cubic-bezier\|CustomEase' "$film" > "$work/film-ease.md"
run 1 "a film without the easing fails" "is not repeated in the file" "$work/film-ease.md"
sed 's/0\.[0-9]* seconds/9 seconds/' "$film" > "$work/film-enter.md"
run 1 "a film entrance that differs fails" 'entrance should say' "$work/film-enter.md"
printf 'nothing here' > "$work/film-empty.md"
run 1 "an empty film file fails every colour" "dark --bg (bg) is missing" "$work/film-empty.md"

run 1 "several files: each is reported" "PASS arc-design/tokens.css" "$skill/tokens.css" "$work/changed.css" "$work/none.css"
ln -s "$skill" "$work/linked"
out="$(node "$work/linked/scripts/check-tokens.ts" 2>&1)"; code=$?
if [ "$code" -eq 0 ] && grep -qF "PASS" <<<"$out"; then echo "PASS the symlinked copy checks the repo"; pass=$((pass + 1)); else echo "FAIL the symlinked copy checks the repo"; echo "$out" | head -5; fail=$((fail + 1)); fi
run 2 "an unknown option is a usage error" "usage: node check-tokens.ts" --nope

echo "--- $pass passed, $fail failed"
[ "$fail" -eq 0 ]
