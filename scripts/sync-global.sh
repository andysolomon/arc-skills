#!/usr/bin/env bash
# Fast-forward the published clone of this repo and link every skill into the
# global folders. The clone is a mirror of main, not a place to edit:
#
#   ~/.agents/src/arc-skills          git mirror of origin/main
#   ~/.agents/skills/<name>           -> that clone
#   ~/.claude/skills/<name>           -> ~/.agents/skills/<name>
#   ~/.cursor/skills/<name>           -> ~/.agents/skills/<name>
#
# A machine runs this when the merge workflow pings it, and again from a
# timer so a machine that was asleep still catches up.
#
#   bash scripts/sync-global.sh
set -euo pipefail

CLONE="${ARC_SKILLS_CLONE:-$HOME/.agents/src/arc-skills}"
REPO="${ARC_SKILLS_REPO:-https://github.com/andysolomon/arc-skills.git}"
BRANCH="${ARC_SKILLS_BRANCH:-main}"
LOCK="${ARC_SKILLS_SYNC_LOCK:-$HOME/.agents/src/arc-skills-sync.lock}"

mkdir -p "$(dirname "$CLONE")" "$(dirname "$LOCK")"

if ! mkdir "$LOCK" 2>/dev/null; then
  echo "another sync is already running"
  exit 0
fi
cleanup() { rmdir "$LOCK" 2>/dev/null || true; }
trap cleanup EXIT

if [ -e "$CLONE" ] && [ ! -d "$CLONE/.git" ]; then
  echo "refusing to replace $CLONE (it exists and is not a git checkout)" >&2
  exit 1
fi

if [ ! -d "$CLONE/.git" ]; then
  git clone --branch "$BRANCH" "$REPO" "$CLONE"
fi

git -C "$CLONE" fetch origin "$BRANCH"
# Discard anything local. This checkout only mirrors the branch that merged.
git -C "$CLONE" checkout -f -B "$BRANCH" "origin/$BRANCH"

bash "$CLONE/scripts/install.sh"

installed="$HOME/.local/share/arc-skills-sync/sync-global.sh"
if [ -f "$CLONE/scripts/sync-global.sh" ] && [ -f "$installed" ]; then
  if ! cmp -s "$CLONE/scripts/sync-global.sh" "$installed"; then
    cp "$CLONE/scripts/sync-global.sh" "$installed"
    chmod +x "$installed"
    echo "updated $installed from the clone (next run uses it)"
  fi
fi

echo "synced $BRANCH at $(git -C "$CLONE" rev-parse --short HEAD)"
