#!/usr/bin/env bash
# Adds the scene to an app built from arc-web-production's template: copies the overlay,
# installs the pinned packages and adds the npm scripts. Run it after `npm ci`.
#
#   bash scripts/apply-overlay.sh <app-dir>
#
# The pins and the scripts live here and nowhere else. SKILL.md's Pins section says why
# each version was chosen.
#
# src/entry.ts is the one template file the overlay replaces. The template bytes are
# recorded in overlay-base.sha256, so this does not look for a checkout of arc-web-production
# beside the skill. A file that still matches that fingerprint is replaced. A file the app
# has edited is left as it is, and the script says the two lines to add. Script steps are
# added to what is already in package.json, so an earlier level's tests and lints stay.
set -euo pipefail

SKILL_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
APP="${1:?usage: apply-overlay.sh <app-dir>}"
[ -f "$APP/package.json" ] || { echo "no package.json in $APP" >&2; exit 2; }

THREE=0.187.0
TYPES_THREE=0.187.0

BASE="$SKILL_DIR/overlay-base.sha256"
[ -f "$BASE" ] || { echo "missing $BASE" >&2; exit 2; }
base_sum="$(awk '$2 == "src/entry.ts" { print $1; exit }' "$BASE")"
[ -n "$base_sum" ] || { echo "$BASE has no src/entry.ts line" >&2; exit 2; }

entry="$APP/src/entry.ts"
overlay_entry="$SKILL_DIR/overlay/src/entry.ts"
copy_all() { cp -R "$SKILL_DIR/overlay/." "$APP/"; }
copy_rest() {
  (cd "$SKILL_DIR/overlay" && find . -type f ! -path ./src/entry.ts -print0 | while IFS= read -r -d '' f; do
    mkdir -p "$APP/$(dirname "$f")"
    cp "$f" "$APP/$f"
  done)
}

# Missing, already the overlay, or still the template: replace. Anything else was edited.
app_sum=""
if [ -f "$entry" ]; then app_sum="$(sha256sum "$entry" | awk '{ print $1 }')"; fi
if [ ! -f "$entry" ] || cmp -s "$entry" "$overlay_entry" || [ "$app_sum" = "$base_sum" ]; then
  copy_all
else
  copy_rest
  echo "kept your src/entry.ts. Make two edits in it: import the program from ./app.ts instead of ./main.ts, and add: import \"./scene/scene.css\""
fi

cd "$APP"
npm install --save-exact --no-audit --no-fund "three@$THREE"
npm install --save-exact --save-dev --no-audit --no-fund "@types/three@$TYPES_THREE"
# Add to the scripts instead of replacing them, so another level's checks stay.
node -e '
  const fs = require("node:fs")
  const pkg = JSON.parse(fs.readFileSync("package.json", "utf8"))
  if (!pkg.scripts) pkg.scripts = {}
  const add = (name, step) => {
    const current = pkg.scripts[name] || ""
    if (current.includes(step)) return
    pkg.scripts[name] = current === "" ? step : current + " && " + step
  }
  add("test", "node test/scene.test.ts")
  add("lint:styles", "node scripts/check-styles.mjs src/scene/scene.css")
  if (!pkg.scripts["lint:scene"]) pkg.scripts["lint:scene"] = "node scripts/check-scene.mjs"
  if (!pkg.scripts.check) pkg.scripts.check = "npm run typecheck && npm test && npm run lint:styles"
  add("check", "npm run lint:scene")
  if (!pkg.scripts["test:browser"]) pkg.scripts["test:browser"] = "node test/scene.browser.mjs"
  fs.writeFileSync("package.json", JSON.stringify(pkg, null, 2) + "\n")
'
echo "applied arc-3d: three $THREE, @types/three $TYPES_THREE, scripts test, lint:styles, lint:scene, check, test:browser"
