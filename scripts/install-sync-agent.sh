#!/usr/bin/env bash
# Install the sync agent on this machine: a loopback listener, a tailnet-only
# Tailscale serve on port 8488, and a timer that syncs when the machine wakes
# even if it missed the merge ping.
#
#   bash scripts/install-sync-agent.sh
#
# The same token has to be on every machine and in the GitHub secret
# ARC_SKILLS_SYNC_TOKEN. On the second machine, pass the token from the first:
#
#   ARC_SKILLS_SYNC_TOKEN="$(cat ~/.config/arc-skills/sync-token)" bash scripts/install-sync-agent.sh
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
SHARE="${HOME}/.local/share/arc-skills-sync"
TOKEN_DIR="${HOME}/.config/arc-skills"
TOKEN_FILE="${ARC_SKILLS_SYNC_TOKEN_FILE:-$TOKEN_DIR/sync-token}"
LOCAL_PORT="${ARC_SKILLS_SYNC_PORT:-8766}"
HTTPS_PORT="${ARC_SKILLS_SYNC_HTTPS_PORT:-8488}"
PATH="/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin:${PATH:-}"

mkdir -p "$SHARE" "$TOKEN_DIR" "${HOME}/.local/bin"
install -m 0755 "$ROOT/scripts/sync-global.sh" "$SHARE/sync-global.sh"
install -m 0755 "$ROOT/scripts/sync-agent.py" "$SHARE/sync-agent.py"

if [ -n "${ARC_SKILLS_SYNC_TOKEN:-}" ]; then
  umask 077
  printf '%s\n' "$ARC_SKILLS_SYNC_TOKEN" >"$TOKEN_FILE"
elif [ ! -s "$TOKEN_FILE" ]; then
  umask 077
  openssl rand -hex 32 >"$TOKEN_FILE"
  echo "wrote a new sync token to $TOKEN_FILE"
  echo "set the GitHub secret ARC_SKILLS_SYNC_TOKEN to that file, and install the same token on the other machines"
fi
chmod 600 "$TOKEN_FILE"

if ! command -v tailscale >/dev/null; then
  echo "tailscale is not installed" >&2
  exit 1
fi
if ! command -v python3 >/dev/null; then
  echo "python3 is not installed" >&2
  exit 1
fi

# Do not touch a serve port that already belongs to something else.
if tailscale serve status 2>/dev/null | grep -q ":${HTTPS_PORT} "; then
  if ! tailscale serve status 2>/dev/null | awk -v port="$HTTPS_PORT" -v dest="127.0.0.1:${LOCAL_PORT}" '
      $0 ~ ":" port " " { show = 1; next }
      show && /proxy/ { found = index($0, dest); exit (found ? 0 : 1) }
      show && $0 !~ /^\|/ { exit 1 }
    '
  then
    echo "tailscale serve port ${HTTPS_PORT} is already used by something else" >&2
    exit 1
  fi
else
  tailscale serve --bg --yes --https="$HTTPS_PORT" "http://127.0.0.1:${LOCAL_PORT}"
fi

case "$(uname -s)" in
  Linux)
    unit_dir="${HOME}/.config/systemd/user"
    mkdir -p "$unit_dir"
    cat >"$unit_dir/arc-skills-sync-agent.service" <<EOF
[Unit]
Description=arc-skills global sync agent

[Service]
Environment=PATH=/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin
Environment=ARC_SKILLS_SYNC_BIND=127.0.0.1
Environment=ARC_SKILLS_SYNC_PORT=${LOCAL_PORT}
Environment=ARC_SKILLS_SYNC_TOKEN_FILE=${TOKEN_FILE}
ExecStart=$(command -v python3) ${SHARE}/sync-agent.py
Restart=on-failure
RestartSec=2

[Install]
WantedBy=default.target
EOF
    cat >"$unit_dir/arc-skills-sync.service" <<EOF
[Unit]
Description=arc-skills global sync

[Service]
Type=oneshot
Environment=PATH=/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin
ExecStart=${SHARE}/sync-global.sh
EOF
    cat >"$unit_dir/arc-skills-sync.timer" <<EOF
[Unit]
Description=Catch up global skills when this machine was asleep for a merge

[Timer]
# OnStartupSec counts from when this user's systemd starts, which can be long
# after boot; OnBootSec had already passed by then, so the timer never fired.
# OnCalendar uses wall-clock time, so a run missed while asleep or off runs on wake.
OnStartupSec=2min
OnCalendar=*-*-* 00/6:00:00
Persistent=true

[Install]
WantedBy=timers.target
EOF
    systemctl --user daemon-reload
    systemctl --user enable --now arc-skills-sync-agent.service
    systemctl --user enable arc-skills-sync.timer
    # Restart so a reinstall picks up a changed schedule.
    systemctl --user restart arc-skills-sync.timer
    ;;
  Darwin)
    agent_dir="${HOME}/Library/LaunchAgents"
    mkdir -p "$agent_dir"
    python="$(command -v python3)"
    cat >"$agent_dir/dev.arc-skills.sync-agent.plist" <<EOF
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key><string>dev.arc-skills.sync-agent</string>
  <key>ProgramArguments</key>
  <array>
    <string>${python}</string>
    <string>${SHARE}/sync-agent.py</string>
  </array>
  <key>EnvironmentVariables</key>
  <dict>
    <key>PATH</key><string>/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin</string>
    <key>ARC_SKILLS_SYNC_BIND</key><string>127.0.0.1</string>
    <key>ARC_SKILLS_SYNC_PORT</key><string>${LOCAL_PORT}</string>
    <key>ARC_SKILLS_SYNC_TOKEN_FILE</key><string>${TOKEN_FILE}</string>
  </dict>
  <key>RunAtLoad</key><true/>
  <key>KeepAlive</key><true/>
  <key>StandardOutPath</key><string>${HOME}/Library/Logs/arc-skills-sync-agent.log</string>
  <key>StandardErrorPath</key><string>${HOME}/Library/Logs/arc-skills-sync-agent.log</string>
</dict>
</plist>
EOF
    cat >"$agent_dir/dev.arc-skills.sync.plist" <<EOF
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key><string>dev.arc-skills.sync</string>
  <key>ProgramArguments</key>
  <array>
    <string>${SHARE}/sync-global.sh</string>
  </array>
  <key>EnvironmentVariables</key>
  <dict>
    <key>PATH</key><string>/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin</string>
  </dict>
  <key>StartInterval</key><integer>21600</integer>
  <key>RunAtLoad</key><true/>
  <key>StandardOutPath</key><string>${HOME}/Library/Logs/arc-skills-sync.log</string>
  <key>StandardErrorPath</key><string>${HOME}/Library/Logs/arc-skills-sync.log</string>
</dict>
</plist>
EOF
    launchctl bootout "gui/$(id -u)/dev.arc-skills.sync-agent" 2>/dev/null || true
    launchctl bootout "gui/$(id -u)/dev.arc-skills.sync" 2>/dev/null || true
    launchctl bootstrap "gui/$(id -u)" "$agent_dir/dev.arc-skills.sync-agent.plist"
    launchctl bootstrap "gui/$(id -u)" "$agent_dir/dev.arc-skills.sync.plist"
    launchctl enable "gui/$(id -u)/dev.arc-skills.sync-agent"
    launchctl enable "gui/$(id -u)/dev.arc-skills.sync"
    ;;
  *)
    echo "unsupported OS $(uname -s)" >&2
    exit 1
    ;;
esac

echo "sync agent listening on 127.0.0.1:${LOCAL_PORT}, served on tailnet port ${HTTPS_PORT}"
