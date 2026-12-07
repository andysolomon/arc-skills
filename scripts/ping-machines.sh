#!/usr/bin/env bash
# Ask every machine in scripts/machines.txt to fast-forward its global skills.
# A machine that does not answer is unreachable (asleep, or the agent is not
# installed yet). That is not a failure: its own timer syncs when it wakes.
# A machine that answers and then rejects the token or fails the sync is a failure.
#
#   ARC_SKILLS_SYNC_TOKEN=... bash scripts/ping-machines.sh
#   ARC_SKILLS_MACHINES=path  bash scripts/ping-machines.sh
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
MACHINES="${ARC_SKILLS_MACHINES:-$ROOT/scripts/machines.txt}"
TOKEN="${ARC_SKILLS_SYNC_TOKEN:-}"

if [ -z "$TOKEN" ]; then
  echo "ARC_SKILLS_SYNC_TOKEN is not set" >&2
  exit 1
fi
if [ ! -f "$MACHINES" ]; then
  echo "no machine list at $MACHINES" >&2
  exit 1
fi

ok=0
unreachable=0
failed=0
rows=""

add_row() { # id, result, detail
  rows="${rows}| ${1} | ${2} | ${3} |
"
  printf '%-12s %-14s %s\n' "$1" "$2" "$3"
}

while IFS="$(printf '\t')" read -r machine_id url _; do
  case "$machine_id" in
    "" | \#*) continue ;;
  esac
  url="${url%/}"
  body="$(mktemp)"
  set +e
  health_code="$(curl -sS --connect-timeout 8 --max-time 12 \
    -o "$body" -w '%{http_code}' "$url/health" 2>"$body.err")"
  health_status=$?
  set -e
  if [ "$health_status" -ne 0 ] || [ "$health_code" != "200" ]; then
    unreachable=$((unreachable + 1))
    add_row "$machine_id" "unreachable" "no agent on $url"
    rm -f "$body" "$body.err"
    continue
  fi
  if ! grep -q '"configured": true' "$body" && ! grep -q '"configured":true' "$body"; then
    failed=$((failed + 1))
    add_row "$machine_id" "not configured" "sync token is missing on the machine"
    rm -f "$body" "$body.err"
    continue
  fi
  set +e
  sync_code="$(curl -sS --connect-timeout 8 --max-time 180 \
    -o "$body" -w '%{http_code}' \
    -H "Authorization: Bearer $TOKEN" \
    -X POST "$url/v1/sync" 2>"$body.err")"
  sync_status=$?
  set -e
  if [ "$sync_status" -ne 0 ] || [ "$sync_code" != "200" ]; then
    failed=$((failed + 1))
    detail="$(head -c 300 "$body" 2>/dev/null || true)"
    [ -n "$detail" ] || detail="$(head -c 300 "$body.err" 2>/dev/null || true)"
    detail="${detail//$'\n'/ }"
    add_row "$machine_id" "failed" "${detail:-HTTP $sync_code}"
  else
    ok=$((ok + 1))
    add_row "$machine_id" "synced" "global skills match main"
  fi
  rm -f "$body" "$body.err"
done <"$MACHINES"

echo "--- $ok synced, $unreachable unreachable, $failed failed"
if [ -n "${GITHUB_STEP_SUMMARY:-}" ]; then
  {
    echo "### Skill sync"
    echo
    echo "| Machine | Result | Detail |"
    echo "| --- | --- | --- |"
    printf '%s' "$rows"
    echo
    echo "Unreachable means the machine was asleep or the agent is not installed yet. It syncs from its own timer when it wakes."
  } >>"$GITHUB_STEP_SUMMARY"
fi

[ "$failed" -eq 0 ]
