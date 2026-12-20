#!/usr/bin/env bash
# Drives the example map for real: a clean copy of the arc-web-production template, npm ci, the
# example as its verify skill, every path in a real browser, then the app broken on purpose to
# see paths fail on their proof. Needs the network for npm and a Chromium. Deploys nothing.
#
#   bash tests/test-example.sh            uses a fresh temp folder and removes it after
#   KEEP=1 bash tests/test-example.sh     keeps the folder and prints its path
#   CHROME_PATH=/path/to/chrome ...       the browser to use; else chromium or google-chrome on PATH
set -uo pipefail

SKILL_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
TEMPLATE="$SKILL_DIR/../arc-web-production/template"
WORK="$(mktemp -d)"
RUN=""
cleanup() { [ -n "$RUN" ] && node "$WORK/app/$V/scripts/map.mjs" stop "$RUN" > /dev/null 2>&1; if [ "${KEEP:-}" = 1 ]; then echo "kept: $WORK"; else rm -rf "${WORK:?}"; fi; }
trap cleanup EXIT
pass=0; fail=0
step() { # step <label> <exit code> <text in the output> <command...>
  local label="$1" code="$2" text="$3"; shift 3
  "$@" > "$WORK/.out" 2>&1; local got=$?
  if [ "$got" = "$code" ] && { [ -z "$text" ] || grep -qF -- "$text" "$WORK/.out"; }; then echo "PASS $label"; pass=$((pass + 1))
  else echo "FAIL $label (exit $got, wanted $code and: $text)"; tail -20 "$WORK/.out" | sed 's/^/  /'; fail=$((fail + 1)); fi
}

mkdir "$WORK/app"; cd "$WORK/app" || exit 1
(cd "$TEMPLATE" && tar --exclude=./node_modules --exclude=./dist -cf - .) | tar -xf -
V=.agents/skills/verify-notes; mkdir -p "$V"
cp -R "$SKILL_DIR/example/features" "$SKILL_DIR/example/scripts" "$V/"; cp "$SKILL_DIR/example/SKILL.example.md" "$V/SKILL.md"; cp "$SKILL_DIR"/assets/* "$V/scripts/"
git init -q; git config user.name t; git config user.email t@example.invalid; git add -A; git commit -qm base
PATH="$PWD/$V/scripts:$PATH"; M="node $V/scripts/map.mjs"
step "npm ci" 0 "" npm ci --no-audit --no-fund
step "app setup" 0 "playwright-core@" app setup
step "the map is in step with the app" 0 "PASS 4 features" $M check

step "app start" 0 "http://127.0.0.1" app start
step "app open" 0 "page 1" app open
step "app snapshot" 0 'textbox "Note"' app snapshot
step "a click that misses says what is there" 1 'The page has: textbox "Note"; button "Add"' app aria-click --accessible-name Settings --timeout 500
step "app aria-fill" 0 'typed "Hi"' app aria-fill --accessible-name Note --text Hi
step "the page keeps its state between commands" 0 "seen" app expect --role textbox --accessible-name Note --value Hi
step "what is not there is not seen" 1 "it is not on the page" app expect --text Nope --timeout 300
step "what does not last is not seen to stay" 1 "to stay so" bash -c 'app aria-fill --accessible-name Note --text ""; (sleep 1; app aria-fill --accessible-name Note --text x) >/dev/null & app expect --role button --accessible-name Add --state disabled --stays 4000; c=$?; wait; exit $c'
step "app screenshot" 0 "proof.png" app screenshot "$WORK/proof.png"
step "the screenshot is a picture" 0 "PNG" file "$WORK/proof.png"
step "app open --new is another person" 0 "page 2" app open --new
step "with a field of their own" 0 "seen" app expect --page 2 --role textbox --accessible-name Note --value ""
step "the first page is untouched" 0 "seen" app expect --role textbox --accessible-name Note --value x
step "app stop" 0 "stopped" app stop

RUN="$($M start)"
step "every path is driven" 0 "" $M drive "$RUN"
step "every path passed" 0 "--- 17 passed, 0 failed, 0 not run" $M report "$RUN"

BROKEN="$($M start)"
broken() { # broken <label> <path> <text in the failure> <file> <sed script>
  cp "$4" "$WORK/original"; sed -i.bak "$5" "$4"; rm -f "$4.bak"
  if cmp -s "$4" "$WORK/original"; then echo "FAIL $1 (the app was not broken)"; fail=$((fail + 1)); else step "$1" 1 "$3" $M drive "$BROKEN" "$2"; fi
  cp "$WORK/original" "$4"
}
broken "seen to fail: the wrong order" view-notes/newest-first@open-page 'at proof: app expect --role listitem' scripts/mock-api.ts 's/notes.unshift({ id/notes.push({ id/'
broken "seen to fail: blank notes allowed" add-note/refuse-blank@add-button 'at proof: app expect --role button' src/main.ts 's/h.Disabled(model.draft.trim() === "" || /h.Disabled(/'
broken "seen to fail: a save stored twice" notes-api/repeat@post 'at proof: app http GET' scripts/mock-api.ts 's/if (!notes.some((n) => n.id === body.id)) notes/notes/'
broken "seen to fail: the failure is not explained" retry-note/not-saved@add-form 'at proof: app expect --text' src/main.ts "s/Couldn't save this note\./Error 500\./"
step "a path that failed keeps its trace" 0 "app expect" bash -c "app trace open '$BROKEN/retry-note/not-saved@add-form/trace.zip' && app trace actions"
step "a path that passed does not" 1 "" bash -c "find '$RUN' -name trace.zip | grep ."
broken "seen to fail: an error nobody sees" add-note/save@add-button 'at proof: app errors: 1 went wrong in the page: page 1: uncaught: quiet' src/main.ts '$a\
setTimeout(() => { throw new Error("quiet"); }, 800);'
cp src/main.ts "$WORK/original"; echo 'setTimeout(() => { throw new Error("quiet"); }, 300);' >> src/main.ts
step "a path that does not look for errors passes and says there was one" 0 "1 error in the page that no check looked at" $M drive "$BROKEN" view-notes/newest-first@open-page
step "and so does the report" 1 "1 error in the page, see errors.txt" $M report "$BROKEN" view-notes
cp "$WORK/original" src/main.ts
step "put back, the first run still stands" 0 "--- 17 passed" $M report "$RUN"
step "nothing is left running" 0 "stopped 0 left behind" $M stop "$RUN"
step "no session folder is left" 1 "" bash -c 'ls .verify/sessions | grep .'

echo "--- $pass passed, $fail failed"
[ "$fail" -eq 0 ]
