"""A server that stumbles must not stop the daily update."""
import subprocess
import threading
from http.server import BaseHTTPRequestHandler, HTTPServer
from pathlib import Path

import pytest

import net


@pytest.fixture
def server(monkeypatch):
    monkeypatch.setattr(net.time, "sleep", lambda s: None)
    seen, answers = [], []

    class Stand(BaseHTTPRequestHandler):
        def answer(self):
            self.rfile.read(int(self.headers.get("Content-Length", 0)))
            seen.append(self.command)
            self.send_response(answers.pop(0) if answers else 200)
            self.end_headers()
            self.wfile.write(b"{}")

        do_GET = do_POST = answer

        def log_message(self, *a):
            pass

    s = HTTPServer(("127.0.0.1", 0), Stand)
    threading.Thread(target=s.serve_forever, daemon=True).start()
    yield f"http://127.0.0.1:{s.server_port}/", seen, answers
    s.shutdown()


def test_tries_again(server):
    url, seen, answers = server
    answers += [504, 429, 503]
    assert net.get(url, json={"a": 1}).json() == {}
    assert seen == ["POST"] * 4
    assert net.get(url).json() == {} and seen[-1] == "GET"


def test_gives_up_in_the_end(server):
    url, seen, answers = server
    answers += [504] * 9
    with pytest.raises(net.requests.HTTPError):
        net.get(url)
    assert len(seen) == 5


@pytest.mark.parametrize("down,goes_on", [("heat.py", True), ("nights.py", True), ("sentinel2.py", False), ("fires.py", False)])
def test_slow_sources_do_not_stop_the_rest(tmp_path, down, goes_on):
    """Runs the real script with a stand-in for uv, in which one source is down."""
    (tmp_path / "scripts").mkdir()
    (tmp_path / "bin").mkdir()
    script = tmp_path / "scripts" / "update.sh"
    script.write_text((Path(__file__).parent.parent / "scripts" / "update.sh").read_text())
    uv = tmp_path / "bin" / "uv"
    uv.write_text(f'#!/bin/sh\necho "$2" >> {tmp_path}/ran\ncase "$2" in *{down}) exit 1;; esac\n')
    uv.chmod(0o755)
    done = subprocess.run(["bash", script], env={"PATH": f"{tmp_path}/bin:/usr/bin:/bin"}, capture_output=True, text=True)
    assert (done.returncode == 0) == goes_on
    assert ("pipeline/alerts.py" in (tmp_path / "ran").read_text()) == goes_on
    assert ("::warning::" in done.stdout) == goes_on
