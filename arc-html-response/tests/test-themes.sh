#!/usr/bin/env bash
# Tests for themes: scripts/apply-theme.ts, scripts/check-theme.ts and the theme
# rules in scripts/lint.sh. Run: bash arc-html-response/tests/test-themes.sh
set -u

here=$(cd "$(dirname "$0")" && pwd)
skill=$(dirname "$here")
. "$here/packages.sh"; need_packages "$skill" "page theme tests"; typecheck "$skill"
lint="$skill/scripts/lint.sh"
apply="$skill/scripts/apply-theme.ts"
check="$skill/scripts/check-theme.ts"
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT

pass=0 fail=0
run() { # run <want-exit> <name> <needle or ""> <command...>
  local want=$1 name=$2 needle=$3 out code; shift 3
  out=$("$@" 2>&1); code=$?
  if [ "$code" -ne "$want" ]; then
    echo "not ok  $name: exit $code, want $want"; echo "$out" | sed 's/^/        /'; fail=$((fail + 1)); return
  fi
  if [ -n "$needle" ] && ! grep -qF -- "$needle" <<<"$out"; then
    echo "not ok  $name: output lacks '$needle'"; echo "$out" | sed 's/^/        /'; fail=$((fail + 1)); return
  fi
  echo "ok      $name"; pass=$((pass + 1))
}

# Every theme on the template and on the whole component kit: lint and token check pass.
for t in "$skill"/themes/*.css; do
  name=$(basename "$t" .css)
  run 0 "$name-apply-template" "apply-theme: $name" node "$apply" "$name" "$skill/template.html" "$work/$name.html"
  run 0 "$name-template-lint" PASS bash "$lint" "$work/$name.html"
  run 0 "$name-template-tokens" "PASS" node "$check" "$work/$name.html"
  node "$apply" "$name" "$skill/components.html" "$work/$name-kit.html" >/dev/null
  run 0 "$name-kit-lint" PASS bash "$lint" "$work/$name-kit.html"
  run 0 "$name-kit-tokens" PASS node "$check" "$work/$name-kit.html"
  run 1 "$name-apply-twice" "already has a theme" node "$apply" "$name" "$work/$name.html" "$work/$name-again.html"
done

run 1 unknown-theme-apply 'no theme "neon"' node "$apply" neon "$skill/template.html" "$work/neon.html"

# A paper page may carry only the theme's font links.
sed 's|<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>|<link rel="stylesheet" href="https://example.com/x.css">|' "$work/paper.html" > "$work/paper-badlink.html"
run 1 paper-other-link "not one of the paper theme's font links" bash "$lint" "$work/paper-badlink.html"
grep -v '<link ' "$work/paper.html" > "$work/paper-nofonts.html"
run 0 paper-no-fonts "without its font links" bash "$lint" "$work/paper-nofonts.html"

# The default theme still bans every <link>, the font links included.
sed 's|<title>\([^<]*\)</title>|<title>\1</title><link rel="preconnect" href="https://fonts.googleapis.com">|' "$skill/template.html" > "$work/arc-link.html"
run 1 default-link "<link> is blocked" bash "$lint" "$work/arc-link.html"

# A marker naming a theme that does not exist.
sed 's|/\* theme: paper\.|/* theme: neon.|' "$work/paper.html" > "$work/neon-marker.html"
run 1 unknown-theme-lint 'theme "neon" has no themes/neon.css' bash "$lint" "$work/neon-marker.html"
run 1 unknown-theme-tokens 'has no themes/neon.css' node "$check" "$work/neon-marker.html"

# Token check: a changed value, a dropped token, missing rules, no marker.
sed 's|--blue:light-dark(#2B5FD3,#7AA9F7);|--blue:light-dark(#0000ff,#7AA9F7);|' "$work/paper.html" > "$work/paper-blue.html"
run 1 paper-changed-token "--blue is light-dark(#0000ff,#7AA9F7)" node "$check" "$work/paper-blue.html"
grep -v -- '--amber:' "$work/paper.html" > "$work/paper-noamber.html"
run 1 paper-dropped-token "--amber is missing" node "$check" "$work/paper-noamber.html"
sed 's|/\* theme rules: paper|/* rules|' "$work/paper.html" > "$work/paper-norules.html"
run 1 paper-no-rules "theme rules block" node "$check" "$work/paper-norules.html"
run 1 no-marker "no /* theme: <name> */ marker" node "$check" "$skill/template.html"

# apply-theme.ts: its usage, the pages it can't theme, and where it writes.
run 2 apply-no-args "usage: node apply-theme.ts" node "$apply"
run 2 apply-one-arg "usage: node apply-theme.ts" node "$apply" paper
printf '<style>body{color:red}</style>' > "$work/noroot.html"
run 1 apply-no-root "has no :root token block" node "$apply" paper "$work/noroot.html" "$work/x.html"
sed 's#</style>##' "$skill/template.html" > "$work/nostyle.html"
run 1 apply-no-style "has no </style>" node "$apply" paper "$work/nostyle.html" "$work/x.html"
printf ':root{--a:1' > "$work/unbalanced.html"
run 1 apply-unbalanced "unbalanced braces" node "$apply" paper "$work/unbalanced.html" "$work/x.html"
run 1 apply-missing-input "cannot read $work/none.html" node "$apply" paper "$work/none.html" "$work/x.html"
cp "$skill/template.html" "$work/inplace.html"
run 0 apply-in-place "apply-theme: paper on $work/inplace.html" node "$apply" paper "$work/inplace.html"
run 0 in-place-tokens PASS node "$check" "$work/inplace.html"

# check-theme.ts: its usage, a missing file, and several files in one run.
run 2 check-no-args "usage: node check-theme.ts" node "$check"
run 0 check-help "usage: node check-theme.ts" node "$check" --help
run 1 check-missing-file "file not found" node "$check" "$work/none.html"
run 1 check-several "FAIL $work/paper-blue.html" node "$check" "$work/paper.html" "$work/paper-blue.html"

# installed skills are symlinks, and the check must still run through one
ln -s "$skill" "$work/linked"
run 1 check-through-symlink "rules block" node "$work/linked/scripts/check-theme.ts" "$work/paper-norules.html"

# Paper is the slide look of arc-plan-design's paper theme, value for value: fail when the two drift.
plan="$skill/../arc-plan-design/scripts/themes.ts"
if [ -f "$plan" ] && [ ! -d "$skill/../arc-plan-design/node_modules" ] && ! (cd "$skill/../arc-plan-design" && npm ci --no-audit --no-fund > /dev/null 2>&1); then
  if [ -n "${CI:-}" ]; then echo "FAIL    paper-matches-plan-look: cannot install arc-plan-design packages"; fail=$((fail + 1)); else echo "skip    paper-matches-plan-look: run npm install in arc-plan-design"; fi
elif [ -f "$plan" ]; then
  out=$(node --input-type=module -e "
    import { readThemeNow, rootTokens } from '$plan';
    const SLIDE_TOKENS = rootTokens((await readThemeNow('paper')).slideTokens);
    import { readFileSync } from 'node:fs';
    import { tokensAfter } from '$check';
    const paper = tokensAfter(readFileSync('$skill/themes/paper.css', 'utf8'), /\\/\\*\\s*theme:/);
    const norm = (v) => (v ?? 'missing').replace(/\s+/g, '').replace(/\x27/g, '\x22');
    const bad = Object.entries(SLIDE_TOKENS).filter(([k, v]) => norm(paper.get(k)) !== norm(v)).map(([k, v]) => k + ' paper=' + paper.get(k) + ' plan=' + norm(v));
    console.log(bad.length ? 'DRIFT ' + bad.join('; ') : 'SAME');
  " 2>&1)
  run 0 paper-matches-plan-look SAME echo "$out"
else
  echo "skip    paper-matches-plan-look: arc-plan-design not installed next to this skill"
fi

echo
echo "$pass passed, $fail failed"
[ "$fail" -eq 0 ]
