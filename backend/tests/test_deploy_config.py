import re
from pathlib import Path

UNIT = Path(__file__).resolve().parents[2] / "deploy" / "momo.service"


def _exec_start() -> str:
    # ExecStart may continue over several lines with a trailing backslash.
    lines = UNIT.read_text(encoding="utf-8").splitlines()
    start = next(i for i, line in enumerate(lines) if line.startswith("ExecStart="))
    parts = []
    for line in lines[start:]:
        parts.append(line.removesuffix("\\").strip())
        if not line.rstrip().endswith("\\"):
            break
    return " ".join(parts)


def test_unit_does_not_trust_forwarded_headers():
    # #62: consent v3 promises we do not store participants' IP addresses. With proxy headers
    # uvicorn would put the real client IP (X-Forwarded-For) into the access log / journal.
    exec_start = _exec_start()
    assert "--proxy-headers" not in exec_start
    assert "forwarded-allow-ips" not in exec_start


def test_unit_listens_on_localhost_only_and_runs_unprivileged():
    assert "--host 127.0.0.1" in _exec_start()
    assert re.search(r"^User=momo$", UNIT.read_text(encoding="utf-8"), re.MULTILINE)
