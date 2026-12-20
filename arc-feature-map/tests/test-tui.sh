#!/usr/bin/env bash
# Drives the terminal example for real: Jot in a clean repo, example/tui as its verify skill, the tui
# driver by hand, every path through tmux, then Jot broken on purpose to see paths fail on their proof.
# Needs tmux 3.2 or later and Node 20 or later. No network, no browser.
#
#   bash tests/test-tui.sh            uses a fresh temp folder and removes it after
#   KEEP=1 bash tests/test-tui.sh     keeps the folder and prints its path
set -uo pipefail

SKILL_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
command -v tmux > /dev/null || { echo "FAIL tmux is not installed"; exit 1; }
WORK="$(mktemp -d)"
RUN=""
servers() { ps -A -o command= | grep -cE 'tmux.*verify-[0-9a-f]{16}'; } # macOS shows the server's argv, Linux "tmux: server (<socket>)"
BEFORE="$(servers)"
cleanup() { app stop > /dev/null 2>&1; [ -n "$RUN" ] && node "$WORK/app/$V/scripts/map.mjs" stop "$RUN" > /dev/null 2>&1; if [ "${KEEP:-}" = 1 ]; then echo "kept: $WORK"; else rm -rf "${WORK:?}"; fi; }
trap cleanup EXIT
pass=0; fail=0
step() { # step <label> <exit code> <text in the output> <command...>
  local label="$1" code="$2" text="$3"; shift 3
  "$@" > "$WORK/.out" 2>&1; local got=$?
  if [ "$got" = "$code" ] && { [ -z "$text" ] || grep -qF -- "$text" "$WORK/.out"; }; then echo "PASS $label"; pass=$((pass + 1))
  else echo "FAIL $label (exit $got, wanted $code and: $text)"; tail -20 "$WORK/.out" | sed 's/^/  /'; fail=$((fail + 1)); fi
}

mkdir "$WORK/app"; cd "$WORK/app" || exit 1
V=.agents/skills/verify-jot; mkdir -p "$V"
cp -R "$SKILL_DIR/example/tui/bin" .; cp -R "$SKILL_DIR/example/tui/features" "$SKILL_DIR/example/tui/scripts" "$V/"
cp "$SKILL_DIR/example/tui/SKILL.example.md" "$V/SKILL.md"; cp "$SKILL_DIR"/assets/* "$V/scripts/"
git init -q; git config user.name t; git config user.email t@example.invalid; git add -A; git commit -qm base
PATH="$PWD/$V/scripts:$PATH"; M="node $V/scripts/map.mjs"
step "the inventory reads the key table" 0 "key delete Escape" "$V/scripts/inventory"
step "the map is in step with the app" 0 "PASS 4 features, 6 entry points, 12 paths" $M check

step "no instance is exit 3" 3 "run app start" tui screen
step "app start waits for Jot on the screen" 0 "ready" app start
step "tui expect reads a whole line" 0 'a line to read "Jot: 0 notes"' tui expect --line "Jot: 0 notes"
step "a part of a line is not a line" 1 "The screen:" tui expect --line "Jot:" --timeout 300
step "tui expect --shows finds it inside one" 0 "seen" tui expect --shows "Jot:"
step "tui key" 0 "pressed a" tui key a
step "tui type sends each character" 0 'typed "Hi there"' tui type "Hi there"
step "the app saw every key" 0 "seen" tui expect --line "New note: Hi there"
step "what does not last is not seen to stay" 1 "and to stay so" bash -c '(sleep 1; tui key BSpace) > /dev/null & tui expect --line "New note: Hi there" --stays 3000; c=$?; wait; exit $c'
step "a key tmux does not know is exit 2" 2 'no key "Nope"' tui key Nope
step "a second instance side by side" 0 "ready" env APP_SESSION=two app start
step "starts empty, and apart from the first" 0 "seen" env APP_SESSION=two tui expect --line "Jot: 0 notes" --timeout 0
step "the first is untouched" 0 "seen" tui expect --line "New note: Hi ther" --timeout 0
step "the second stops" 0 "stopped" env APP_SESSION=two app stop
step "its server is gone" 3 "run app start" env APP_SESSION=two tui screen
step "tui key takes several keys" 0 "pressed Escape q" bash -c 'tui key Escape q'
step "the exit code is read" 0 "ended, exit code 0" tui expect --exited 0
step "and the last screen" 0 "seen" tui expect --line "Bye."
step "a key after the end is refused" 1 "the app has ended" tui key a
step "app stop" 0 "stopped" app stop
step "its server is gone too" 3 "run app start" tui screen

RUN="$($M start)"
step "every path is driven" 0 "" $M drive "$RUN"
step "every path passed" 0 "--- 12 passed, 0 failed, 0 not run" $M report "$RUN"

BROKEN="$($M start)"
broken() { # broken <label> <path> <text in the failure> <sed script>
  cp bin/jot "$WORK/original"; sed -i.bak "$4" bin/jot; rm -f bin/jot.bak
  if cmp -s bin/jot "$WORK/original"; then echo "FAIL $1 (the app was not broken)"; fail=$((fail + 1)); else step "$1" 1 "$3" $M drive "$BROKEN" "$2"; fi
  cp "$WORK/original" bin/jot
}
broken "seen to fail: blank notes saved" add-note/refuse-blank@a-key 'at proof: tui expect --line "A note needs some text."' 's/if (!text) {/if (text === null) {/'
broken "seen to fail: the wrong note deleted" delete-note/remove@d-key 'at proof: tui expect --line' 's/notes.splice(chosen, 1)/notes.splice(0, 1)/'
broken "seen to fail: notes not kept" view-notes/reopen@open 'at proof: tui expect --line "> Buy milk"' 's/notes.unshift(text); save();/notes.unshift(text);/'
broken "seen to fail: a quit that is not clean" quit/quit@ctrl-c 'at proof: tui expect --exited 0' 's/process.exit(0)/process.exit(1)/'
step "put back, the first run still stands" 0 "--- 12 passed" $M report "$RUN"
step "nothing is left running" 0 "stopped 0 left behind" $M stop "$RUN"
step "no tmux server is left" 0 "" test "$(servers)" = "$BEFORE"

echo "--- $pass passed, $fail failed"
[ "$fail" -eq 0 ]
