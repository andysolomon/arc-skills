# Sourced by the tests that run the skill's TypeScript scripts (Node 24.2 or newer).
# need_packages <skill folder> <what the test is>: runs `npm ci` there when node_modules/effect is
# missing. Without the network the test skips; with CI set a failed install fails it.
# typecheck <skill folder>: the scripts must typecheck before they are tested.
need_packages() {
  [ -d "$1/node_modules/effect" ] && return 0
  if ! (cd "$1" && npm ci --no-audit --no-fund > /dev/null 2>&1); then
    if [ -n "${CI:-}" ]; then echo "FAIL cannot install the packages of $1"; exit 1; fi
    echo "SKIP $2 (run npm install in $1)"; exit 0
  fi
}
typecheck() {
  (cd "$1" && npm run typecheck --silent) || { echo "FAIL typecheck of $1"; exit 1; }
}
