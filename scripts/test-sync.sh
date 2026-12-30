#!/usr/bin/env bash
# Proves the sync agent rejects a missing token, accepts the right one, and that
# ping-machines treats an asleep machine as unreachable and a failed sync as an error.
# Also proves sync-global links a skill into a fresh home from a local git repo.
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
tmp="$(mktemp -d)"
trap 'kill "$agent_pid" 2>/dev/null || true; rm -rf "$tmp"' EXIT

fail() { echo "FAIL $*"; exit 1; }

# Machine list names the four hosts the workflow pings.
for id in omarchy quattro mac-mini macbook; do
  grep -q "^${id}	https://" "$ROOT/scripts/machines.txt" || fail "machines.txt is missing $id"
done

token="test-token"
printf '%s\n' "$token" >"$tmp/token"
marker="$tmp/synced"
cat >"$tmp/sync-ok.sh" <<EOF
#!/bin/sh
echo synced >"$marker"
EOF
chmod +x "$tmp/sync-ok.sh"

ARC_SKILLS_SYNC_BIND=127.0.0.1 \
ARC_SKILLS_SYNC_PORT=18766 \
ARC_SKILLS_SYNC_TOKEN_FILE="$tmp/token" \
ARC_SKILLS_SYNC_BIN="$tmp/sync-ok.sh" \
  python3 "$ROOT/scripts/sync-agent.py" >"$tmp/agent.log" 2>&1 &
agent_pid=$!
for _ in 1 2 3 4 5 6 7 8 9 10; do
  grep -q 'listening' "$tmp/agent.log" && break
  sleep 0.1
done
grep -q 'listening' "$tmp/agent.log" || fail "agent did not start: $(cat "$tmp/agent.log")"

health="$(curl -sS --max-time 5 http://127.0.0.1:18766/health)"
printf '%s' "$health" | grep -q '"configured": true' || printf '%s' "$health" | grep -q '"configured":true' \
  || fail "health did not report configured: $health"

code="$(curl -sS -o "$tmp/noauth" -w '%{http_code}' --max-time 5 -X POST http://127.0.0.1:18766/v1/sync)"
[ "$code" = "401" ] || fail "missing token returned $code"

code="$(curl -sS -o "$tmp/bad" -w '%{http_code}' --max-time 5 \
  -H 'Authorization: Bearer wrong' -X POST http://127.0.0.1:18766/v1/sync)"
[ "$code" = "401" ] || fail "wrong token returned $code"

code="$(curl -sS -o "$tmp/good" -w '%{http_code}' --max-time 5 \
  -H "Authorization: Bearer $token" -X POST http://127.0.0.1:18766/v1/sync)"
[ "$code" = "200" ] || fail "right token returned $code: $(cat "$tmp/good")"
[ -f "$marker" ] || fail "sync command did not run"

# Unreachable host is not a failure. A host that returns 500 is.
printf 'asleep\thttp://127.0.0.1:1\nup\thttp://127.0.0.1:18766\n' >"$tmp/machines"
ARC_SKILLS_SYNC_TOKEN="$token" ARC_SKILLS_MACHINES="$tmp/machines" \
  bash "$ROOT/scripts/ping-machines.sh" >"$tmp/ping.out"
grep -q 'asleep *unreachable' "$tmp/ping.out" || fail "asleep machine was not unreachable: $(cat "$tmp/ping.out")"
grep -q 'up *synced' "$tmp/ping.out" || fail "live machine was not synced: $(cat "$tmp/ping.out")"

python3 - <<PY &
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
class H(BaseHTTPRequestHandler):
    def log_message(self, *args):
        pass
    def do_GET(self):
        body = b'{"ok": true, "configured": true}'
        self.send_response(200)
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)
    def do_POST(self):
        self.send_response(500)
        self.send_header("Content-Length", "4")
        self.end_headers()
        self.wfile.write(b"boom")
ThreadingHTTPServer(("127.0.0.1", 18767), H).serve_forever()
PY
bad_pid=$!
trap 'kill "$agent_pid" "$bad_pid" 2>/dev/null || true; rm -rf "$tmp"' EXIT
ready=0
for _ in $(seq 1 50); do
  if curl -sf --max-time 1 http://127.0.0.1:18767/health >/dev/null; then
    ready=1
    break
  fi
  sleep 0.1
done
[ "$ready" -eq 1 ] || fail "mock 500 server did not start on 127.0.0.1:18767"
printf 'bad\thttp://127.0.0.1:18767\n' >"$tmp/bad-machines"
set +e
ARC_SKILLS_SYNC_TOKEN="$token" ARC_SKILLS_MACHINES="$tmp/bad-machines" \
  bash "$ROOT/scripts/ping-machines.sh" >"$tmp/bad.out"
bad_status=$?
set -e
[ "$bad_status" -ne 0 ] || fail "a failed sync was treated as success: $(cat "$tmp/bad.out")"
grep -q 'bad *failed' "$tmp/bad.out" || fail "failed sync was not reported: $(cat "$tmp/bad.out")"

# A local repo stands in for GitHub. The published clone must link the skill.
fixture="$tmp/fixture"
mkdir -p "$fixture/scripts" "$fixture/arc-demo"
cp "$ROOT/scripts/install.sh" "$fixture/scripts/install.sh"
printf '%s\n' '---' 'name: arc-demo' 'description: test skill' '---' >"$fixture/arc-demo/SKILL.md"
git -C "$fixture" init -q -b main
git -C "$fixture" config user.email test@example.com
git -C "$fixture" config user.name test
git -C "$fixture" add .
git -C "$fixture" commit -q -m 'fixture'
home="$tmp/home"
mkdir -p "$home"
HOME="$home" ARC_SKILLS_REPO="$fixture" ARC_SKILLS_CLONE="$home/.agents/src/arc-skills" \
  ARC_SKILLS_SYNC_LOCK="$home/sync.lock" \
  bash "$ROOT/scripts/sync-global.sh" >"$tmp/sync.out"
[ -L "$home/.agents/skills/arc-demo" ] || fail "agents skill was not linked"
[ -L "$home/.claude/skills/arc-demo" ] || fail "claude skill was not linked"
[ -L "$home/.cursor/skills/arc-demo" ] || fail "cursor skill was not linked"
target="$(readlink -f "$home/.agents/skills/arc-demo")"
expected="$(readlink -f "$home/.agents/src/arc-skills/arc-demo")"
case "$target" in
  "$expected") ;;
  *) fail "skill does not point at the published clone: $target (expected $expected)" ;;
esac

echo "PASS machine sync"
