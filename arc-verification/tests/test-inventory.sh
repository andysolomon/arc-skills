#!/usr/bin/env bash
# Installs the skill's pinned packages when they are missing, typechecks inventory.ts, then checks it
# on small repos, and that the techniques file has the whole chart. Needs git and Node 24.2 or newer.
# Without the network it skips, except in CI.
#
#   bash tests/test-inventory.sh
set -uo pipefail

SKILL_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
if [ ! -d "$SKILL_DIR/node_modules" ] && ! (cd "$SKILL_DIR" && npm ci --no-audit --no-fund > /dev/null 2>&1); then
  if [ -n "${CI:-}" ]; then echo "FAIL cannot install arc-verification packages"; exit 1; fi
  echo "SKIP inventory tests (run npm install in arc-verification)"; exit 0
fi
(cd "$SKILL_DIR" && npm run --silent typecheck) || { echo "FAIL typecheck"; exit 1; }
WORK="$(mktemp -d)"; trap 'rm -rf "${WORK:?}"' EXIT
pass=0; fail=0; n=0
ok() { echo "PASS $1"; pass=$((pass + 1)); }
no() { echo "FAIL $1"; sed 's/^/  /' "$WORK/.out"; fail=$((fail + 1)); }
repo() { n=$((n + 1)); mkdir -p "$WORK/r$n/.github/workflows"; cd "$WORK/r$n" || exit 1; git init -q; }
row() { # row <label> <state> <technique> <text in the evidence>
  node "$SKILL_DIR/scripts/inventory.ts" . > "$WORK/.out" 2>&1
  if grep -E "^  $2 +$3 " "$WORK/.out" | grep -qF -- "$4"; then ok "$1"; else echo "wanted: $2 $3 $4" >> "$WORK/.out"; no "$1"; fi
}

repo
cat > package.json <<'JSON'
{ "scripts": { "test": "vitest run", "check": "npm run lint && npm run types", "lint": "eslint .", "types": "tsc", "mutate": "stryker run", "ui": "playwright test" },
  "devDependencies": { "vitest": "1", "fast-check": "3", "@stryker-mutator/core": "8", "@sentry/browser": "8", "eslint": "9" } }
JSON
printf 'jobs:\n  a:\n    steps:\n      - run: npm test\n      - run: npm run check\n      - run: bash ci/load.sh\n      # - run: npx playwright test\n' > .github/workflows/ci.yml
mkdir -p ci model .agents/skills/formal-x/claims/a .agents/skills/other/smoke .claude/skills; echo 'k6 run x.js' > ci/load.sh; touch model/Lock.tla .agents/skills/formal-x/claims/a/claim.json .agents/skills/other/smoke/smoke.sh threat-model.md canary-notes.md
row "a script that CI runs" "in CI" "Unit tests" "package.json (test): vitest"
row "a script that a script runs" "in CI" "Lint tests" "package.json (lint): eslint"
row "two deep" "in CI" "Static analysis" "package.json (types): tsc"
row "a shell file that CI calls" "in CI" "Load tests" "ci/load.sh: k6 run"
row "a dependency nothing runs" "present" "Property based tests" "package.json: fast-check"
row "a script CI does not run" "present" "Mutation tests" "stryker"
row "a step that is commented out is not in CI" "present" "UI/UX tests" "package.json (ui): playwright test"
row "a model in the repo" "present" "Formal verification" ".agents/skills/formal-x/claims"
row "exception tracking" "present" "Exception tracking" "@sentry/"
row "a threat model is a document" "present" "Threat modeling" "threat-model.md"
row "other documents show nothing" "not found" "Canarying" ""
row "an installed skill's files are not the repo's" "not found" "Smoke tests" ""
row "what no tool can see" "not found" "Usability tests" ""
git status --porcelain > "$WORK/.out"; if grep -q '^ M' "$WORK/.out"; then no "it wrote nothing"; else ok "it wrote nothing"; fi

repo; row "an empty repo" "not found" "Unit tests" ""
grep -qF "CI: no CI file found" "$WORK/.out" && ok "with no CI says so" || no "with no CI says so"
repo; printf '[project]\ndependencies = ["pytest", "hypothesis"]\n# mutmut\n' > pyproject.toml; printf 'test:\n\tpytest -q\n' > Makefile; printf 'jobs:\n  a:\n    steps:\n      - run: make test\n' > .github/workflows/ci.yml
row "Python, through make" "in CI" "Unit tests" "Makefile: pytest"
row "Python dependencies" "present" "Property based tests" "hypothesis"
row "a commented dependency is not one" "not found" "Mutation tests" ""
repo; printf '{ not json' > package.json; row "a broken manifest is no crash" "not found" "Unit tests" ""
code() { "${@:3}" > "$WORK/.out" 2>&1; [ $? = "$2" ] && ok "$1" || no "$1"; }
code "no such folder" 2 node "$SKILL_DIR/scripts/inventory.ts" /nope
code "an unknown option" 2 node "$SKILL_DIR/scripts/inventory.ts" --fix
mkdir "$WORK/plain"; code "not a git repository" 2 env GIT_CEILING_DIRECTORIES="$WORK" node "$SKILL_DIR/scripts/inventory.ts" "$WORK/plain"
node "$SKILL_DIR/scripts/inventory.ts" . --json > "$WORK/j.json"; code "--json is JSON with every row" 0 node -e 'process.exit(JSON.parse(require("fs").readFileSync(process.argv[1])).rows.length === 41 ? 0 : 1)' "$WORK/j.json"

count() { awk -v s="## $1" '$0==s{on=1;next} /^## /{on=0} on&&/^- \*\*/{c++} END{print c+0}' "$SKILL_DIR/references/techniques.md"; }
for want in "Pre-production:20" "Deploy:6" "Release:5" "Post release:11"; do
  got=$(count "${want%%:*}"); echo "$got" > "$WORK/.out"; [ "$got" = "${want##*:}" ] && ok "the chart's ${want%%:*} techniques are all there" || no "the chart's ${want%%:*} techniques: $got"
done
node "$SKILL_DIR/scripts/inventory.ts" . --json | node -e '
  const rows = JSON.parse(require("fs").readFileSync(0)).rows.map((r) => r.technique);
  const doc = require("fs").readFileSync(process.argv[1], "utf8");
  const missing = rows.filter((t) => !doc.includes(`- **${t}**`)); if (missing.length) { console.log(missing); process.exit(1); }' "$SKILL_DIR/references/techniques.md" > "$WORK/.out" 2>&1 && ok "each row of the inventory is explained" || no "each row of the inventory is explained"

echo "--- $pass passed, $fail failed"
[ "$fail" = 0 ]
