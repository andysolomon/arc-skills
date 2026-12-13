#!/usr/bin/env bash
# Drives the two docs/ scripts: a tracker is made from the plan's phases, finished items (phases
# and steps) survive an update, and both files move to the archive. Offline.
set -euo pipefail
s="$(cd "$(dirname "${BASH_SOURCE[0]}")/../scripts" && pwd)"
tmp="$(mktemp -d)"; trap 'rm -rf "${tmp:?}"' EXIT; cd "$tmp"; mkdir docs
p=docs/W-000001-IMPLEMENTATION_PLAN.md; t=docs/W-000001-progress.txt
has() { grep -qF -- "$1" "$t" || { echo "FAIL no line: $1"; cat "$t"; exit 1; }; }

printf '# Plan\n\n## Phase 1 - Store (read/write)\n\n## Phase 2 - Screen\n' > "$p"
bash "$s/init_progress_txt.sh" "$p" "$t" > /dev/null
has '[ ] 1.0 - Phase 1 - Store (read/write)'; has '    [ ] 2.1 - '

sed 's/\[ \] 1\./[x] 1./' "$t" > new && mv new "$t"
printf '\n## Phase 3 - Ship\n' >> "$p"
bash "$s/init_progress_txt.sh" "$p" "$t" > /dev/null
has '[x] 1.0 - Phase 1 - Store (read/write)'; has '    [x] 1.2 - '; has '[ ] 2.0 - '; has '[ ] 3.0 - Phase 3 - Ship'

bash "$s/archive_plan.sh" "$p" "$t" > /dev/null
[ -f docs/archive/W-000001-progress.txt ] && [ ! -e "$p" ] || { echo 'FAIL not archived'; exit 1; }
echo 'PASS plan progress scripts'
