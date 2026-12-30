"""Checks what people are told, and that it reaches them once, against stand-ins for Telegram and Resend."""
import json
import os
import subprocess
import sys
import threading
from http.server import BaseHTTPRequestHandler, HTTPServer
from pathlib import Path

import pytest

ROOT = Path(__file__).parent.parent
sys.path.insert(0, str(ROOT / "pipeline"))
import alerts  # noqa: E402

PLACES = [{"id": "bahsas", "lon": 35.826, "lat": 34.41}, {"id": "mina", "lon": 35.8165, "lat": 34.45}]
fire = lambda d, z="other", n=1, x=35.826, y=34.41: {"d": d, "t": "2324", "x": x, "y": y, "p": 1, "n": n, "z": z}
water = lambda d, brown: {"date": d, "brown": brown, "murky": brown, "near": {"abu_ali": brown, "bahsas": 0}}


def test_only_brown_water_is_news():
    out = list(alerts.sea_alerts([water("2026-01-01", 50), water("2026-01-10", 2.9), water("2026-01-11", 3)], "2026-01-05"))
    assert [a["id"] for a in out] == ["sea-2026-01-11"]
    assert "Abou Ali" in out[0]["text"]["en"] and "Bahsas" not in out[0]["text"]["en"]


def test_a_day_of_fires_is_one_alert_and_the_plant_is_none():
    out = list(alerts.fire_alerts([fire("2026-01-02", "plant"), fire("2026-01-03", "highway"), fire("2026-01-03", "highway"), fire("2026-01-03", n=0)], PLACES, "2026-01-01"))
    assert [a["id"] for a in out] == ["fire-2026-01-03"]
    assert out[0]["title"]["en"] == "Heat seen by the sea highway and near Bahsas"
    assert "at night" not in out[0]["text"]["en"]


def test_heavy_rain_is_said_once_per_wet_spell():
    rain = lambda mm: {"time": ["2026-01-01", "2026-01-02", "2026-01-03"], "precipitation_sum": [90, mm, 90]}
    assert not list(alerts.rain_alerts(rain(19.9), "2026-01-01", []))
    assert not list(alerts.rain_alerts(rain(None), "2026-01-01", []))
    assert [a["id"] for a in alerts.rain_alerts(rain(20), "2026-01-01", [])] == ["rain-2026-01-02"]
    said = lambda d: [{"kind": "rain", "date": d}]
    assert not list(alerts.rain_alerts(rain(20), "2026-01-01", said("2025-12-30")))
    assert list(alerts.rain_alerts(rain(20), "2026-01-01", said("2025-12-29")))


def test_arabic_counts():
    assert [alerts.hectares(v) for v in (1, 2, 3, 11, 109)] == ["هكتار واحد", "هكتاران", "3 هكتارات", "11 هكتارًا", "109 هكتارات"]


have = pytest.mark.skipif(not (alerts.OUT / "alerts.json").exists(), reason="no results yet")


@have
def test_the_list_is_complete():
    kept = alerts.read("alerts.json")
    assert len({a["id"] for a in kept}) == len(kept)
    for a in kept:
        assert all(a[k][lang] for k in ("title", "text", "link") for lang in ("en", "ar"))
        assert a["kind"] == "rain" or (alerts.OUT / "alerts" / f"{a['id']}.jpg").exists()


@have
@pytest.mark.parametrize("telegram_works", [True, False])
def test_delivery(telegram_works):
    got = []

    class Stand(BaseHTTPRequestHandler):
        def answer(self):
            body = self.rfile.read(int(self.headers.get("Content-Length", 0)))
            got.append((self.path, body))
            ok = telegram_works or "/bot" not in self.path
            data = {"data": [{"name": "Eye alerts, English", "id": "e"}, {"name": "Eye alerts, Arabic", "id": "a"}]} if self.path.startswith("/segments") \
                else {"data": [{"id": 1}] if "segment_id=e" in self.path else []} if self.path.startswith("/contacts") else {"ok": ok}
            self.send_response(200 if ok else 400)
            self.end_headers()
            self.wfile.write(json.dumps(data).encode())

        do_GET = do_POST = answer
        log_message = lambda *a: None

    server = HTTPServer(("127.0.0.1", 0), Stand)
    threading.Thread(target=server.serve_forever, daemon=True).start()
    here = f"http://127.0.0.1:{server.server_port}"
    one = next(a for a in alerts.read("alerts.json") if a["kind"] == "sea")
    env = {**os.environ, "TELEGRAM_API": here, "RESEND_API": here, "TELEGRAM_BOT_TOKEN": "secret-token", "TELEGRAM_CHANNEL": "@x", "RESEND_API_KEY": "secret-key"}
    done = subprocess.run([sys.executable, str(ROOT / "scripts" / "send.py"), one["id"]], env=env, capture_output=True, text=True)
    server.shutdown()
    # a channel that is down is reported, and does not silence the other
    assert done.returncode == (0 if telegram_works else 1), done.stdout + done.stderr
    assert "secret" not in done.stdout + done.stderr
    photo = next(b for p, b in got if p.endswith("/sendPhoto"))
    assert b"image/jpeg" in photo and one["title"]["ar"].encode() in photo
    # only the language that has readers is mailed
    mails = [json.loads(b) for p, b in got if p == "/broadcasts"]
    assert [m["segment_id"] for m in mails] == ["e"]
    assert "{{{RESEND_UNSUBSCRIBE_URL}}}" in mails[0]["html"] and mails[0]["subject"] == one["title"]["en"]


@have
def test_captions_fit_telegram():
    sys.path.insert(0, str(ROOT / "scripts"))
    import re

    import send
    assert all(len(re.sub("<[^>]+>", "", send.message(a))) <= 1024 for a in alerts.read("alerts.json"))
