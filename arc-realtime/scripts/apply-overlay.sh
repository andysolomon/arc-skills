#!/usr/bin/env bash
# Adds the arc-realtime overlay to an app made from arc-web-production's template: copies
# overlay/, installs the two pinned packages the mock needs, and adds the realtime test and
# stylesheet to the package scripts.
#
#   bash scripts/apply-overlay.sh <app-dir>
#
# The overlay replaces eight template files (overlay-base.sha256 lists them). If the app has
# changed any of them, this stops before it writes anything and lists them: merge those by
# hand instead. Every addition in an overlay file is marked with a comment that starts
# "arc-realtime".
#
# The checks are TypeScript on Effect, which runs on @effect/platform-node. An app made from an
# older template lacks it: this installs the release that matches the app's effect, lints with the
# scripts/check-styles.mjs the app has, and moves the steps an older overlay wrote to the .ts files
# (removing an old .mjs file only when it is byte for byte what that overlay shipped).
set -euo pipefail

SKILL_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
APP="${1:?usage: apply-overlay.sh <app-dir>}"
WS=8.23.0         # the mock's WebSocket server; see SKILL.md, Pins
WS_TYPES=8.18.2

[ -f "$APP/package.json" ] && [ -f "$APP/src/main.ts" ] || { echo "$APP is not an app made from arc-web-production's template"; exit 1; }

# Refuse to overwrite a template file the app has changed. A file that already is the
# overlay's copy is fine, so applying twice is safe.
changed=()
while read -r sum file; do
  [ -f "$APP/$file" ] || continue
  [ "$(sha256sum "$APP/$file" | cut -d' ' -f1)" = "$sum" ] || cmp -s "$APP/$file" "$SKILL_DIR/overlay/$file" || changed+=("$file")
done < "$SKILL_DIR/overlay-base.sha256"
if [ "${#changed[@]}" -gt 0 ]; then
  echo "These files differ from the template the overlay was built on, so they were not replaced:"
  printf '  %s\n' "${changed[@]}"
  echo "Nothing was written. Copy the overlay's new files, then merge the marked additions"
  echo "(grep -n arc-realtime $SKILL_DIR/overlay/<file>) into each file above by hand."
  exit 1
fi

cp -R "$SKILL_DIR/overlay/." "$APP/"
cd "$APP"
npm install --save-exact --save-dev --no-audit --no-fund "ws@$WS" "@types/ws@$WS_TYPES"
# The TypeScript checks run on Effect's Node platform, which an app made from an older template
# lacks. Add the release that matches the app's effect.
if ! node -e 'const p = require("./package.json"); process.exit((p.devDependencies || {})["@effect/platform-node"] || (p.dependencies || {})["@effect/platform-node"] ? 0 : 1)'; then
  effect="$(node -p 'JSON.parse(require("fs").readFileSync("node_modules/effect/package.json", "utf8")).version' 2>/dev/null || true)"
  if [ -n "$effect" ]; then npm install --save-dev --save-prefix='~' --no-audit --no-fund "@effect/platform-node@$effect"
  else echo "effect is not installed in $APP: run npm ci, then apply this overlay again, so @effect/platform-node can match it" >&2; fi
fi
# Add to the scripts instead of replacing them, so another level's additions stay.
node -e '
  const fs = require("node:fs")
  const crypto = require("node:crypto")
  const pkg = JSON.parse(fs.readFileSync("package.json", "utf8"))
  const add = (name, step, key = step) => { if (!pkg.scripts[name].includes(key)) pkg.scripts[name] += " && " + step }
  // An app made from an older template has scripts/check-styles.mjs, not .ts: lint with the one it has.
  const styles = fs.existsSync("scripts/check-styles.ts") ? "ts" : "mjs"
  add("test", "node test/realtime.test.ts")
  add("lint:styles", "node scripts/check-styles." + styles + " src/realtime.css", "src/realtime.css")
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
echo "arc-realtime overlay applied to $APP. Next: npm run check"
