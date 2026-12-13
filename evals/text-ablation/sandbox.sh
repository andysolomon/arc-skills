#!/usr/bin/env bash
# sandbox.sh <workdir> <cmd...>: runs a command with every copy of the arc text, other repos,
# past sessions, user instructions and publish or git credentials hidden. The workdir is always
# mounted at the same path, so a transcript can't show which run it is. Linux, needs bwrap.
# KEEP_CODEX=1 leaves ~/.codex readable, for the judge.
set -u
W="$(readlink -f "$1")"; shift; H="$HOME"; ROOT="$H/.cache/arc-ablation"
T="$(mktemp -d "$H/.cache/arc-ablation-tmp.XXXXXX")"; trap 'rm -rf "${T:?}"' EXIT
args=(--dev-bind / / --proc /proc)
dirs=(.agents .claude/skills .claude/projects .claude/plugins .claude/plans .claude/file-history .t3 Documents Work .cursor .grok .pi .diagram-design .ssh .aws .postplan .miniplan .config/gh)
[ "${KEEP_CODEX:-}" = 1 ] || dirs+=(.codex)
for d in "${dirs[@]}" $(cd "$H" && ls -d .claude/skills-retired-* 2>/dev/null); do p="$(readlink -f "$H/$d" 2>/dev/null)"; [ -d "$p" ] && args+=(--tmpfs "$p"); done
for f in .claude/CLAUDE.md .claude/history.jsonl .codex/AGENTS.md .npmrc .git-credentials; do
  p="$(readlink -f "$H/$f" 2>/dev/null)"; [ -f "$p" ] || continue
  case "$p" in "$H/.agents"/*|"$H/Documents"/*) ;; "$H/.codex"/*) [ "${KEEP_CODEX:-}" = 1 ] && args+=(--ro-bind /dev/null "$p") ;; *) args+=(--ro-bind /dev/null "$p") ;; esac
done
args+=(--tmpfs "$ROOT" --bind "$T" /tmp --bind "$W" "$H/Documents/project" --chdir "$H/Documents/project" --unshare-pid --die-with-parent)
env -u CLAUDECODE -u CLAUDE_CODE_ENTRYPOINT bwrap "${args[@]}" "$@"
