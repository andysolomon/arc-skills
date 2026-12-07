#!/usr/bin/env python3
"""Local sync agent for arc-skills.

Binds to 127.0.0.1. `scripts/install-sync-agent.sh` publishes it on the tailnet
with `tailscale serve` (tailnet only, not a public funnel).

  GET  /health     open. Reports whether a sync token is configured.
  POST /v1/sync    requires `Authorization: Bearer <token>` and runs sync-global.sh.
"""

from __future__ import annotations

import hmac
import json
import os
import subprocess
import sys
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path


def token_file() -> Path:
    override = os.environ.get("ARC_SKILLS_SYNC_TOKEN_FILE")
    if override:
        return Path(override)
    return Path.home() / ".config" / "arc-skills" / "sync-token"


def read_token() -> str:
    path = token_file()
    if not path.is_file():
        return ""
    return path.read_text(encoding="utf-8").strip()


def sync_bin() -> str:
    override = os.environ.get("ARC_SKILLS_SYNC_BIN")
    if override:
        return override
    return str(Path(__file__).with_name("sync-global.sh"))


class Handler(BaseHTTPRequestHandler):
    server_version = "arc-skills-sync"

    def log_message(self, fmt: str, *args: object) -> None:
        sys.stderr.write("%s - %s\n" % (self.address_string(), fmt % args))

    def _send(self, status: int, payload: dict) -> None:
        body = json.dumps(payload).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def do_GET(self) -> None:  # noqa: N802
        if self.path.rstrip("/") != "/health":
            self._send(404, {"ok": False, "error": "not found"})
            return
        self._send(200, {"ok": True, "configured": bool(read_token())})

    def do_POST(self) -> None:  # noqa: N802
        try:
            self._sync()
        except Exception as exc:
            self._send(500, {"ok": False, "error": str(exc)})

    def _sync(self) -> None:
        if self.path.rstrip("/") != "/v1/sync":
            self._send(404, {"ok": False, "error": "not found"})
            return
        # Drain the body so the client can finish the request. The sync always
        # fast-forwards main; it does not trust a ref from the caller.
        length = int(self.headers.get("Content-Length", "0") or "0")
        if length:
            self.rfile.read(min(length, 65536))
        expected = read_token()
        if not expected:
            self._send(503, {"ok": False, "error": "sync token is not installed"})
            return
        presented = self.headers.get("Authorization", "")
        prefix = "Bearer "
        got = presented[len(prefix) :] if presented.startswith(prefix) else ""
        if not got or not hmac.compare_digest(got, expected):
            self._send(401, {"ok": False, "error": "unauthorized"})
            return
        try:
            completed = subprocess.run(
                ["bash", sync_bin()],
                check=False,
                stdout=subprocess.PIPE,
                stderr=subprocess.STDOUT,
                text=True,
                timeout=300,
            )
        except subprocess.TimeoutExpired as exc:
            log = ((exc.stdout or "") + (exc.stderr or ""))[-8000:]
            self._send(500, {"ok": False, "error": "sync timed out", "log": log})
            return
        log = (completed.stdout or "")[-8000:]
        if completed.returncode != 0:
            self._send(500, {"ok": False, "error": "sync failed", "log": log})
            return
        self._send(200, {"ok": True, "log": log})


def main() -> None:
    host = os.environ.get("ARC_SKILLS_SYNC_BIND", "127.0.0.1")
    if host not in ("127.0.0.1", "::1", "localhost"):
        print(f"refusing to bind {host}; this agent stays on loopback", file=sys.stderr)
        sys.exit(1)
    port = int(os.environ.get("ARC_SKILLS_SYNC_PORT", "8766"))
    httpd = ThreadingHTTPServer((host, port), Handler)
    print(f"listening {host}:{port}", flush=True)
    httpd.serve_forever()


if __name__ == "__main__":
    main()
