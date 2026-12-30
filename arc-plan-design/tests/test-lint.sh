#!/usr/bin/env bash
# Installs the skill's pinned packages when they are missing, then runs its typecheck and its
# unit tests, and tests scripts/lint.ts: the examples pass, the templates fail only on their
# placeholders, and each broken copy of an example fails for its own reason. Also tests
# scripts/apply-theme.ts. Without the network it skips, except in CI.
#
#   bash arc-plan-design/tests/test-lint.sh
set -uo pipefail

DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
if [ ! -d "$DIR/node_modules" ] && ! (cd "$DIR" && npm ci --no-audit --no-fund > /dev/null 2>&1); then
  if [ -n "${CI:-}" ]; then echo "FAIL cannot install arc-plan-design packages"; exit 1; fi
  echo "SKIP plan page tests (run npm install in arc-plan-design)"; exit 0
fi
LINT="$DIR/scripts/lint.ts"
APPLY="$DIR/scripts/apply-theme.ts"
TMP="$(mktemp -d)"; export TMP; trap 'rm -rf "$TMP"' EXIT
pass=0; fail=0
ok() { echo "PASS $1"; pass=$((pass + 1)); }
no() { echo "FAIL $1"; echo "$2" | sed 's/^/  /'; fail=$((fail + 1)); }

# expect <name> <exit code> <text the output must contain> <file>
expect() {
  local out code
  out="$(node "$LINT" "$4" 2>&1)"; code=$?
  if [ "$code" = "$2" ] && grep -qF -- "$3" <<<"$out"; then ok "$1"; else no "$1 (exit $code, wanted $2 and \"$3\")" "$out"; fi
}

# broken <name> <perl substitution> : a copy of the sheet example (paper theme) with one change
BASE="$DIR/examples/skill-plan-sheet.html"
broken() { perl -0pe "$2" "$BASE" > "$TMP/$1.html"; echo "$TMP/$1.html"; }
# slide <name> <perl substitution> : the same, from the slides example put on paper
SLIDES="$TMP/slides-paper-base.html"
node "$APPLY" paper "$DIR/examples/skill-plan-slides.html" "$SLIDES" >/dev/null
slide() { perl -0pe "$2" "$SLIDES" > "$TMP/$1.html"; echo "$TMP/$1.html"; }
# arc <name> <perl substitution> : the same, from the nine-phase sheet, which is in arc
ARC="$DIR/examples/miniplan-v1-sheet.html"
arc() { perl -0pe "$2" "$ARC" > "$TMP/$1.html"; echo "$TMP/$1.html"; }

if out="$(cd "$DIR" && npm run --silent typecheck 2>&1)"; then ok "typecheck"; else no "typecheck" "$out"; fi
if out="$(cd "$DIR" && npm run --silent test 2>&1)"; then ok "unit tests"; else no "unit tests" "$(tail -30 <<<"$out")"; fi

for f in "$DIR"/examples/*.html; do expect "example $(basename "$f")" 0 PASS "$f"; done

for t in sheet board slides; do
  out="$(node "$LINT" "$DIR/$t.html" 2>&1)"
  if [ "$(grep -c '^FAIL' <<<"$out")" = 1 ] && grep -qF placeholder <<<"$out"; then ok "template $t fails only on placeholders"
  else no "template $t fails only on placeholders" "$out"; fi
done

expect script 1 '<script>' "$(broken script 's|</main>|<script>alert(1)</script></main>|')"
expect handler 1 'on*= handler' "$(broken handler 's|<main>|<main onclick="x()">|')"
expect form 1 'blocked tag <form>' "$(broken form 's|</main>|<form></form></main>|')"
expect other-link 1 'is not the font block' "$(broken other-link 's|</head>|<link rel="stylesheet" href="https://example.com/a.css"></head>|')"
expect no-fonts 1 'stylesheet <link> from look.md is missing' "$(broken no-fonts 's|<link rel="stylesheet"[^>]*>||')"
expect font-face 1 '@font-face' "$(broken font-face 's|</style>|\@font-face{font-family:X;src:url(https://x.test/x.woff2)}</style>|')"
expect token 1 'token --red is' "$(broken token 's|--red:#E5402F;|--red:#FF0000;|')"
expect missing-token 1 'token --fill is missing' "$(broken missing-token 's|--fill:#ECEAE3;||')"
expect dark-mode 1 'light only' "$(broken dark-mode 's|</style>|\@media (prefers-color-scheme:dark){body{color:#fff}}</style>|')"
expect motion 1 'outside @media' "$(broken motion 's|</style>|.x{transition:opacity .2s}</style>|')"
expect gradient 1 'gradient' "$(broken gradient 's|</style>|.x{background:linear-gradient(red,blue)}</style>|')"
expect radius 1 'border-radius' "$(broken radius 's|</style>|.box{border-radius:8px}</style>|')"
expect blur 1 'blurred shadow' "$(broken blur 's|</style>|.x{box-shadow:0px 4px 12px var(--ink)}</style>|')"
expect two-now 1 'phase rows in the now state' "$(broken two-now 's|class="box ph enter"|class="box lift ph enter"|')"
expect local-path 1 'local path' "$(broken local-path 's|</main>|<p>/home/someone/plan.md</p></main>|')"
expect placeholder 1 'placeholder' "$(broken placeholder 's|</main>|<p>{{todo}}</p></main>|')"

# the rest of the rules, one broken copy each
expect js-url 1 'javascript: URL' "$(broken js-url 's|</main>|<a href="javascript:void(0)">x</a></main>|')"
for t in iframe embed object base button select textarea; do expect "tag-$t" 1 "blocked tag <$t>" "$(broken "tag-$t" "s|</main>|<$t></$t></main>|")"; done
expect meta-refresh 1 'meta refresh' "$(broken meta-refresh 's|</head>|<meta http-equiv="refresh" content="0;url=https://x.test"></head>|')"
expect import 1 '@import in <style>' "$(broken import 's|</style>|\@import url(https://x.test/a.css);</style>|')"
expect two-style 1 'expected one <style> block, found 2' "$(broken two-style 's|</head>|<style>a{}</style></head>|')"
expect conic 1 'gradient' "$(broken conic 's|</style>|.x{background:conic-gradient(red,blue)}</style>|')"
expect motion-after-guard 1 'outside @media' "$(broken motion-after-guard 's|</style>|\@media (prefers-reduced-motion:no-preference){.x{animation:a 1s}}.y{animation:b 1s}</style>|')"
expect motion-guarded 0 PASS "$(broken motion-guarded 's|</style>|\@media (prefers-reduced-motion: no-preference){.x{animation:a 1s}.y{transition:a 1s}}</style>|')"
expect snap-none 0 PASS "$(broken snap-none 's|</style>|html{scroll-snap-type:none}</style>|')"
expect round-dots 0 PASS "$(broken round-dots 's|</style>|.x{border-radius: 50%}</style>|')"
expect two-lanes 1 '2 lane boxes in the now state' "$(broken two-lanes 's|</main>|<span class="kick now">A · now</span><span class="kick now">B ·now</span></main>|')"
expect alerts 0 '3 risk boxes' "$(broken alerts 's|</main>|<div class="box alert"></div><div class="box alert"></div><div class="box alert"></div></main>|')"
expect dead-link 1 'link to #nope' "$(broken dead-link 's|</main>|<a href="#nope">x</a></main>|')"
expect img-local 1 'image not from https: or data: (/x.png)' "$(broken img-local 's|</main>|<img src="/x.png" alt=""></main>|')"
expect img-http 1 'image not from https: or data:' "$(broken img-http 's|</main>|<img src="http://x.test/x.png" alt=""></main>|')"
expect img-https 0 PASS "$(broken img-https 's|</main>|<img src="https://x.test/x.png" alt=""></main>|')"
expect img-data 0 PASS "$(broken img-data 's|</main>|<img src="data:image/png;base64,AAAA" alt=""></main>|')"
expect path-users 1 'local path' "$(broken path-users 's|</main>|<p>/Users/x/p</p></main>|')"
expect path-tmp 1 'local path' "$(broken path-tmp 's|</main>|<p>/tmp/x</p></main>|')"
expect path-windows 1 'local path' "$(broken path-windows 's|</main>|<p>C:\\Users\\x</p></main>|')"
expect path-in-style 0 PASS "$(broken path-in-style 's|</style>|.y{content:"/home/x"}</style>|')"
expect no-title 0 'WARN' "$(broken no-title 's|<title>[^<]*</title>||')"
expect no-viewport 0 'missing viewport meta' "$(broken no-viewport 's|<meta name="viewport"[^>]*>||')"
expect no-lang 0 'missing lang on <html>' "$(broken no-lang 's|<html[^>]*>|<html>|')"
expect em-dash 0 'em dash in the text' "$(broken em-dash 's|</main>|<p>a — b</p></main>|')"
expect em-dash-comment 0 PASS "$(broken em-dash-comment 's|</main>|<!-- a — b --></main>|')"
expect handler-newline 1 'on*= handler' "$(broken handler-newline 's|<main>|<main\nonload=x()>|')"
expect no-style 1 'expected one <style> block, found 0' "$(broken no-style 's|<style[^>]*>.*?</style>||s')"
expect theme-bad-name 1 'no /* theme: <name> */' "$(broken theme-bad-name 's|theme: paper\.|theme: ../x.|')"
head -c 600000 /dev/zero | tr '\0' x > "$TMP/pad"
perl -0pe 'BEGIN { local $/; open P, "<", "$ENV{TMP}/pad"; $pad = <P> } s|</main>|<!-- $pad --></main>|' "$BASE" > "$TMP/big.html"
expect big-file 1 'over 512 KiB' "$TMP/big.html"

# the command line: a missing file, several files, no files
out="$(node "$LINT" "$TMP/nope.html" 2>&1)"; code=$?
if [ "$code" = 1 ] && [ "$out" = "FAIL $TMP/nope.html: cannot read (ENOENT)" ]; then ok "missing file"; else no "missing file (exit $code)" "$out"; fi
out="$(node "$LINT" "$TMP" 2>&1)"; code=$?
if [ "$code" = 1 ] && grep -qF 'cannot read (EISDIR)' <<<"$out"; then ok "folder instead of a page"; else no "folder instead of a page (exit $code)" "$out"; fi
out="$(node "$LINT" "$DIR/examples/skill-plan-sheet.html" "$TMP/script.html" "$DIR/examples/skill-plan-board.html" 2>/dev/null)"; code=$?
if [ "$code" = 1 ] && [ "$(grep -c '^PASS' <<<"$out")" = 2 ] && grep -qF "FAIL $TMP/script.html:" <<<"$out"; then ok "several files, in order, one exit code"; else no "several files (exit $code)" "$out"; fi
out="$(node "$LINT" 2>&1 >/dev/null)"; code=$?
if [ "$code" = 2 ] && [ "$out" = "usage: lint.ts <page.html> [more.html ...]" ]; then ok "no files is a usage error"; else no "no files is a usage error (exit $code)" "$out"; fi

# slides: light-dark() tokens, the one switch, one shadow per slide, links that land
expect slide-dark-token 1 'token --paper is' "$(slide slide-dark-token 's|--paper:light-dark\(#F6F5F0,#141412\);|--paper:light-dark(#F6F5F0,#000000);|')"
expect slide-no-blue 1 'token --blue is missing' "$(slide slide-no-blue 's|--blue:light-dark\([^)]*\);||')"
expect slide-input 1 'the only input' "$(slide slide-input 's|</aside>|<input type="text" id="q"></aside>|')"
expect slide-two-lifts 1 'slide 2 has 2 shadowed boxes' "$(slide slide-two-lifts 's|<div class="box enter"><p class="kick">6 · next|<div class="box lift"><p class="kick">6 · next|')"
expect slide-dead-link 1 'link to #s8' "$(slide slide-dead-link 's|<section class="slide" id="s8">|<section class="slide" id="s9">|')"
expect slide-snap 1 'scroll snapping' "$(slide slide-snap 's|</style>|html{scroll-snap-type:y mandatory}</style>|')"
expect sheet-light-dark 1 'light only' "$(broken sheet-light-dark 's|--ink:#121211;|--ink:light-dark(#121211,#ECEAE3);|')"
expect sheet-input 1 'the only input' "$(broken sheet-input 's|</main>|<input type="checkbox" id="flip"></main>|')"

# installed skills are symlinks, and the lint must still run through one
ln -s "$DIR" "$TMP/linked"
out="$(node "$TMP/linked/scripts/lint.ts" "$TMP/script.html" 2>&1)"; code=$?
if [ "$code" = 1 ] && grep -qF '<script>' <<<"$out"; then ok "lint runs through a symlink"; else no "lint runs through a symlink (exit $code)" "$out"; fi

# themes: the templates carry arc, and a theme swap is lossless in both directions
for t in sheet board slides; do
  if grep -q '/\* theme: arc\.' "$DIR/$t.html"; then ok "template $t is in arc by default"; else no "template $t is in arc by default" "no arc marker"; fi
done
for f in sheet board slides examples/skill-plan-board examples/skill-plan-slides examples/miniplan-v1-sheet; do
  a="$TMP/rt-$(basename "$f")"
  node "$APPLY" arc "$DIR/$f.html" "$a-arc.html" >/dev/null
  node "$APPLY" paper "$DIR/$f.html" "$a-paper.html" >/dev/null
  node "$APPLY" arc "$a-paper.html" "$a-back.html" >/dev/null
  if cmp -s "$DIR/$f.html" "$a-arc.html"; then ok "$f matches themes/arc.css"; else no "$f matches themes/arc.css" "run: node scripts/apply-theme.ts arc $f.html"; fi
  if cmp -s "$DIR/$f.html" "$a-back.html"; then ok "$f survives arc to paper to arc"; else no "$f survives arc to paper to arc" "$(diff "$DIR/$f.html" "$a-back.html" | head -5)"; fi
done
for f in skill-plan-board skill-plan-slides miniplan-v1-sheet; do expect "$f on paper" 0 PASS "$TMP/rt-$f-paper.html"; done
out="$(node "$APPLY" neon "$ARC" "$TMP/neon.html" 2>&1)"; code=$?
if [ "$code" = 1 ] && grep -qF 'no theme "neon"' <<<"$out"; then ok "unknown theme refused"; else no "unknown theme refused" "$out"; fi

# apply-theme: usage, and pages it cannot change
out="$(node "$APPLY" 2>&1)"; code=$?
if [ "$code" = 2 ] && [ "$out" = "apply-theme: usage: node apply-theme.ts <arc|paper> <in.html> [out.html]" ]; then ok "apply-theme usage"; else no "apply-theme usage (exit $code)" "$out"; fi
out="$(node "$APPLY" arc "$TMP/nope.html" 2>&1)"; code=$?
if [ "$code" = 1 ] && [ "$out" = "apply-theme: cannot read $TMP/nope.html (ENOENT)" ]; then ok "apply-theme on a missing file"; else no "apply-theme on a missing file (exit $code)" "$out"; fi
sed 's|:root|.root|' "$ARC" > "$TMP/no-root.html"
out="$(node "$APPLY" arc "$TMP/no-root.html" 2>&1)"; code=$?
if [ "$code" = 1 ] && [ "$out" = "apply-theme: $TMP/no-root.html has no :root token block" ]; then ok "apply-theme needs a :root block"; else no "apply-theme needs a :root block (exit $code)" "$out"; fi
sed 's|</style>||' "$ARC" > "$TMP/no-close.html"
out="$(node "$APPLY" arc "$TMP/no-close.html" 2>&1)"; code=$?
if [ "$code" = 1 ] && [ "$out" = "apply-theme: $TMP/no-close.html has no </style>" ]; then ok "apply-theme needs a </style>"; else no "apply-theme needs a </style>" "$out"; fi
cp "$ARC" "$TMP/inplace.html"
out="$(node "$APPLY" paper "$TMP/inplace.html" 2>&1)"
if [ "$out" = "apply-theme: paper on $TMP/inplace.html" ] && grep -q 'theme: paper' "$TMP/inplace.html"; then ok "apply-theme rewrites in place"; else no "apply-theme rewrites in place" "$out"; fi
{ printf '\xef\xbb\xbf'; cat "$ARC"; } > "$TMP/bom.html"
node "$APPLY" paper "$TMP/bom.html" "$TMP/bom-out.html" >/dev/null
if [ "$(head -c 3 "$TMP/bom-out.html" | od -An -tx1 | tr -d ' ')" = efbbbf ]; then ok "apply-theme keeps a byte order mark"; else no "apply-theme keeps a byte order mark" "$(head -c 3 "$TMP/bom-out.html" | od -c)"; fi

# arc: its own tokens and rules, no font link, no radius beyond the theme's
expect arc-token 1 'token --hi is' "$(arc arc-token 's|--hi:light-dark\(#d1006b,#ff2e93\)|--hi:light-dark(#d1006b,#ff0000)|')"
expect arc-rules 1 'rules block is missing or changed' "$(arc arc-rules 's|border-radius:12px;background:var\(--surface\)|border-radius:4px;background:var(--surface)|')"
expect arc-font-link 1 'is not the font block of the arc theme' "$(arc arc-font-link 's|</head>|<link rel="preconnect" href="https://fonts.googleapis.com"></head>|')"
expect arc-own-radius 1 'the theme rules set every radius' "$(arc arc-own-radius 's|</style>|.x{border-radius:6px}</style>|')"
expect no-theme 1 'no /* theme: <name> */ comment' "$(arc no-theme 's|/\* theme: arc\..*?\*/||s')"
expect unknown-theme 1 'theme "neon" has no' "$(arc unknown-theme 's|theme: arc\.|theme: neon.|')"
# a page written before themes has only the look comment, and is paper
expect before-themes 0 PASS "$(broken before-themes 's|/\* theme: paper\.[^*]*\*/|/* look: arc-plan-design (look.md). */|')"

# Arc's values are arc-design's: tests/plan.test.ts

# Layout: the arc templates and examples fit 320, 390 and 728 px without overflowing a card or
# viewport, even with long filenames, long right-side labels and a wider fallback font.
HTML_DIR="$DIR/../arc-html-response"
LAYOUT="$HTML_DIR/scripts/check-layout.ts"
if [ -f "$LAYOUT" ]; then
  if [ ! -d "$HTML_DIR/node_modules/effect" ] && ! (cd "$HTML_DIR" && npm ci --no-audit --no-fund > /dev/null 2>&1); then
    if [ -n "${CI:-}" ]; then echo "FAIL cannot install the packages of $HTML_DIR"; exit 1; fi
    echo "SKIP plan layout checks (run npm install in $HTML_DIR)"; exit 0
  fi
  layout_ok() {
    local label="$1" file="$2" out code
    out="$(node "$LAYOUT" "$file" 2>&1)"; code=$?
    if [ "$code" -eq 3 ]; then
      if [ -n "${CI:-}" ]; then no "$label" "$out"; else echo "SKIP $label ($out)"; fi
    elif [ "$code" -eq 0 ]; then ok "$label"
    else no "$label" "$out"; fi
  }
  for f in "$DIR/examples/miniplan-v1-sheet.html" "$DIR/examples/skill-plan-board.html" "$DIR/examples/skill-plan-slides.html"; do
    layout_ok "layout $(basename "$f")" "$f"
  done
  # Worst-case stress copies of all three templates: long unbroken identifiers and file-list kickers.
  for t in sheet board slides; do
    perl -0pe 's/\{\{task\}\}/arc-system-architecture: long_unbroken_identifier.ts/g; s/<span class="kick">Next<\/span>/<span class="kick">layout.ts, legend.ts, normalize.ts<\/span>/g; s/\{\{dropped item\}\}/evals\/text-ablation\/old-experiment-files/g; s/\{\{dropped\}\}/evals\/text-ablation\/old-experiment-files/g; s/\{\{the plan file, issue or PRD\}\}/branch t3\/find-diagram-design-skill-mentions/g' "$DIR/$t.html" > "$TMP/stress-$t.html"
    layout_ok "layout worst-case $t" "$TMP/stress-$t.html"
    sed 's#</style>#body{letter-spacing:.2em}</style>#' "$TMP/stress-$t.html" > "$TMP/wide-$t.html"
    layout_ok "layout worst-case $t in a wider font" "$TMP/wide-$t.html"
  done
fi

echo "$pass passed, $fail failed"
[ "$fail" = 0 ]
