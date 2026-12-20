#!/usr/bin/env bash
# Proves level 3 and level 5 can share one app. Apply arc-interaction first, then arc-3d.
# The second overlay must keep the first's test and lint, and `npm run check` must run both.
# arc-3d leaves a changed src/entry.ts; this test makes the two edits the script prints.
# Needs the network (npm ci). On a small /tmp, set TMPDIR to a folder with room.
#
#   bash tests/test-combine.sh
#   KEEP=1 bash tests/test-combine.sh
set -euo pipefail

SKILL_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
REPO_DIR="$(cd "$SKILL_DIR/.." && pwd)"
WORK="$(mktemp -d)"
cleanup() {
  if [ "${KEEP:-}" = 1 ]; then echo "kept: $WORK"; else rm -rf "$WORK"; fi
}
trap cleanup EXIT

pass=0; fail=0
step() {
  local label="$1"; shift
  if "$@" >"$WORK/.step.log" 2>&1; then echo "PASS $label"; pass=$((pass + 1))
  else echo "FAIL $label"; tail -30 "$WORK/.step.log" | sed 's/^/  /'; fail=$((fail + 1)); fi
}

cp -R "$REPO_DIR/arc-web-production/template/." "$WORK/"
cd "$WORK"

step "npm ci (the template's lockfile)" npm ci --no-audit --no-fund
step "apply arc-interaction first" bash "$REPO_DIR/arc-interaction/scripts/apply-overlay.sh" "$WORK"
step "apply arc-3d second, keeping the edited entry" bash "$REPO_DIR/arc-3d/scripts/apply-overlay.sh" "$WORK"
cp "$WORK/.step.log" "$WORK/apply-3d.log"
step "the entry still has level 3's stylesheet and was not replaced wholesale" grep -q 'interaction.css' src/entry.ts
step "the entry still imports main.ts" grep -q 'from "./main.ts"' src/entry.ts
step "both levels are in the package scripts" node -e '
  const s = require("./package.json").scripts
  const need = [
    ["test", "node test/interaction.test.ts"],
    ["test", "node test/scene.test.ts"],
    ["lint:styles", "src/interaction.css"],
    ["lint:styles", "src/scene/scene.css"],
    ["check", "npm run lint:interaction"],
    ["check", "npm run lint:scene"],
  ]
  for (const [name, step] of need) {
    if (!s[name] || !s[name].includes(step)) { console.log(name + " is missing " + step + ": " + s[name]); process.exit(1) }
  }
'
# The two edits arc-3d prints. Level 3's import stays.
wire_entry() {
  grep -q 'kept your src/entry.ts' "$WORK/apply-3d.log"
  sed -i.bak 's|from "./main.ts"|from "./app.ts"|' src/entry.ts
  if ! grep -q 'scene/scene.css' src/entry.ts; then
    sed -i.bak '/from "\.\/app.ts"/a\
import "./scene/scene.css"
' src/entry.ts
  fi
  rm -f src/entry.ts.bak
  grep -q 'interaction.css' src/entry.ts
  grep -q 'from "./app.ts"' src/entry.ts
  grep -q 'scene/scene.css' src/entry.ts
}
step "wire entry.ts the way arc-3d describes, keeping interaction.css" wire_entry

step "npm run check runs both levels' tests and lints" npm run check

echo "--- $pass passed, $fail failed"
[ "$fail" -eq 0 ]
