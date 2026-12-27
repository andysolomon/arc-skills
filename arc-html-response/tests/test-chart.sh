#!/usr/bin/env bash
# Puts arc-chart's charts, with worst-case data, into a page made from the template and the whole kit,
# and holds that page to every page check. arc-chart's own tests check the numbers.
# Installs both skills' packages when they are missing; without the network it skips, except in CI.
set -u
skill="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
chart="$skill/../arc-chart"
work="$(mktemp -d)"; trap 'rm -rf "${work:?}"' EXIT
pass=0; fail=0
ok() { echo "PASS $1"; pass=$((pass + 1)); }
no() { echo "FAIL $1"; shift; echo "$@" | sed 's/^/  /'; fail=$((fail + 1)); }

for dir in "$skill" "$chart"; do
  [ -d "$dir/node_modules" ] && continue
  if ! (cd "$dir" && npm ci --no-audit --no-fund > /dev/null 2>&1); then
    if [ -n "${CI:-}" ]; then echo "FAIL cannot install the packages of $dir"; exit 1; fi
    echo "SKIP page chart tests (run npm install in $dir)"; exit 0
  fi
done

long="Paramètres_de_confidentialité_Benachrichtigungseinstellungen"
cat > "$work/before-after.mmd" <<MMD
xychart
  %% @arc unit: event|events
  %% @arc focal: $long
  %% @arc note $long: $long
  %% @arc switch: Show after the $long migration
  title "Events by region"
  x-axis ["$long", "نور الهدى عبد الرحمن", zero]
  bar before [1284000, 1, 0]
  bar after [12, 1284000, 5]
MMD
cat > "$work/queue.mmd" <<MMD
xychart
  %% @arc unit: job|jobs
  title "Queue depth"
  y-axis "$long"
  x-axis [Mon, Tue, Wed, Thu, Fri, Sat, Sun]
  bar "$long" [3, 2, 4, 1284000, 5, 0, 1]
  line "last week" [1, 9, 4, 900000 "$long", 5, 0, 1]
MMD
printf 'pie showData\n  title Coverage\n  "covered" : 0\n  "%s" : 1284\n  "other" : 7\n' "$long" > "$work/share.mmd"
printf 'pie\n  %%%% @arc units\n  %%%% @arc tone: warn\n  title Migrated\n  "%s" : 99\n  "left" : 1\n' "$long" > "$work/units.mmd"
node --input-type=module -e '
import { readFileSync, writeFileSync } from "node:fs";
const kit = readFileSync(process.argv[1] + "/components.html", "utf8");
const css = kit.slice(kit.indexOf("/* component: "), kit.indexOf("</style>"));
const slots = ["before-after", "queue", "share", "units"].map((name) => `<section><h2>${name}</h2><!-- chart:${name} --></section>`).join("\n");
writeFileSync(process.argv[2], readFileSync(process.argv[1] + "/template.html", "utf8").replace("</style>", () => `${css}</style>`).replace(/<main>[\s\S]*<\/main>/, () => `<main><h1>Charts</h1>${slots}</main>`));
' "$skill" "$work/page.html"
draw() { node "$skill/scripts/figure.ts" "$work/page.html" --shots "$work/shots" --chart "$work/before-after.mmd" --chart "$work/queue.mmd" --chart "$work/share.mmd" --chart "$work/units.mmd" 2>&1; }

out="$(draw)"; code=$?
if [ "$code" -eq 0 ] && grep -q "^layout: ok" <<<"$out" && [ "$(grep -c 'class="arc-chart"' "$work/page.html")" -eq 4 ]; then ok "worst-case charts pass every page check"; else no "worst-case charts pass every page check" "$out"; fi
cp "$work/page.html" "$work/once.html"; draw > /dev/null
if cmp -s "$work/page.html" "$work/once.html"; then ok "drawing them again changes nothing"; else no "drawing them again changes nothing"; fi
node "$skill/scripts/apply-theme.mjs" paper "$work/page.html" > /dev/null
if out="$(node "$skill/scripts/check-layout.mjs" "$work/page.html" 2>&1)"; then ok "they pass in the paper theme"; else no "they pass in the paper theme" "$out"; fi
printf 'xychart\n  bar [1, none]\n' > "$work/queue.mmd"
out="$(draw)"; code=$?
if [ "$code" -eq 2 ] && grep -q 'arc-chart: Error at line 2, column 11: Expected a number' <<<"$out"; then ok "a bad source stops with the reason"; else no "a bad source stops with the reason" "exit $code: $out"; fi
echo "--- $pass passed, $fail failed"
[ "$fail" -eq 0 ]
