#!/usr/bin/env bash
# Checks map.mjs: the example map passes against the current arc-web-production template, each
# kind of damage to a map is caught, and a run's results cannot be claimed without evidence.
# Needs git and Node. No network, no browser.
#
#   bash tests/test-map.sh
set -uo pipefail

SKILL_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
TEMPLATE="$SKILL_DIR/../arc-web-production/template"
WORK="$(mktemp -d)"; trap 'rm -rf "${WORK:?}"' EXIT
# Edits are perl -pi, not sed -i: BSD sed on macOS reads -i, \n in a replacement and 0,/re/ unlike GNU sed.
pass=0; fail=0; n=0
ok() { echo "PASS $1"; pass=$((pass + 1)); }
no() { echo "FAIL $1"; sed 's/^/  /' "$WORK/.out"; fail=$((fail + 1)); }
expect() { # expect <label> <exit code> <text in the output> <command...>
  local label="$1" code="$2" text="$3"; shift 3
  "$@" > "$WORK/.out" 2>&1; local got=$?
  if [ "$got" = "$code" ] && { [ -z "$text" ] || grep -qF -- "$text" "$WORK/.out"; }; then ok "$label"; else echo "exit $got, wanted $code and: $text" >> "$WORK/.out"; no "$label"; fi
}

# A fresh copy of the template with the example installed as its verify skill.
fresh() {
  n=$((n + 1)); mkdir -p "$WORK/app$n"; cd "$WORK/app$n" || exit 1
  (cd "$TEMPLATE" && tar --exclude=./node_modules --exclude=./dist -cf - .) | tar -xf -
  V=.agents/skills/verify-notes; mkdir -p "$V" .claude/skills; export V
  cp -R "$SKILL_DIR/example/features" "$SKILL_DIR/example/scripts" "$V/"; cp "$SKILL_DIR/example/SKILL.example.md" "$V/SKILL.md"; cp "$SKILL_DIR"/assets/* "$V/scripts/"
  ln -s ../../.agents/skills/verify-notes .claude/skills/verify-notes
  git init -q; git config user.name t; git config user.email t@example.invalid; git add -A; git commit -qm base
  M="node $V/scripts/map.mjs"
}
export F=.agents/skills/verify-notes/features

fresh
expect "the example map passes on the current template" 0 "PASS 4 features" $M check
expect "it works through the .claude link" 0 "PASS 4 features" node .claude/skills/verify-notes/scripts/map.mjs check
expect "tree shows feature, entry point, proof" 0 "refuse-blank: Add stays disabled" $M tree

broken() { # broken <label> <text> <command that damages the map or app>
  fresh; bash -c "$3" > "$WORK/.out" 2>&1 || { no "$1 (the damage itself failed)"; return; }
  expect "$1" 1 "$2" $M check
}
broken "a new control in the app is an unmapped surface" "unmapped surface: button Delete" "perl -pi -e 's/^export const view/const del = (h) => h.button([h.Type(\"button\")], [\"Delete\"])\nexport const view/' src/main.ts"
broken "a removed API method is a dead surface" "dead surface: api GET /api/notes" "perl -ni -e 'print unless /request.method === \"GET\"/' cloudflare/worker.ts"
broken "a sub-feature with no path" 'sub-feature `later` has no path' "perl -pi -e 's/^## How/- \`later\` does something.\n\n## How/' $F/add-note.md"
broken "an entry point with no path" 'entry point `menu` has no path' "perl -pi -e 's/^## Driving/- \`menu\` Choose it in the menu. Surface: \`button Add\`.\n\n## Driving/' $F/add-note.md"
broken "an entry point with no surface" 'entry point `get` needs "Surface:' "perl -pi -e 's/ Surface: \`api GET [^\`]*\`\.//' $F/notes-api.md"
broken "a path with no proof" 'notes-api/list@get: no "Proof:"' "perl -pi -e 's/ Proof:.*// if /list via get/' $F/notes-api.md"
broken "a path with no action" "notes-api/list@get: no command before" "perl -pi -e 's/ Run .*Proof:/ Proof:/ if /list via get/' $F/notes-api.md"
broken "a path with no check" "notes-api/list@get: no command after" "perl -pi -e 's/(Proof: [^.]*\.).*/\$1/ if /list via get/' $F/notes-api.md"
broken "a check that checks nothing" "app open checks nothing" "perl -pi -e 's/(Proof: [^.]*\.).*/\$1 Run \`app open\`./ if /list via get/' $F/notes-api.md"
broken "a path that explores" "app explore is for looking into something" "perl -pi -e 's/Run \`app http GET/Run \`app explore requests\`. Run \`app http GET/ if /list via get/' $F/notes-api.md"
broken "a path that says how it is watched" "is not part of it" "perl -0pi -e 's/Run \`app open\`/Run \`app start --headed\`. Run \`app open\`/' $F/add-note.md"
broken "a path that only checks for no errors" "every check is for something that is not there" "perl -pi -e 's/(Proof: [^.]*\.).*/\$1 Run \`app errors\`./ if /list via get/' $F/notes-api.md"
broken "a command that is not the skill's own" '"curl" is not an executable in scripts/' "perl -pi -e 's/Run \`app http GET/Run \`curl http GET/ if /list via get/' $F/notes-api.md"
broken "a command with unbalanced quotes" "unbalanced quotes" "perl -pi -e 's/--json .\[/--json \"[/ if /list via get/' $F/notes-api.md"
broken "a path that only checks for absence" "every check is for something that is not there" "perl -pi -e 's/(Proof: [^.]*\.).*/\$1 Run \`app expect --role alert --count 0\`./ if /list via get/' $F/notes-api.md"
broken "a wildcard left out for good" 'a "Not mapped" name with *' "echo '- \`script *\` because reasons' >> $F/README.md"
broken "a wildcard that matches nothing" "dead \"Not mapped\" line: menu *" "echo '- \`menu *\` because not yet mapped' >> $F/README.md"
broken "a path to an unknown entry point" 'no entry point `put`' "perl -pi -e 's/list via get/list via put/' $F/notes-api.md"
broken "a missing section" "the H2 sections must be" "perl -pi -e 's/^## Gotchas/## Notes/' $F/notes-api.md"
broken "unfinished text" "unfinished text: TODO" "echo '- TODO' >> $F/notes-api.md"
broken "a stale chart and index" "the generated block is out of date" "perl -pi -e 's/^# Notes API/# The API/' $F/notes-api.md"
broken "a feature file nobody indexed" "the generated block is out of date" "sed 's/^# .*/# Copy/' $F/notes-api.md > $F/copy.md"
broken "not mapped without a reason" 'a "Not mapped" line must read' "perl -pi -e 's/ because it is a maintainer.*//' $F/README.md"
broken "mapped and not mapped at once" "is both mapped by" "echo '- \`page /\` because reasons' >> $F/README.md"
broken "an inventory that prints nothing" "the inventory printed nothing" "printf '#!/bin/sh\n' > $V/scripts/inventory"
broken "an inventory that fails" "the inventory exited 3" "printf '#!/bin/sh\necho page /\nexit 3\n' > $V/scripts/inventory"
broken "a missing README" "features/README.md is missing" "mv $F/README.md $F/README.old"
broken "a missing inventory" "inventory is missing" "mv $V/scripts/inventory $V/scripts/old"
fresh; perl -pi -e 's/because it is a maintainer/because not yet mapped: it is a maintainer/' $F/README.md
expect "a gap left for later is announced" 0 "INCOMPLETE 1 not yet mapped: script static" $M check
fresh; perl -pi -e 's/^- `script static`.*/- `script *` because not yet mapped./' $F/README.md
expect "a wildcard stands for many not yet mapped" 0 "INCOMPLETE 1 not yet mapped: script static" $M check
fresh; perl -pi -e 's/Surface: `api GET \/api\/notes`/Surface: `api GET \/api\/notes`, `page \/`, `status`/' $F/notes-api.md
expect "an entry point that claims much and drives little is named" 0 "THIN notes-api: \`get\` claims 3 surfaces with 1 path" $M check
fresh; perl -pi -e 's/^# Notes API/# The API/' $F/notes-api.md; $M sync > /dev/null
expect "sync brings the index up to date" 0 "PASS" $M check
expect "sync keeps the rest of the README" 0 "script static" cat $F/README.md

fresh; RUN="$($M start)"; P=notes-api/list@get
expect "the evidence folder is ignored by git" 1 "" bash -c 'git status --porcelain | grep .'
mkdir -p "$RUN/$P"; echo "GET 200" > "$RUN/$P/transcript.txt"; : > "$RUN/empty.txt"; echo outside > "$WORK/outside.txt"
echo old > "$RUN/old.txt"; touch -t 202001010000 "$RUN/old.txt"
expect "PASS needs evidence" 2 "PASS needs --evidence" $M record "$RUN" $P PASS
expect "evidence must exist" 2 "no such evidence" $M record "$RUN" $P PASS --evidence nope.txt
expect "evidence must not be empty" 2 "something in it" $M record "$RUN" $P PASS --evidence "$RUN/empty.txt"
expect "evidence must be in the run" 2 "inside the run folder" $M record "$RUN" $P PASS --evidence "$WORK/outside.txt"
expect "evidence must be from this run" 2 "older than the run" $M record "$RUN" $P PASS --evidence "$RUN/old.txt"
expect "NOT_RUN needs a reason" 2 "NOT_RUN needs --note" $M record "$RUN" $P NOT_RUN
expect "an unknown path is refused" 2 "no path" $M record "$RUN" notes-api/list@put PASS --evidence "$RUN/$P/transcript.txt"
expect "a good result is recorded" 0 "PASS $P" $M record "$RUN" $P PASS --evidence "$RUN/$P/transcript.txt"
expect "one capture cannot prove two paths" 2 "already proves $P" $M record "$RUN" notes-api/store@post PASS --evidence "$RUN/$P/transcript.txt"
expect "paths nobody ran are NOT_RUN" 1 "NOT_RUN notes-api/store@post  no result recorded" $M report "$RUN"
expect "another feature's paths are out of scope" 1 "--- 1 passed, 0 failed, 3 not run; notes-api" $M report "$RUN" notes-api
expect "an unknown feature is refused" 2 'no feature "nope"' $M report "$RUN" nope
for p in $($M paths notes-api | grep -v '@get'); do mkdir -p "$RUN/$p"; echo "seen $p" > "$RUN/$p/t.txt"; $M record "$RUN" "$p" PASS --evidence "$RUN/$p/t.txt" > /dev/null; done
expect "report passes when the whole scope passed" 0 "--- 4 passed, 0 failed, 0 not run" $M report "$RUN" notes-api
echo "- A new trap." >> $F/notes-api.md
expect "editing the map keeps the results" 0 "--- 4 passed" $M report "$RUN" notes-api
echo "// edit" >> src/main.ts
expect "editing the app undoes them" 1 "passed before the app or the drive changed" $M report "$RUN" notes-api
git checkout -q src/main.ts; echo new > src/new.ts; git add -A; git commit -qm more
expect "a new committed file undoes them" 1 "passed before the app or the drive changed" $M report "$RUN" notes-api
git rm -q src/new.ts; git commit -qm less
expect "the same files on another commit keep them" 0 "--- 4 passed" $M report "$RUN" notes-api
expect "reading results leaves the git index alone" 1 "" bash -c 'git diff --cached --name-only | grep .'
cp $V/scripts/app.config.mjs "$WORK/app.config.mjs"; echo "// edit" >> $V/scripts/app.config.mjs
expect "editing the drive undoes them" 1 "passed before the app or the drive changed" $M report "$RUN" notes-api
cp "$WORK/app.config.mjs" $V/scripts/app.config.mjs; cp $F/notes-api.md "$WORK/notes-api.md"; perl -pi -e 's/Proof: 200/Proof: 201/ if /list via get/' $F/notes-api.md
expect "rewriting a path undoes its pass only" 1 "--- 3 passed, 0 failed, 1 not run" $M report "$RUN" notes-api
cp "$WORK/notes-api.md" $F/notes-api.md
echo unreadable > locked; chmod 000 locked
if [ ! -r locked ]; then expect "an app that cannot be hashed gets no passes" 2 "cannot hash the app" $M report "$RUN" notes-api; fi
chmod 600 locked; mv locked "$WORK/"
cp "$RUN/$P/transcript.txt" "$WORK/t.txt"; echo more >> "$RUN/$P/transcript.txt"
expect "evidence edited later undoes its pass" 1 "evidence changed after it was recorded" $M report "$RUN" notes-api
cp "$WORK/t.txt" "$RUN/$P/transcript.txt"
expect "all of them pass again when put back" 0 "--- 4 passed" $M report "$RUN" notes-api
mkdir -p "$RUN/copy"; cp "$RUN/$P/transcript.txt" "$RUN/copy/t.txt"
expect "a copy of another path's evidence is refused" 2 "a copy of what proves another path" $M record "$RUN" add-note/save@enter-key PASS --evidence "$RUN/copy/t.txt"
mkdir -p dist; echo built > dist/app.js; echo dist > $V/scripts/artifacts
$M record "$RUN" $P PASS --note=again --evidence "$RUN/$P/transcript.txt" > /dev/null
expect "a pass on a built file holds" 1 "PASS    $P" $M report "$RUN" notes-api
echo broken >> dist/app.js
expect "a changed build that git ignores undoes it" 1 "NOT_RUN $P  passed before the app or the drive changed" $M report "$RUN" notes-api
mv dist/app.js "$WORK/"; rmdir dist
expect "a listed build that is missing is refused" 2 "which is not built" $M report "$RUN" notes-api
mv $V/scripts/artifacts "$WORK/"
expect "app answers through the .claude link" 3 "run app start" .claude/skills/verify-notes/scripts/app doctor
mv "$RUN/$P/transcript.txt" "$WORK/moved.txt"
expect "losing the evidence undoes its pass" 1 "evidence is gone" $M report "$RUN" notes-api
$M record "$RUN" $P FAIL --note "the list was empty" > /dev/null
expect "the last result counts" 1 "FAIL    $P  the list was empty" $M report "$RUN" notes-api

mkdir -p "$WORK/plain"
expect "an app outside git is refused" 2 "not in a git repository" $M start --root "$WORK/plain"

. "$SKILL_DIR/tests/driving.sh"

echo "--- $pass passed, $fail failed"
[ "$fail" -eq 0 ]
