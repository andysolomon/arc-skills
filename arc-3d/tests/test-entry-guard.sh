#!/usr/bin/env bash
# The apply script must not overwrite an edited src/entry.ts when arc-web-production is
# not installed beside the skill. It decides from overlay-base.sha256, not from that
# sibling. A file that still matches the fingerprint is replaced. Script steps are added,
# so a level-3 test command already in package.json stays.
#
#   bash tests/test-entry-guard.sh
set -euo pipefail

SKILL_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
REPO_DIR="$(cd "$SKILL_DIR/.." && pwd)"
WORK="$(mktemp -d)"
trap 'rm -rf "$WORK"' EXIT

pass=0; fail=0
ok() { echo "PASS $1"; pass=$((pass + 1)); }
bad() { echo "FAIL $1"; [ -n "${2:-}" ] && printf '%s\n' "$2" | head -20 | sed 's/^/  /'; fail=$((fail + 1)); }

# The recorded fingerprint is the template's entry.ts in this repo.
if (cd "$REPO_DIR/arc-web-production/template" && sha256sum -c "$SKILL_DIR/overlay-base.sha256" >"$WORK/sha.log" 2>&1); then
  ok "overlay-base.sha256 matches the template's src/entry.ts"
else
  bad "overlay-base.sha256 matches the template's src/entry.ts" "$(cat "$WORK/sha.log")"
fi

# A copy of the skill whose parent is not the repo, so ../arc-web-production does not exist.
lone="$WORK/lone/arc-3d"
mkdir -p "$lone"
cp -R "$SKILL_DIR/scripts" "$SKILL_DIR/overlay" "$SKILL_DIR/overlay-base.sha256" "$lone/"
if [ -e "$WORK/lone/arc-web-production" ]; then bad "the isolated skill has no sibling template"; exit 1; fi

# npm install is not what this test is proving. The real node still edits package.json.
mkdir -p "$WORK/bin"
cat > "$WORK/bin/npm" << 'EOF'
#!/bin/sh
exit 0
EOF
chmod +x "$WORK/bin/npm"
export PATH="$WORK/bin:$PATH"

scripts='{
  "name": "foldkit-app",
  "scripts": {
    "test": "node test/app.test.ts && node test/commands.test.ts && node test/interaction.test.ts",
    "lint:styles": "node scripts/check-styles.mjs && node scripts/check-styles.mjs src/interaction.css",
    "lint:interaction": "node scripts/check-interaction.mjs",
    "check": "npm run typecheck && npm test && npm run lint:styles && npm run lint:interaction"
  }
}'

edited="$WORK/edited"
mkdir -p "$edited/src"
printf '%s\n' "$scripts" > "$edited/package.json"
cat > "$edited/src/entry.ts" << 'EOF'
// user edit: boot the admin shell, not the template
import { init, Model, subscriptions, update, view } from "./admin.ts"
EOF
before="$(cat "$edited/src/entry.ts")"
out="$(bash "$lone/scripts/apply-overlay.sh" "$edited" 2>&1)" || { bad "apply on an edited entry exits 0" "$out"; }
if [ "$(cat "$edited/src/entry.ts")" = "$before" ]; then ok "an edited entry.ts is not overwritten when the sibling template is absent"
else bad "an edited entry.ts is not overwritten when the sibling template is absent" "$(cat "$edited/src/entry.ts")"; fi
if grep -q 'kept your src/entry.ts' <<<"$out"; then ok "the script says the entry was kept"
else bad "the script says the entry was kept" "$out"; fi
if grep -q 'node test/interaction.test.ts' "$edited/package.json" && grep -q 'node test/scene.test.ts' "$edited/package.json" \
  && grep -q 'src/interaction.css' "$edited/package.json" && grep -q 'src/scene/scene.css' "$edited/package.json" \
  && grep -q 'lint:interaction' "$edited/package.json" && grep -q 'lint:scene' "$edited/package.json"; then
  ok "level 3 script steps stay when level 5 is applied"
else
  bad "level 3 script steps stay when level 5 is applied" "$(cat "$edited/package.json")"
fi

fresh="$WORK/fresh"
mkdir -p "$fresh/src"
printf '%s\n' '{"name":"foldkit-app","scripts":{"test":"node test/app.test.ts && node test/commands.test.ts","lint:styles":"node scripts/check-styles.mjs","check":"npm run typecheck && npm test && npm run lint:styles"}}' > "$fresh/package.json"
cp "$REPO_DIR/arc-web-production/template/src/entry.ts" "$fresh/src/entry.ts"
out="$(bash "$lone/scripts/apply-overlay.sh" "$fresh" 2>&1)" || { bad "apply on the template entry exits 0" "$out"; }
if grep -q 'from "./app.ts"' "$fresh/src/entry.ts" && grep -q 'scene/scene.css' "$fresh/src/entry.ts"; then
  ok "a template entry.ts is replaced when the sibling template is absent"
else
  bad "a template entry.ts is replaced when the sibling template is absent" "$(cat "$fresh/src/entry.ts")"
fi
if grep -q 'kept your src/entry.ts' <<<"$out"; then bad "a template entry was reported as kept" "$out"
else ok "a template entry is not reported as kept"; fi

echo "--- $pass passed, $fail failed"
[ "$fail" -eq 0 ]
