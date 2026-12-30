"""Delivers alerts to every channel that has been set up.

    python3 scripts/send.py sea-2026-12-30 fire-2026-10-21     sends these
    python3 scripts/send.py --show sea-2026-12-30              only prints them
    python3 scripts/send.py --check                            says which channels work

Telegram needs TELEGRAM_BOT_TOKEN and TELEGRAM_CHANNEL (@name).
Email needs RESEND_API_KEY. Resend keeps the addresses and handles people who leave.
Uses only what comes with Python.
"""
import json
import os
import sys
import time
import urllib.error
import urllib.parse
import urllib.request
import uuid
from html import escape
from pathlib import Path

DATA = Path(__file__).resolve().parent.parent / "public" / "data"
SEGMENT = {"en": "Eye alerts, English", "ar": "Eye alerts, Arabic"}
SENDER = {"en": "Eye in orbit <alerts@send.tripolilabs.com>", "ar": "طرابلس من الفضاء <alerts@send.tripolilabs.com>"}
REPLY = "hello@tripolilabs.com"
MORE = {"en": "See it on the map", "ar": "شاهدها على الخريطة"}
LEAVE = {"en": "Stop these emails", "ar": "أوقف هذه الرسائل"}


def call(url, body=None, headers=None, tries=3):
    """The answer as JSON. Waits and tries again when a service is busy, never when it says no."""
    headers = {"User-Agent": "eye-in-orbit", **(headers or {})}
    for turn in range(tries):
        try:
            with urllib.request.urlopen(urllib.request.Request(url, body, headers), timeout=40) as r:
                return json.load(r)
        except urllib.error.HTTPError as e:
            text = e.read().decode(errors="replace")[:300]
            if e.code != 429 or turn == tries - 1:
                raise RuntimeError(f"{e.code}: {text}") from None  # the address holds the key, so it stays out
        time.sleep(5 * (turn + 1))


# ---- Telegram: one channel, both languages in each message ----
def telegram(method, fields, photo=None):
    api = os.environ.get("TELEGRAM_API", "https://api.telegram.org")
    url = f"{api}/bot{os.environ['TELEGRAM_BOT_TOKEN']}/{method}"
    if not photo:
        return call(url, urllib.parse.urlencode(fields).encode())
    line = uuid.uuid4().hex
    parts = [f'--{line}\r\nContent-Disposition: form-data; name="{k}"\r\n\r\n{v}\r\n'.encode() for k, v in fields.items()]
    parts += [f'--{line}\r\nContent-Disposition: form-data; name="photo"; filename="{photo.name}"\r\nContent-Type: image/jpeg\r\n\r\n'.encode(), photo.read_bytes(), f"\r\n--{line}--\r\n".encode()]
    return call(url, b"".join(parts), {"Content-Type": f"multipart/form-data; boundary={line}"})


def message(a):
    one = lambda lang: f'<b>{escape(a["title"][lang])}</b>\n{escape(a["text"][lang])}\n<a href="{escape(a["link"][lang])}">{MORE[lang]}</a>'
    return f"{one('ar')}\n\n{one('en')}"


def to_telegram(a):
    fields = {"chat_id": os.environ["TELEGRAM_CHANNEL"], "parse_mode": "HTML"}
    photo = DATA / "alerts" / f"{a['id']}.jpg"
    if photo.exists():
        telegram("sendPhoto", {**fields, "caption": message(a)}, photo)
    else:
        telegram("sendMessage", {**fields, "text": message(a), "link_preview_options": '{"is_disabled":true}'})


# ---- Email: each person gets only their language ----
def resend(path, body=None):
    api = os.environ.get("RESEND_API", "https://api.resend.com")
    return call(api + path, json.dumps(body).encode() if body else None, {"Authorization": f"Bearer {os.environ['RESEND_API_KEY']}", "Content-Type": "application/json"})


def letter(a, lang):
    way = "rtl" if lang == "ar" else "ltr"
    picture = f'<img src="{a["image"]}" alt="" width="600" style="display:block;width:100%;height:auto;margin:0 0 24px">' if a.get("image") else ""
    return (f'<!doctype html><html lang="{lang}" dir="{way}"><body style="margin:0;background:#fff;color:#0c2231;font:17px/1.6 Arial,sans-serif">'
            f'<div dir="{way}" style="max-width:600px;margin:0 auto;padding:24px 20px">{picture}<h1 style="font-size:26px;line-height:1.3;margin:0 0 12px">{escape(a["title"][lang])}</h1>'
            f'<p style="margin:0 0 24px">{escape(a["text"][lang])}</p><p style="margin:0 0 40px"><a href="{escape(a["link"][lang])}" style="display:inline-block;padding:12px 24px;border-radius:99px;background:#f08a2c;color:#0c2231;font-weight:bold;text-decoration:none">{MORE[lang]}</a></p>'
            f'<p style="font-size:14px;color:#405767;margin:0"><a href="{{{{{{RESEND_UNSUBSCRIBE_URL}}}}}}" style="color:#405767">{LEAVE[lang]}</a></p></div></body></html>')


def to_email(a):
    ids = {s["name"]: s["id"] for s in resend("/segments?limit=100")["data"]}
    for lang, name in SEGMENT.items():
        if name not in ids or not resend(f"/contacts?segment_id={ids[name]}&limit=1")["data"]:
            print(f"  nobody gets {lang} emails yet")
            continue
        resend("/broadcasts", {"segment_id": ids[name], "from": SENDER[lang], "reply_to": REPLY, "subject": a["title"][lang], "name": f"{a['id']} {lang}", "html": letter(a, lang), "send": True})


WAYS = {"telegram": ("TELEGRAM_BOT_TOKEN", to_telegram), "email": ("RESEND_API_KEY", to_email)}


def main(args):
    if args == ["--check"]:
        if os.environ.get("TELEGRAM_BOT_TOKEN"):
            chat = telegram("getChat", {"chat_id": os.environ["TELEGRAM_CHANNEL"]})["result"]
            me = telegram("getMe", {})["result"]
            role = telegram("getChatMember", {"chat_id": os.environ["TELEGRAM_CHANNEL"], "user_id": me["id"]})["result"]
            print("telegram:", chat["title"], "| the bot may post:", bool(role.get("can_post_messages")))
        if os.environ.get("RESEND_API_KEY"):
            print("email:", [(d["name"], d["status"]) for d in resend("/domains?limit=100")["data"]], [s["name"] for s in resend("/segments?limit=100")["data"]])
        return 0
    show = "--show" in args
    alerts = {a["id"]: a for a in json.loads((DATA / "alerts.json").read_text())}
    failed = 0
    for a in (alerts[i] for i in args if i != "--show"):
        if show:
            print(message(a), "\n")
            continue
        for way, (key, send) in WAYS.items():
            if not os.environ.get(key):
                continue
            try:  # one channel that is down must not silence the others
                send(a)
                print("sent", a["id"], "to", way)
            except Exception as e:
                failed += 1
                print(f"::error::{a['id']} did not reach {way}: {e}")
    return 1 if failed else 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
