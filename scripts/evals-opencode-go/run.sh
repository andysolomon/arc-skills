#!/usr/bin/env bash
# Run a skill's evals (evals/evals.json) with arc-skill-eval on OpenCode Go models.
#
#   bash scripts/evals-opencode-go/run.sh <skill-dir> [--runner <model>] [--judge <model>] [--case <id>]... [-- <more arc-skill-eval flags>]
#
# Defaults: runner glm-5.3, judge kimi-k3.1-pro. Other models in models.json: qwen4-max, deepseek-v4-pro.
# The key comes from $OPENCODE_API_KEY, or from opencode's own login (~/.local/share/opencode/auth.json,
# written by `opencode auth login` for OpenCode Go). It is never printed or written to the run folder.
# OpenCode Go refuses requests without an x-opencode-session header; models.json sends $OPENCODE_SESSION,
# which this script sets once per run.
# arc-skill-eval comes from $ARC_SKILL_EVAL (a path to its CLI .js) or else npx.
# diagram-design, when installed, is loaded as an extra skill, since arc-html-response routes figures to it.
set -euo pipefail

here=$(cd "$(dirname "$0")" && pwd)
repo=$(cd "$here/../.." && pwd)
[ $# -ge 1 ] || { sed -n '2,12p' "$0" | sed 's/^# \{0,1\}//'; exit 2; }
skill=$1; shift
runner=glm-5.3 judge=kimi-k3.1-pro cases=() extra=()
while [ $# -gt 0 ]; do
  case $1 in
    --runner) runner=$2; shift 2 ;;
    --judge) judge=$2; shift 2 ;;
    --case) cases+=(--case "$2"); shift 2 ;;
    --) shift; extra=("$@"); break ;;
    *) echo "unknown argument: $1" >&2; exit 2 ;;
  esac
done

if [ -z "${OPENCODE_API_KEY:-}" ]; then
  OPENCODE_API_KEY=$(python3 -c 'import json, os
print(json.load(open(os.path.expanduser("~/.local/share/opencode/auth.json")))["opencode-go"]["key"])' 2>/dev/null) ||
    { echo "no OpenCode Go key: set OPENCODE_API_KEY or run opencode auth login" >&2; exit 1; }
fi
export OPENCODE_API_KEY
export OPENCODE_SESSION="arc-evals-$(date +%s)-$RANDOM"

for d in "$HOME/.claude/skills/diagram-design" "$HOME/.agents/skills/diagram-design"; do
  [ -f "$d/SKILL.md" ] && { extra=(--extra-skill "$d" "${extra[@]}"); break; }
done

if [ -n "${ARC_SKILL_EVAL:-}" ]; then cli=(node "$ARC_SKILL_EVAL"); else cli=(npx -y arc-skill-eval@0.26.1); fi
cd "$repo"
exec "${cli[@]}" run "$skill" --runtime pi-sdk --agent-dir "$here" \
  --model "opencode-go/$runner" --judge-model "opencode-go/$judge" --sandbox none \
  "${cases[@]}" "${extra[@]}"
