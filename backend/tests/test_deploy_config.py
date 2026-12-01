import os
import re
import shlex
import socket
import subprocess
import sys
import time
import urllib.request
from pathlib import Path

UNIT = Path(__file__).resolve().parents[2] / "deploy" / "momo.service"
FORWARDED_IP = "203.0.113.7"


def _exec_start() -> str:
    # ExecStart may continue over several lines with a trailing backslash.
    lines = UNIT.read_text(encoding="utf-8").splitlines()
    start = next(i for i, line in enumerate(lines) if line.startswith("ExecStart="))
    parts = []
    for line in lines[start:]:
        parts.append(line.removesuffix("\\").strip())
        if not line.rstrip().endswith("\\"):
            break
    return " ".join(parts).removeprefix("ExecStart=")


def test_unit_does_not_trust_forwarded_headers():
    # #62: consent v3 promises we do not store participants' IP addresses. uvicorn trusts proxy
    # headers by default (from 127.0.0.1, where cloudflared connects from), so the flag is required.
    exec_start = _exec_start()
    assert "--no-proxy-headers" in exec_start
    assert not re.search(r"--proxy-headers", exec_start)
    assert "forwarded-allow-ips" not in exec_start


def test_unit_listens_on_localhost_only_and_runs_unprivileged():
    assert "--host 127.0.0.1" in _exec_start()
    assert re.search(r"^User=momo$", UNIT.read_text(encoding="utf-8"), re.MULTILINE)


def _free_port() -> int:
    with socket.socket() as sock:
        sock.bind(("127.0.0.1", 0))
        return sock.getsockname()[1]


def _access_log(tmp_path: Path, args: list[str]) -> str:
    """Run uvicorn with the unit's arguments, send a forwarded request, return its output."""
    port = _free_port()
    # Replace the venv's uvicorn path and the unit's port; keep every other flag as is.
    port_at = args.index("--port")
    args = [*args[:port_at], "--port", str(port), *args[port_at + 2 :]]
    env = {**os.environ, "KANA_DATA_DIR": str(tmp_path / "data")}
    log = tmp_path / "uvicorn.log"
    with log.open("wb") as out:
        proc = subprocess.Popen(
            [sys.executable, "-m", "uvicorn", *args],
            env=env,
            cwd=tmp_path,  # no backend/.env is picked up
            stdout=out,
            stderr=subprocess.STDOUT,
        )
        try:
            request = urllib.request.Request(
                f"http://127.0.0.1:{port}/api/health", headers={"X-Forwarded-For": FORWARDED_IP}
            )
            deadline = time.monotonic() + 30
            while True:
                try:
                    with urllib.request.urlopen(request, timeout=2) as response:
                        assert response.status == 200
                    break
                except OSError:
                    assert proc.poll() is None, log.read_text(errors="replace")
                    assert time.monotonic() < deadline, "uvicorn did not start in time"
                    time.sleep(0.2)
        finally:
            proc.terminate()
            try:
                proc.wait(timeout=10)
            except subprocess.TimeoutExpired:
                proc.kill()
                proc.wait()
    return log.read_text(errors="replace")


def _uvicorn_args() -> list[str]:
    tokens = shlex.split(_exec_start())
    assert tokens[0].endswith("/uvicorn")
    return tokens[1:]


def test_configured_uvicorn_does_not_log_forwarded_address(tmp_path):
    output = _access_log(tmp_path, _uvicorn_args())
    assert FORWARDED_IP not in output
    assert "127.0.0.1" in output and "GET /api/health" in output


def test_negative_control_default_uvicorn_logs_forwarded_address(tmp_path):
    # Proves the test above can detect the problem: without the flag uvicorn trusts 127.0.0.1.
    args = [a for a in _uvicorn_args() if a != "--no-proxy-headers"]
    assert FORWARDED_IP in _access_log(tmp_path, args)
