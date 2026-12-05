#!/usr/bin/env bash
# Tests scripts/lint.mjs: the examples pass, the templates fail only on their
# placeholders, and each broken copy of an example fails for its own reason.
#
#   bash arc-plan-design/tests/test-lint.sh
set -uo pipefail

DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
LINT="$DIR/scripts/lint.mjs"
TMP="$(mktemp -d)"; trap 'rm -rf "$TMP"' EXIT
pass=0; fail=0
ok() { echo "PASS $1"; pass=$((pass + 1)); }
no() { echo "FAIL $1"; echo "$2" | sed 's/^/  /'; fail=$((fail + 1)); }

# expect <name> <exit code> <text the output must contain> <file>
expect() {
  local out code
  out="$(node "$LINT" "$4" 2>&1)"; code=$?
  if [ "$code" = "$2" ] && grep -qF -- "$3" <<<"$out"; then ok "$1"; else no "$1 (exit $code, wanted $2 and \"$3\")" "$out"; fi
}

# broken <name> <perl substitution> : a copy of the sheet example with one change
BASE="$DIR/examples/skill-plan-sheet.html"
broken() { perl -0pe "$2" "$BASE" > "$TMP/$1.html"; echo "$TMP/$1.html"; }
# slide <name> <perl substitution> : the same, from the slides example
SLIDES="$DIR/examples/skill-plan-slides.html"
slide() { perl -0pe "$2" "$SLIDES" > "$TMP/$1.html"; echo "$TMP/$1.html"; }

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
expect no-plan 0 'WARN' "$(broken no-plan 's|<!-- figure-plan.*?-->||s')"

# slides: light-dark() tokens, the one switch, one shadow per slide, links that land
expect slide-dark-token 1 'token --paper is' "$(slide slide-dark-token 's|--paper:light-dark\(#F6F5F0,#141412\);|--paper:light-dark(#F6F5F0,#000000);|')"
expect slide-no-blue 1 'token --blue is missing' "$(slide slide-no-blue 's|--blue:light-dark\([^)]*\);||')"
expect slide-input 1 'the only input' "$(slide slide-input 's|</aside>|<input type="text" id="q"></aside>|')"
expect slide-two-lifts 1 'slide 2 has 2 shadowed boxes' "$(slide slide-two-lifts 's|<div class="box enter"><p class="kick">6 · next|<div class="box lift"><p class="kick">6 · next|')"
expect slide-dead-link 1 'link to #s8' "$(slide slide-dead-link 's|<section class="slide" id="s8">|<section class="slide" id="s9">|')"
expect slide-snap 1 'scroll snapping' "$(slide slide-snap 's|</style>|html{scroll-snap-type:y mandatory}</style>|')"
expect sheet-light-dark 1 'light only' "$(broken sheet-light-dark 's|--ink:#121211;|--ink:light-dark(#121211,#ECEAE3);|')"
expect sheet-input 1 'the only input' "$(broken sheet-input 's|</main>|<input type="checkbox" id="flip"></main>|')"

echo "$pass passed, $fail failed"
[ "$fail" = 0 ]
