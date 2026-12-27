#!/usr/bin/env bash
# Adds the scene to an app built from arc-web-production's template: copies the overlay,
# installs the pinned packages and adds the npm scripts. Run it after `npm ci`.
#
#   bash scripts/apply-overlay.sh <app-dir>
#
# The pins and the scripts live here and nowhere else. SKILL.md's Pins section says why
# each version was chosen.
#
# The checks are TypeScript on Effect, which runs on @effect/platform-node. An app made from an
# older template lacks it: this installs the release that matches the app's effect, lints with the
# scripts/check-styles.mjs the app has, and moves the steps an older overlay wrote to the .ts files
# (removing an old .mjs file only when it is byte for byte what that overlay shipped).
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
# The TypeScript checks run on Effect's Node platform, which an app made from an older template
# lacks. Add the release that matches the app's effect.
if ! node -e 'const p = require("./package.json"); process.exit((p.devDependencies || {})["@effect/platform-node"] || (p.dependencies || {})["@effect/platform-node"] ? 0 : 1)'; then
  effect="$(node -p 'JSON.parse(require("fs").readFileSync("node_modules/effect/package.json", "utf8")).version' 2>/dev/null || true)"
  if [ -n "$effect" ]; then npm install --save-dev --save-prefix='~' --no-audit --no-fund "@effect/platform-node@$effect"
  else echo "effect is not installed in $APP: run npm ci, then apply this overlay again, so @effect/platform-node can match it" >&2; fi
fi
# Add to the scripts instead of replacing them, so another level's checks stay.
node -e '
  const fs = require("node:fs")
  const crypto = require("node:crypto")
  const pkg = JSON.parse(fs.readFileSync("package.json", "utf8"))
  if (!pkg.scripts) pkg.scripts = {}
  const add = (name, step, key = step) => {
    const current = pkg.scripts[name] || ""
    if (current.includes(key)) return
    pkg.scripts[name] = current === "" ? step : current + " && " + step
  }
  // Set a script that is not there yet, or move one that still holds the .mjs value the old overlay wrote.
  const set = (name, old, step) => { if (!pkg.scripts[name] || pkg.scripts[name] === old) pkg.scripts[name] = step }
  // An app made from an older template has scripts/check-styles.mjs, not .ts: lint with the one it has.
  const styles = fs.existsSync("scripts/check-styles.ts") ? "ts" : "mjs"
  add("test", "node test/scene.test.ts")
  add("lint:styles", "node scripts/check-styles." + styles + " src/scene/scene.css", "src/scene/scene.css")
  set("lint:scene", "node scripts/check-scene.mjs", "node scripts/check-scene.ts")
  if (!pkg.scripts.check) pkg.scripts.check = "npm run typecheck && npm test && npm run lint:styles"
  add("check", "npm run lint:scene")
  set("test:browser", "node test/scene.browser.mjs", "node test/scene.browser.ts")
  // An old overlay put .mjs files here. Remove one only if it is exactly what that overlay shipped
  // and no script runs it; otherwise leave it and say so. The .ts file is the current one.
  for (const line of fs.readFileSync(process.argv[1], "utf8").split("\n")) {
    const [sum, file] = line.split(/\s+/)
    if (!file || !fs.existsSync(file)) continue
    const same = crypto.createHash("sha256").update(fs.readFileSync(file)).digest("hex") === sum
    if (same && !Object.values(pkg.scripts).some((step) => step.includes(file))) { fs.unlinkSync(file); console.log("removed " + file + ", replaced by the .ts file") }
    else console.log("left " + file + (same ? ": a script still runs it" : ": it differs from the one this overlay shipped") + ". The .ts file beside it is the current one")
  }
  fs.writeFileSync("package.json", JSON.stringify(pkg, null, 2) + "\n")
' "$SKILL_DIR/overlay-replaced.sha256"
echo "applied arc-3d: three $THREE, @types/three $TYPES_THREE, scripts test, lint:styles, lint:scene, check, test:browser"
