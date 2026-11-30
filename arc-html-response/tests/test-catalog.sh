#!/usr/bin/env bash
# Tests for figure-catalog.md. Run: bash arc-html-response/tests/test-catalog.sh
#
# The catalog must list all 52 diagram-design visual types once each, every kit
# maker it names must be a block in components.html, and, when diagram-design is
# installed, its slugs must match that skill's visual-type guide exactly.
# Point DIAGRAM_DESIGN_DIR at the skill, or set it to "none" to skip that part.
set -u

here=$(cd "$(dirname "$0")" && pwd)
skill=$(dirname "$here")
catalog="$skill/figure-catalog.md"
pass=0 fail=0
ok() { echo "ok      $1"; pass=$((pass + 1)); }
no() { echo "not ok  $1"; [ -n "${2:-}" ] && printf '%s\n' "$2" | sed 's/^/        /'; fail=$((fail + 1)); }

dd=$(grep -oE '^\| `dd:[a-z-]+`' "$catalog" | sed -E 's/^\| `dd:(.*)`/\1/' | sort)
kit=$(grep -oE '^\| `kit:[a-z-]+`' "$catalog" | sed -E 's/^\| `kit:(.*)`/\1/' | sort)

n=$(printf '%s\n' "$dd" | grep -c .)
[ "$n" -eq 52 ] && ok "catalog lists 52 diagram-design types" || no "catalog lists $n diagram-design types, want 52"

dup=$(printf '%s\n' "$dd" "$kit" | uniq -d)
[ -z "$dup" ] && ok "no type is listed twice" || no "types listed twice" "$dup"

# Every kit-only figure is a real block in the kit.
missing=
for k in $kit; do grep -q "component: $k" "$skill/components.html" || missing="$missing $k"; done
[ -z "$missing" ] && ok "every kit: figure is a block in components.html" || no "kit: figures with no block in components.html:$missing"

# The SKILL.md and the reference files point at the catalog.
for f in SKILL.md diagrams.md charts.md; do
  grep -q 'figure-catalog.md' "$skill/$f" && ok "$f links figure-catalog.md" || no "$f does not link figure-catalog.md"
done

# Against the installed diagram-design: the same 52 slugs, and every type reference exists.
dir=${DIAGRAM_DESIGN_DIR:-}
if [ -z "$dir" ]; then
  for d in "$HOME/.claude/skills/diagram-design" "$HOME/.codex/skills/diagram-design" "$HOME/.agents/skills/diagram-design"; do
    [ -f "$d/SKILL.md" ] && { dir=$d; break; }
  done
fi
if [ -n "$dir" ] && [ "$dir" != none ] && [ -f "$dir/SKILL.md" ]; then
  upstream=$(awk '/### Visual-type guide/,/Rules of thumb/' "$dir/SKILL.md" | grep -oE '\(references/type-[a-z-]+\.md\)' |
    sed -E 's/.*type-(.*)\.md\)/\1/' | sort -u)
  diff_out=$(diff <(printf '%s\n' "$upstream") <(printf '%s\n' "$dd"))
  [ -z "$diff_out" ] && ok "catalog matches diagram-design's visual-type guide ($dir)" ||
    no "catalog differs from diagram-design's visual-type guide (< upstream only, > catalog only)" "$diff_out"
  gone=
  for s in $dd; do [ -f "$dir/references/type-$s.md" ] || gone="$gone $s"; done
  [ -z "$gone" ] && ok "every dd: type has a type reference" || no "dd: types with no type reference:$gone"
else
  echo "skip    diagram-design not installed; catalog not compared with its guide"
fi

echo "--- $pass passed, $fail failed"
[ "$fail" -eq 0 ]
