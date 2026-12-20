#!/usr/bin/env bash
# Checks formal.mjs's own rules: what a claim must hold, what makes it stale, what counts as caught,
# and what may be synced. Needs git and Node. No network, no TLC, no Lean.
#
#   bash tests/test-formal.sh
set -uo pipefail

SKILL_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
TEMPLATE="$SKILL_DIR/../arc-web-production/template"
WORK="$(mktemp -d)"; trap 'rm -rf "${WORK:?}"' EXIT
export ARC_FORMAL_CACHE="$WORK/no-tools"
pass=0; fail=0; n=0
ok() { echo "PASS $1"; pass=$((pass + 1)); }
no() { echo "FAIL $1"; sed 's/^/  /' "$WORK/.out"; fail=$((fail + 1)); }
expect() { # expect <label> <exit code> <text in the output> <command...>
  local label="$1" code="$2" text="$3"; shift 3
  "$@" > "$WORK/.out" 2>&1; local got=$?
  if [ "$got" = "$code" ] && { [ -z "$text" ] || grep -qF -- "$text" "$WORK/.out"; }; then ok "$label"; else echo "exit $got, wanted $code and: $text" >> "$WORK/.out"; no "$label"; fi
}
commit() { git init -q; git config user.name t; git config user.email t@example.invalid; git add -A; git commit -qm base; }

# Writes what `sync` writes, which needs TLC and Lean here: tests/test-example.sh syncs for real.
synced() {
  node -e '
    const fs = require("fs"), { join } = require("path"), { execSync } = require("child_process");
    const sha = (x) => require("crypto").createHash("sha256").update(x).digest("hex");
    for (const dir of fs.readdirSync(process.argv[1]).map((d) => join(process.argv[1], d))) {
      const c = JSON.parse(fs.readFileSync(join(dir, "claim.json")));
      const files = new Set([...c.map.map((m) => m.code), ...(c.covers ?? []), ...c.breaks.map((b) => b.in).filter((f) => f !== "spec")].filter(Boolean));
      const claim = sha(fs.readdirSync(dir).filter((f) => f !== "chart.mjs").sort().map((f) => `${f} ${sha(fs.readFileSync(join(dir, f)))}`).join("\n"));
      fs.writeFileSync(join(dir, "sync.json"), JSON.stringify({ commit: execSync("git rev-parse --short HEAD").toString().trim(), covered: Object.fromEntries([...files].map((f) => [f, sha(fs.readFileSync(f))])), claim }));
    }' "$S/claims"
}

# The example on the current template ------------------------------------------------------
example() {
  n=$((n + 1)); mkdir -p "$WORK/app$n"; cd "$WORK/app$n" || exit 1
  (cd "$TEMPLATE" && tar --exclude=./node_modules --exclude=./dist -cf - .) | tar -xf -
  S=.agents/skills/formal-notes; mkdir -p "$S/scripts" .claude/skills; cp -R "$SKILL_DIR/example/claims" "$S/"; cp "$SKILL_DIR/example/SKILL.example.md" "$S/SKILL.md"; cp "$SKILL_DIR/assets/formal.mjs" "$S/scripts/"
  ln -s ../../.agents/skills/formal-notes .claude/skills/formal-notes
  commit; synced; F="node $S/scripts/formal.mjs"; export T=$S/claims/note-saved-once R=$S/claims/rows-shown-once
}
example
expect "the example describes the current template" 0 "PASS    well formed" $F check
expect "it works through the .claude link" 0 "PASS    well formed" node .claude/skills/formal-notes/scripts/formal.mjs check
expect "check needs no tools, run does" 2 "formal.mjs setup tla" $F run note-saved-once
expect "Lean too" 2 "formal.mjs setup lean" $F run rows-shown-once
expect "show tells the limits" 0 "Not covered: Reloading the page" $F show note-saved-once
echo "// x" >> $T/chart.mjs; expect "editing a chart's words leaves the claim as it was" 0 "PASS" $F check note-saved-once; rm $T/chart.mjs
expect "chart takes one claim" 2 "chart takes one claim" $F chart
expect "a chart needs words" 2 "has no chart.mjs. Write one" $F chart note-saved-once
expect "an unknown claim" 2 'no claim "nope". There are: note-saved-once, rows-shown-once' $F check nope
expect "an unknown option" 2 "unknown option --fast" $F check --fast
expect "edges is for TLA+" 2 "is not a TLA+ claim" $F edges rows-shown-once
export EDIT='import json,sys,os
p=sys.argv[1]; c=json.load(open(p)); exec(sys.argv[2]); json.dump(c,open(p,"w"),ensure_ascii=False)'

malformed() { # malformed <label> <text> <claim folder> <python that edits c> [exit code]
  example; python3 -c "$EDIT" "${!3}/claim.json" "$4" > "$WORK/.out" 2>&1 || { no "$1 (the edit failed)"; return; }
  expect "$1" "${5:-2}" "$2" $F check
}
unfinished() { malformed "$@" 1; } # run can do without it, break and sync cannot
malformed "no promise" '"promise" must be a plain sentence' T 'del c["promise"]'
malformed "unfinished text" '"harm" must be a plain sentence' T 'c["harm"]="TODO"'
unfinished "no stated limits" '"notCovered" must list' T 'c["notCovered"]=[]'
unfinished "no assumptions" '"assumptions" must list' R 'del c["assumptions"]'
malformed "an unknown kind" '"kind" must be one of' T 'c["kind"]="alloy"'
malformed "a property the spec lacks" 'Notes.tla does not define Nope' T 'c["invariants"].append("Nope")'
malformed "a theorem the spec lacks" 'Rows.lean does not define nope' R 'c["theorems"].append("nope")'
unfinished "a property with no break" 'no break shows that NeverLost can fail' T 'c["breaks"]=[b for b in c["breaks"] if b["fails"]!="NeverLost"]'
unfinished "a bridge with no break" 'no break in the real code shows that the bridge can fail' R 'c["breaks"]=[b for b in c["breaks"] if b["fails"]!="bridge"]'
malformed "a Lean break with no disproof" '"disproof" must be a Lean proof of the opposite of shown_once' R 'del c["breaks"][0]["disproof"]'
unfinished "nothing to reach" '"reaches" must name' T 'c["reaches"]=[]'
unfinished "no bridge and no reason" 'no "bridge" runs the real code beside the model' T 'del c["bridge"]'
malformed "an empty map" '"map" is empty' T 'c["map"]=[]'
malformed "a Lean def tied to nothing" 'Rows.lean defines shown, which "map" does not point at code' R 'c["map"]=[m for m in c["map"] if m["model"]!="shown"]'
malformed "a break in the code that names a property" 'must be caught by "bridge"' T 'c["breaks"][-1]["fails"]="NeverLost"'
malformed "a break that changes nothing" '"replace" must change something' T 'c["breaks"][0]["replace"]=c["breaks"][0]["find"]'
malformed "a constraint hidden in a constant" '"constants" takes lines like' T 'c["constants"].append("Big = 1\nCONSTRAINT Tiny")'
malformed "a property that is not a name" 'is not a name' T 'c["invariants"].append("StoredOnce\nVIEW x")'
malformed "a TLA+ break of the promise" 'changes StoredOnce itself: break the model' T 'c["breaks"][0].update(find="stored[k] <= 1", replace="stored[k] < 1")'
malformed "a Lean break of the promise" 'changes shown_once itself: break the model' R 'c["breaks"][0].update(find="(hp : (ids pending).Nodup) (hn : notes.Nodup)", replace="")'
malformed "ignoring a file without a reason" '"ignores" must say why' R 'c["ignores"]["src/commands.ts"]=""'
malformed "a file outside the repo" 'must be "spec" or a file in the repo' T 'c["breaks"][-1]["in"]="../../etc/hosts"'
malformed "a finding on no property" 'which is not a property of the claim' T 'c["findings"]=[{"property":"Nope","says":"x"}]'
example; sed -i.bak 's/^theorem shown_once/  nonrec def twice (n : Nat) := n + n\n\ntheorem shown_once/' $R/Rows.lean; rm -f $R/Rows.lean.bak; expect "an indented def tied to nothing" 2 "defines twice" $F check
example; echo '{' > "$T/claim.json"; expect "claim.json that is not JSON" 2 "claim.json:" $F check
example; chmod -x "$T/bridge.mjs"; expect "a bridge that cannot run" 2 "bridge.mjs is not executable" $F check

stale() { # stale <label> <text> <command>
  example; bash -c "$3" > "$WORK/.out" 2>&1 || { no "$1 (the edit failed)"; return; }
  expect "$1" 1 "$2" $F check
}
stale "code that changed" "src/main.ts changed since" "echo '// x' >> src/main.ts"
stale "a file covered without an anchor" "src/model.ts changed since" "echo '// x' >> src/model.ts"
stale "an anchor that moved away" "the anchor is in src/main.ts 0 times" "sed -i.bak 's/const refresh = /const reload = /' src/main.ts && rm src/main.ts.bak"
stale "an anchor in two places" "the anchor is in src/main.ts 2 times" "echo '// const refresh = (model: Model)' >> src/main.ts"
stale "a covered file that is gone" "no such code file: cloudflare/worker.ts" "rm cloudflare/worker.ts"
stale "a break that does not fit the spec" "is in spec 0 times" "sed -i.bak 's/IF @ = 0 THEN 1 ELSE @/IF @ < 1 THEN 1 ELSE @/' $T/Notes.tla && rm $T/Notes.tla.bak"
stale "a model that changed" "the claim itself changed" "echo '\\* x' >> $T/Notes.tla"
stale "a bridge that changed" "the claim itself changed" "echo '// x' >> $T/bridge.mjs"
stale "a claim never synced" "never synced" "rm $T/sync.json"

# A command claim, which needs no tools ------------------------------------------------------
small() {
  n=$((n + 1)); mkdir -p "$WORK/app$n"; cd "$WORK/app$n" || exit 1
  S=.agents/skills/formal-sum; mkdir -p "$S/scripts" "$S/claims/split-adds-up" src; cp "$SKILL_DIR/assets/formal.mjs" "$S/scripts/"; C=$S/claims/split-adds-up
  printf 'export const split = (total, n) => {\n  const each = Math.floor(total / n);\n  return Array.from({ length: n }, (_, i) => each + (i < total %% n ? 1 : 0));\n};\n' > src/split.mjs
  cat > $C/check.mjs <<'JS'
#!/usr/bin/env node
const { split } = await import(`${process.env.CODE_ROOT}/src/split.mjs`);
let compared = 0, differ = [];
for (let t = 0; t < 40; t++) for (let n = 1; n < 9; n++) { compared++; const s = split(t, n); if (s.reduce((a, b) => a + b, 0) !== t) differ.push([t, n, s]); }
if (differ.length) { console.log(`differ ${differ.length}\n${JSON.stringify(differ[0])}`); process.exit(1); }
console.log(`compared ${compared}`);
JS
  chmod +x $C/check.mjs
  cat > $C/claim.json <<'JSON'
{ "kind": "command", "promise": "The parts of a bill add up to the bill.", "harm": "Someone pays a cent too much.", "run": ["./check.mjs"], "bounds": "Totals under 40, up to 8 people.",
  "assumptions": ["Totals are whole cents."], "notCovered": ["Negative totals."], "map": [{ "model": "the split", "code": "src/split.mjs", "anchor": "export const split" }],
  "breaks": [{ "name": "the remainder is dropped", "in": "src/split.mjs", "find": " + (i < total % n ? 1 : 0)", "replace": "", "fails": "run" }] }
JSON
  commit; F="node $S/scripts/formal.mjs"
}
small
mkdir -p .claude/skills; ln -s ../../$S .claude/skills/formal-sum; ln -s src lib; git add -A; git commit -qm link
expect "sync before a run is refused" 2 "there is no result" $F sync split-adds-up
expect "verify says what it established" 1 "verdict: holds on what was checked, and stale" $F verify
expect "verify runs the code" 1 "the code was checked on 320 cases" $F verify
expect "the break was caught" 0 "caught: the remainder is dropped" $F break
expect "the working file was left alone" 0 "" git diff --quiet
expect "nothing is left to commit" 0 "" test -z "$(git status --porcelain)"
expect "sync after verify" 0 "synced split-adds-up at" $F sync split-adds-up
expect "verify then passes" 0 "PASS" $F verify
echo '// edited' >> src/split.mjs
expect "an edit makes it stale" 1 "src/split.mjs changed since" $F check
expect "an old result does not count for new code" 2 "there is no result" $F sync split-adds-up
$F run > /dev/null; expect "run alone is not enough to sync" 2 "has not passed both run and break" $F sync split-adds-up
$F verify > /dev/null; expect "a clean verify is" 0 "with uncommitted changes" $F sync split-adds-up
expect "check passes again" 0 "PASS" $F check

contract() { # contract <label> <exit> <text> <check script> [formal command]
  small; printf '#!/usr/bin/env bash\n%s\n' "$4" > $C/check.mjs; expect "$1" "$2" "$3" $F "${5:-run}"
}
contract "a crash is not a disagreement" 2 "it crashed and compared nothing" 'exit 1'
contract "nor is a crash with output" 2 "it crashed and compared nothing" 'echo Error: no module; exit 1'
contract "a pass that compared nothing" 2 'it passed without printing "compared <n>"' 'exit 0'
contract "a pass that compared none" 2 'it passed without printing "compared <n>"' 'echo compared 0'
contract "a disagreement is told" 1 "FAIL" 'echo differ 1; echo here; exit 1'
contract "differ 0 is not a disagreement" 2 "crashed" 'echo differ 0; exit 1'
contract "a break no check notices" 1 "not caught: the remainder is dropped" 'echo compared 5' break
contract "breaks are not tried on a claim that fails" 1 "SKIP    the breaks were not tried" 'echo differ 1; exit 1' break
contract "a break that crashes the check is not caught" 2 "broke instead of failing" 'grep -q "total %" "$CODE_ROOT/src/split.mjs" && echo compared 5 && exit 0; exit 1' break
small; printf 'import { parts } from "./parts.mjs";\nexport const split = parts;\n' > src/split.mjs.new; cp src/split.mjs src/parts.mjs; sed -i.bak 's/export const split/export const parts/' src/parts.mjs; rm -f src/parts.mjs.bak; mv src/split.mjs.new src/split.mjs; python3 -c "$EDIT" $C/claim.json 'c["breaks"][0]["in"]="src/parts.mjs"; c["needs"]=["nothing"]'
cp $C/claim.json "$WORK/claim.json"; python3 -c "$EDIT" $C/claim.json 'c["breaks"][0].update({"in":"src/split.mjs","find":"parts;","replace":"() => [];"})'
expect "code it runs and does not cover" 1 "the bridge runs src/parts.mjs, and a change to it would not make the claim stale" $F run
python3 -c "$EDIT" $C/claim.json 'c["covers"]=["src"]'; expect "a folder covers what is in it" 0 "PASS" $F run
git add -A; git commit -qm parts; $F verify > /dev/null; $F sync split-adds-up > /dev/null; echo '// x' >> src/parts.mjs; expect "and a change in the folder is stale" 1 "src/parts.mjs changed since" $F check
echo 'export const x = 1;' > src/new.mjs; expect "so is a new file in it" 1 "src/new.mjs is newly covered" $F check
# A workspace package is linked into node_modules: the break must reach the code through the link.
small; mkdir -p packages/split node_modules/@x; git mv src/split.mjs packages/split/index.mjs; echo '{"name":"@x/split","type":"module","exports":"./index.mjs"}' > packages/split/package.json; ln -s ../../packages/split node_modules/@x/split; echo node_modules > .gitignore
mkdir -p src; echo 'export * from "@x/split";' > src/split.mjs
python3 -c "$EDIT" $C/claim.json 'c["map"][0]["code"]="packages/split/index.mjs"; c["covers"]=["src"]; c["breaks"][0]["in"]="packages/split/index.mjs"'
expect "a break in a workspace package" 0 "caught: the remainder is dropped" $F break
small; printf '#!/usr/bin/env bash\nexit 1\n' > $C/check.mjs; python3 -c "$EDIT" $C/claim.json 'c["needs"]=["Postgres: DATABASE_URL"]'; expect "a crash says what the bridge needs" 2 "It needs: Postgres: DATABASE_URL" $F run
small; python3 -c "$EDIT" $C/claim.json 'c["breaks"]=[]'; expect "an unfinished claim still runs" 1 "320 cases" $F run
expect "but its breaks are not tried" 1 "the claim is unfinished" $F break
expect "and it cannot be synced" 2 "no break" $F sync split-adds-up
small; python3 -c "$EDIT" $C/claim.json 'c["breaks"][0]["name"]=None; c["map"]=[None]'; expect "the tool failing is not a verdict" 2 "formal.mjs itself failed, so nothing was shown" $F check
small; python3 -c "$EDIT" $C/claim.json 'c["timeout"]=1'; printf '#!/usr/bin/env bash\nsleep 30\n' > $C/check.mjs; expect "a check that hangs" 2 "did not finish in 1 s" $F run
small; sed -i.bak 's/total % n/total % (n + 0)/' src/split.mjs; rm -f src/split.mjs.bak
expect "code that moved on is stale and still run" 1 'break "the remainder is dropped": "find" is in src/split.mjs 0 times' $F check
expect "run still runs it" 0 "320 cases" $F run
expect "the break no longer fits" 2 "no longer fits the code" $F break
small; sed -i.bak 's/+ (i < total % n ? 1 : 0)/+ 0/' src/split.mjs; rm -f src/split.mjs.bak; expect "a real regression fails" 1 "FAIL    differ" $F run
# A command claim with a known finding: the program checks it apart, and the breaks still mean something.
finding() { # finding [what the program says about same_size]
  small
  cat > $C/check.mjs <<'JS'
#!/usr/bin/env node
const { split } = await import(`${process.env.CODE_ROOT}/src/split.mjs`);
const known = (process.env.FINDINGS ?? '').split(' ');
let compared = 0; const differ = [], uneven = [];
for (let t = 0; t < 40; t++) for (let n = 1; n < 9; n++) {
  compared++; const s = split(t, n);
  if (s.reduce((a, b) => a + b, 0) !== t) differ.push(['adds_up', t, n, s]);
  if (new Set(s).size > 1) (known.includes('same_size') ? uneven : differ).push(['same_size', t, n, s]);
}
if (known.includes('same_size')) console.log(uneven.length ? `finding same_size\n${JSON.stringify(uneven[0])}` : 'holds same_size');
if (differ.length) { console.log(`differ ${differ.length}\n${JSON.stringify(differ[0])}`); process.exit(1); }
console.log(`compared ${compared}`);
JS
  python3 -c "$EDIT" $C/claim.json 'c["properties"]=["adds_up","same_size"]; c["findings"]=[{"property":"same_size","says":"Some people pay a cent more than others."}]'
  [ -n "${1:-}" ] && sed -i.bak "s/^if (known.includes('same_size')) console.log.*/$1/" $C/check.mjs && rm $C/check.mjs.bak
  git add -A; git commit -qm finding
}
finding
expect "a known finding is told, and the run passes" 0 "FINDING same_size: Some people pay a cent more than others." $F run
expect "with the case that shows it" 0 '["same_size",1,2,[1,0]]' $F run
expect "verify says the code breaks the promise" 1 "the code breaks the promise: 1 known finding(s)" $F verify
expect "breaks are still tried beside a finding" 0 "caught: the remainder is dropped" $F break
expect "and it can be synced" 0 "synced split-adds-up at" $F sync split-adds-up
finding "console.log('holds same_size');"; expect "a finding that now holds must be removed" 1 "same_size is listed as a finding and now holds" $F run
finding "true;"; expect "a program that does not report a finding" 2 'did not report on same_size' $F run
small; python3 -c "$EDIT" $C/claim.json 'c["findings"]=[{"property":"run","says":"x"},{"property":"nope","says":"x"}]'; expect "a command finding on no property" 2 "nope, which is not a property of the claim" $F check
small; python3 -c "$EDIT" $C/claim.json 'c["properties"]="adds_up"'; expect "properties that are not a list" 2 '"properties" must list' $F check

mkdir -p "$WORK/elsewhere/scripts"; cp "$SKILL_DIR/assets/formal.mjs" "$WORK/elsewhere/scripts/"; expect "outside a repo it asks for one" 2 "pass --root" node "$WORK/elsewhere/scripts/formal.mjs" check

echo "--- $pass passed, $fail failed"
[ "$fail" = 0 ]
