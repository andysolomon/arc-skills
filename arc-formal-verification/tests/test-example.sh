#!/usr/bin/env bash
# Runs the example for real: a clean copy of the arc-web-production template, npm ci, TLC and Lean,
# every claim, bridge and break, then new mistakes in the app and in the specs. Fetches the pinned
# tools on first use (700 MB, kept in ARC_FORMAL_CACHE or ~/.cache/arc-formal). Deploys nothing.
#
#   bash tests/test-example.sh            uses a fresh temp folder and removes it after
#   KEEP=1 bash tests/test-example.sh     keeps the folder and prints its path
set -uo pipefail

SKILL_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
TEMPLATE="$SKILL_DIR/../arc-web-production/template"
WORK="$(mktemp -d)"
trap 'if [ "${KEEP:-}" = 1 ]; then echo "kept: $WORK"; else rm -rf "${WORK:?}"; fi' EXIT
pass=0; fail=0
step() { # step <label> <exit code> <text in the output> <command...>
  local label="$1" code="$2" text="$3"; shift 3
  "$@" > "$WORK/.out" 2>&1; local got=$?
  if [ "$got" = "$code" ] && { [ -z "$text" ] || grep -qF -- "$text" "$WORK/.out"; }; then echo "PASS $label"; pass=$((pass + 1))
  else echo "FAIL $label (exit $got, wanted $code and: $text)"; tail -20 "$WORK/.out" | sed 's/^/  /'; fail=$((fail + 1)); fi
}
also() { if grep -qF -- "$2" "$WORK/.out"; then echo "PASS $1"; pass=$((pass + 1)); else echo "FAIL $1 (no: $2)"; fail=$((fail + 1)); fi; }

mkdir "$WORK/app"; cd "$WORK/app" || exit 1
(cd "$TEMPLATE" && tar --exclude=./node_modules --exclude=./dist -cf - .) | tar -xf -
S=.agents/skills/formal-notes; mkdir -p "$S/scripts"; cp -R "$SKILL_DIR/example/claims" "$S/"; cp "$SKILL_DIR/example/SKILL.example.md" "$S/SKILL.md"; cp "$SKILL_DIR/assets/formal.mjs" "$S/scripts/"
mkdir -p .claude/skills; ln -s ../../$S .claude/skills/formal-notes
git init -q; git config user.name t; git config user.email t@example.invalid; git add -A; git commit -qm base
F="node $S/scripts/formal.mjs"; T=$S/claims/note-saved-once; R=$S/claims/rows-shown-once
step "npm ci" 0 "" npm ci --no-audit --no-fund
step "setup" 0 "" $F setup
step "setup again has the tools" 0 "have lean-4.36.0" $F setup

step "verify passes, but nobody has synced" 1 "never synced" $F verify
also "TLC counted the states" "NeverLost holds in all 25634 states"
also "the temporal property held" "Settles holds on every run"
also "Lean printed the statement" "(ids pending).Nodup → notes.Nodup → (shown pending notes).Nodup"
also "the TLA+ bridge compared" "the model agrees with 1797 cases"
also "the Lean bridge compared" "the model agrees with 19119 cases"
also "no result failed" "caught: a load clears saving rows too"
cp "$WORK/.out" "$WORK/verify"; step "15 breaks are caught" 0 15 grep -c caught: "$WORK/verify"
step "nothing is left in the repo" 0 "" test -z "$(git status --porcelain)"
step "sync the TLA+ claim" 0 "synced note-saved-once" $F sync note-saved-once
step "sync the Lean claim" 0 "synced rows-shown-once" $F sync rows-shown-once
step "verify holds" 0 "" $F verify
also "and says what it established" "verdict: holds, within the bounds and assumptions"
git add -A; git commit -qm synced
step "walks take every edge" 0 "every edge" bash -c "node $S/scripts/formal.mjs edges note-saved-once | wc -l > '$WORK/edges'; node $S/scripts/formal.mjs walks note-saved-once | tr -d '[]' | tr , '\n' | sort -un | wc -l | diff -w - '$WORK/edges' && echo every edge"

# Charts.
step "a chart of a claim that holds" 0 "7 states and 10 arrows stand for 25634 states and 170754 steps" $F chart note-saved-once
also "in the reader's words" "s3 --> s5 : the reply arrives"
if grep -q ' breaks$\|mayBreak' "$WORK/.out"; then echo "FAIL nothing is marked broken"; fail=$((fail + 1)); else echo "PASS nothing is marked broken"; pass=$((pass + 1)); fi
step "a Lean chart" 0 "No row is on the screen twice." $F chart rows-shown-once
also "down to the code" "compared by the bridge"
also "with no arrow that a longer way says" "n2 --> n1"
words() { # words <label> <exit> <text> <sed script on chart.mjs>
  cp "$T/chart.mjs" "$WORK/original"; sed -i.bak "$4" "$T/chart.mjs"; rm -f "$T/chart.mjs.bak"
  if cmp -s "$T/chart.mjs" "$WORK/original"; then echo "FAIL $1 (nothing was edited)"; fail=$((fail + 1)); else step "$1" "$2" "$3" $F chart note-saved-once; fi
  cp "$WORK/original" "$T/chart.mjs"
}
words "a chart may not hide the only way in" 2 'hides the only way to' "s/^const step = (action, from, to) => ({/const step = (action, from, to) => action === 'Submit' ? null : ({/"
words "a state with no name" 2 'state() must name every state' "s/return 'Saving';/return null;/; s/: 'Saving';/: '';/"
words "two ends of one arrow are unclear" 0 'Unclear: from "Saving, and already stored", "something happens" leads to' "s/'the reply arrives'/'something happens'/; s/'no reply comes'/'something happens'/"
words "words that would break Mermaid" 0 'the reply, arrives - (now)' "s/'the reply arrives'/'the reply; arrives: {now}'/"
step "the words are not the claim" 0 "" bash -c "echo '// x' >> $T/chart.mjs; $F check note-saved-once; c=\$?; git checkout -q $T/chart.mjs; exit \$c"

# Mistakes in the app that no listed break makes.
broken() { # broken <label> <claim> <file> <sed script>
  cp "$3" "$WORK/original"; sed -i.bak "$4" "$3"; rm -f "$3.bak"
  if cmp -s "$3" "$WORK/original"; then echo "FAIL $1 (the app was not broken)"; fail=$((fail + 1)); else step "$1" 1 "bridge: the model and the real code differ" $F run "$2"; fi
  cp "$WORK/original" "$3"
}
broken "a retry of a row that is still saving" note-saved-once src/main.ts 's/ || pending.phase._tag !== "Failed") return/) return/'
broken "a submit that keeps its key" note-saved-once src/main.ts 's/draft: () => "", draftRequestId: () => Option.none() })/draft: () => "" })/'
broken "a failed load that empties the list" note-saved-once src/main.ts 's/AsyncData.settle(current, Result.fail(error))/AsyncData.Failure({ error })/'
broken "a worker that replaces instead of ignoring and lists nothing" note-saved-once cloudflare/worker.ts 's/LIMIT 200/LIMIT 0/'
broken "a view that hides unsaved rows" rows-shown-once src/main.ts 's/\.\.\.model\.pending\.map((p) => pendingView(p, h)),//'

# Mistakes in the claims that must not pass.
spec() { # spec <label> <exit> <text> <file> <sed script> <command...>
  local label="$1" code="$2" text="$3" file="$4" script="$5"; shift 5
  cp "$file" "$WORK/original"; sed -i.bak "$script" "$file"; rm -f "$file.bak"
  if cmp -s "$file" "$WORK/original"; then echo "FAIL $label (nothing was edited)"; fail=$((fail + 1)); else step "$label" "$code" "$text" "$@"; fi
  cp "$WORK/original" "$file"
}
run_t="$F run note-saved-once"; run_r="$F run rows-shown-once"
spec "a step that can never happen" 1 "Retry can never happen in the model" $T/Notes.tla 's/phase\[k\] = "Failed"$/phase[k] = "Lost"/' $run_t
spec "a step tied to no code" 2 "the model has the step Retry, which \"map\" does not point at code" $T/claim.json '/"model": "Retry"/d' $run_t
spec "a state that cannot be reached" 1 "the model never gets to: stored[CHOOSE k \\in Keys : TRUE] = 7" $T/claim.json 's/"\\\\A k \\\\in Keys : stored\[k\] = 1[^"]*\\"gone\\""/"stored[CHOOSE k \\\\in Keys : TRUE] = 7"/' $run_t
spec "a model that differs from the code" 1 "bridge: the model and the real code differ" $T/Notes.tla 's/IF list = "Loading" THEN "Failure" ELSE "Stale"/"Stale"/' $run_t
spec "a spec with an error" 2 "ERROR" $T/Notes.tla 's/^Submit ==/Submit = =/' $run_t
spec "a counterexample names the code" 1 "ServerStores  (cloudflare/worker.ts: INSERT OR IGNORE INTO notes)" $T/Notes.tla 's/IF @ = 0 THEN 1 ELSE @/IF @ < 2 THEN @ + 1 ELSE @/' $run_t
spec "a state that is there from the start" 1 "already true at the start" $T/claim.json 's/"\\\\A k \\\\in Keys : stored\[k\] = 1[^"]*\\"gone\\""/"draftKey = None"/' $run_t
spec "a break before any step" 1 "fails before any step" $T/claim.json 's/"find": "IF @ = 0 THEN 1 ELSE @", "replace": "@ + 1"/"find": "stored = [k \\\\in Keys |-> 0]", "replace": "stored = [k \\\\in Keys |-> 2]"/' $F break note-saved-once
spec "a spec that prints its own verdict" 2 "uses #eval" $R/Rows.lean "s/^def ids/#eval IO.println \"'shown_once' depends on axioms: [propext]\"\ndef ids/" $run_r
spec "sorry by its other name" 2 "uses sorryAx" $R/Rows.lean 's/^  exact hb.2 ha/  exact sorryAx _ false/' $run_r
spec "sorry" 2 "uses sorry" $R/Rows.lean 's/^  exact hb.2 ha/  sorry/' $run_r
spec "sorry on the line above is no comment trick" 2 "uses sorry" $R/Rows.lean 's/^  exact hb.2 ha/  sorry -- done/' $run_r
spec "an axiom" 2 "uses axiom" $R/Rows.lean 's/^def ids/axiom cheat : False\ndef ids/' $run_r
spec "native_decide" 2 "which Lean did not prove" $R/Rows.lean 's/^theorem load_keeps_once/theorem cheat : 2 + 2 = 4 := by native_decide\ntheorem load_keeps_once/; s/^  exact hp.sublist (/  have _c := cheat\n  exact hp.sublist (/' $run_r
spec "a proof with a gap" 1 "FAIL    Rows.lean:" $R/Rows.lean 's/^  exact hb.2 ha/  skip/' $run_r
spec "conditions that nothing meets" 1 'an example in "reaches" does not hold' $R/claim.json 's/example : ids (keep \[⟨1, true⟩/example : ids (keep [⟨1, false⟩/' $run_r
spec "a Lean model that differs from the code" 1 "bridge: the model and the real code differ" $R/Rows.lean 's/{shown pending notes} {ids after}/{shown pending notes} {ids pending}/' $run_r
spec "a disproof of something else" 2 "the disproof of shown_once does not hold" $R/claim.json 's/fun h => absurd (h \[⟨1, true⟩\] \[1\] (by decide) (by decide)) (by decide)/trivial/' $F break rows-shown-once
spec "a disproof that leans on sorry" 2 "the disproof of shown_once does not hold" $R/claim.json 's/fun h => absurd (h \[⟨1, true⟩\] \[1\] (by decide) (by decide)) (by decide)/sorry/' $F break rows-shown-once
spec "a break that breaks nothing" 1 "not caught: the server stores a repeated post again" $T/claim.json 's/"replace": "@ + 1"/"replace": "IF @ < 1 THEN 1 ELSE @"/' $F break note-saved-once
python3 - "$T/claim.json" <<'PY'
import json, sys
c = json.load(open(sys.argv[1])); s = c["invariants"].remove("StoredOnce")
c["invariants"].append("StoredOnce"); c["findings"] = [{"property": "StoredOnce", "says": "a note is stored twice"}]
json.dump(c, open(sys.argv[1], "w"))
PY
step "a finding that no longer fails is said so" 1 "is listed as a finding and now holds" $F run note-saved-once
sed -i.bak 's/IF @ = 0 THEN 1 ELSE @/IF @ < 2 THEN @ + 1 ELSE @/' $T/Notes.tla; rm -f $T/Notes.tla.bak
step "a chart marks what breaks, whatever the words say" 1 "class s6 breaks" $F chart note-saved-once
also "and tells the path" "another copy reaches the server. Now: Stored twice"
also "under the promise's own sentence" "### Broken: A note is stored at most once"
sed -i.bak "/return 'Stored twice'/d" $T/chart.mjs; rm -f $T/chart.mjs.bak; step "a break with no name is marked all the same" 1 "No name in any chart stands for the break itself" $F chart note-saved-once; also "where it can happen" "mayBreak"; git checkout -q $T/chart.mjs
step "a finding is told with its steps" 1 "FINDING StoredOnce: a note is stored twice" $F verify note-saved-once
git checkout -q "$S"

step "a corrupt download is not used" 2 "not the pinned" bash -c "sed 's/936a262061c9/036a262061c9/' $S/scripts/formal.mjs > $S/scripts/bad.mjs; ARC_FORMAL_CACHE='$WORK/cache' node -e 'fetch' && mkdir -p '$WORK/cache' && ln -s '${ARC_FORMAL_CACHE:-$HOME/.cache/arc-formal}/jre-21.0.5' '$WORK/cache/jre-21.0.5' && ARC_FORMAL_CACHE='$WORK/cache' node $S/scripts/bad.mjs setup tla"
echo "--- $pass passed, $fail failed"
[ "$fail" = 0 ]
