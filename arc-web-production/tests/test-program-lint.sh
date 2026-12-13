#!/usr/bin/env bash
# Breaks each rule in template/scripts/check-program.mjs once and sees the lint fail. Offline.
#
#   bash tests/test-program-lint.sh
set -u
T="$(cd "$(dirname "${BASH_SOURCE[0]}")/../template" && pwd)"
W="$(mktemp -d)"; trap 'rm -rf "${W:?}"' EXIT
pass=0; fail=0; n=0
try() { # try <label> <expected text, or - for a pass> <file> <sed script>
  n=$((n + 1)); local dir="$W/$n" out code
  mkdir "$dir"; cp -R "$T/src" "$T/test" "$dir/"
  sed "$4" "$T/$3" > "$dir/$3"
  out="$(node "$T/scripts/check-program.mjs" "$dir/src" "$dir/test" 2>&1)"; code=$?
  if { [ "$2" = - ] && [ $code -eq 0 ]; } || { [ "$2" != - ] && [ $code -eq 1 ] && grep -qF -- "$2" <<<"$out"; }; then echo "PASS $1"; pass=$((pass + 1))
  else echo "FAIL $1"; echo "$out" | sed 's/^/  /'; fail=$((fail + 1)); fi
}
try "the template passes" - src/main.ts ""
try "a clock in update fails" "side effect" src/main.ts 's/const text = model.draft.trim()/const text = String(Date.now())/'
try "the DOM in update fails" "side effect" src/main.ts 's/const text = model.draft.trim()/const text = document.title/'
try "an impure word in a comment passes" - src/main.ts 's/^\/\/ Pure\. The only.*/\/\/ never Date.now() or document.title/'
try "a present-tense Message fails" "past-tense fact" src/model.ts 's/ClickedRetry: {/RetryNote: {/'
try "an absolute URL fails" "relative URL" src/commands.ts 's#"/api/notes"#"https://example.com/api/notes"#'
try "a module-level client fails" "inside \`execute\`" src/commands.ts 's/^const describe = /const retrying = HttpClient.retryTransient({ times: 3 });&/'
try "a Command no test names fails" "no test names the Command Extra" src/commands.ts '$a\
export const Extra = Command.define("Extra", {})'
echo "--- $pass passed, $fail failed"
[ "$fail" -eq 0 ]
