"""Decides what people should be told, and writes it in both languages with a picture.

    uv run pipeline/alerts.py            looks at the last two weeks and at tomorrow's rain
    uv run pipeline/alerts.py 365        looks back further, to fill an empty list

Everything lands in public/data/alerts.json and public/data/alerts/. scripts/send.py
delivers it. An alert that is already in the list is never made again, so it can't be
sent twice.
"""
import json
import os
import sys
from datetime import date, datetime, timedelta, timezone
from html import escape

from PIL import Image, ImageDraw

from grid import OUT, to_px
from net import get
from places import NEIGHBOURHOODS

SITE = "https://eye.tripolilabs.com/"
KEEP = 60         # alerts in the list and the feeds
BROWN = 3         # hectares, as everywhere on the site
RAIN = 20         # mm in a day: about six times a year
PAUSE = 3         # days before heavy rain is news again
FORECAST = "https://api.open-meteo.com/v1/forecast"

NAMES = {i: (en, ar) for i, en, ar, *_ in NEIGHBOURHOODS}
MONTHS = ("January February March April May June July August September October November December".split(),
          ["كانون الثاني", "شباط", "آذار", "نيسان", "أيار", "حزيران", "تموز", "آب", "أيلول", "تشرين الأول", "تشرين الثاني", "كانون الأول"])
read = lambda name: json.loads((OUT / name).read_text())


def say(day, lang):
    d = date.fromisoformat(day)
    return f"{d.day} {MONTHS[lang][d.month - 1]} {d.year}"


def hectares(v):
    """Arabic has its own word for one, two, three to ten, and more."""
    v = round(v)
    return "هكتار واحد" if v == 1 else "هكتاران" if v == 2 else f"{v} {'هكتارات' if 3 <= v % 100 <= 10 else 'هكتارًا'}"


def join(words, lang):
    return (" and " if lang == 0 else " و").join(words)


def closest(x, y, places):
    return NAMES[min(places, key=lambda p: ((p["lon"] - x) * 91.8) ** 2 + ((p["lat"] - y) * 110.9) ** 2)["id"]]


def note(kind, day, chapter, titles, texts):
    return {"id": f"{kind}-{day}", "kind": kind, "date": day, "link": {"en": f"{SITE}map/#{chapter}", "ar": f"{SITE}ar/map/#{chapter}"},
            "title": dict(zip(("en", "ar"), titles)), "text": dict(zip(("en", "ar"), texts))}


def sea_alerts(days, since):
    for d in days:
        if d["date"] < since or d["brown"] < BROWN:
            continue
        where = [w for k, w in (("abu_ali", ("near the mouth of the Abou Ali river", "قرب مصبّ نهر أبو علي")), ("bahsas", ("near Bahsas", "قرب البحصاص"))) if d["near"][k] >= 1]
        en, ar = (f", {join([w[0] for w in where], 0)}", f"، {join([w[1] for w in where], 1)}") if where else ("", "")
        yield note("sea", d["date"], "sea", (f"Brown water in the sea: {round(d['brown'])} hectares", f"مياه بنّية في البحر: {hectares(d['brown'])}"),
                   (f"Seen from space on {say(d['date'], 0)}{en}. The colour can't tell us what is in the water.",
                    f"رُصدت من الفضاء في {say(d['date'], 1)}{ar}. لا يكفي اللون لنعرف ما الذي في المياه."))


def fire_alerts(rows, places, since):
    """One alert a day, however many places were hot. Heat at the power plant is no news."""
    by_day = {}
    for r in rows:
        if r["d"] >= since and r["z"] != "plant":
            by_day.setdefault(r["d"], []).append(r)
    for day, seen in sorted(by_day.items()):
        spots = {}
        for r in seen:
            name = {"highway": ("by the sea highway", "قرب الأوتوستراد البحري"), "landfill": ("at the landfill", "عند المكبّ")}.get(r["z"])
            if not name:
                en, ar = closest(r["x"], r["y"], places)
                name = (f"near {en}", f"قرب {ar}")
            spots[name] = 1
        night = all(r["n"] for r in seen)
        yield note("fire", day, "fires", (f"Heat seen {join([s[0] for s in spots], 0)}", f"حرارة {join([s[1] for s in spots], 1)}"),
                   (f"A satellite saw something very hot there on {say(day, 0)}{', at night' if night else ''}. It may be a fire. The satellite can't tell us what is burning, and the place can be a few hundred metres off.",
                    f"رصد قمر صناعي حرارة عالية هناك في {say(day, 1)}{'، ليلًا' if night else ''}. قد يكون حريقًا. لا يستطيع القمر أن يحدّد ما الذي يحترق، وقد يبعد المكان الفعلي بضع مئات الأمتار."))


def rain_alerts(forecast, today, old):
    """Only for tomorrow, and not again during the same wet spell."""
    day = (date.fromisoformat(today) + timedelta(1)).isoformat()
    mm = dict(zip(forecast["time"], forecast["precipitation_sum"])).get(day) or 0
    recent = (date.fromisoformat(day) - timedelta(PAUSE)).isoformat()
    if mm < RAIN or any(a["kind"] == "rain" and a["date"] >= recent for a in old):
        return
    yield note("rain", day, "sea", (f"Heavy rain expected tomorrow: about {round(mm)} mm", f"أمطار غزيرة متوقّعة غدًا: نحو {round(mm)} ملم"),
               (f"Rain like this can carry brown water into the sea. If you want to take a water sample, wait until the rain stops on {say(day, 0)}, and stay clear of the river and the waves.",
                f"قد تحمل أمطار كهذه مياهًا بنّية إلى البحر. إن أردت أن تأخذ عيّنة من المياه، فانتظر حتى يتوقّف المطر في {say(day, 1)}، وابتعد عن النهر والأمواج."))


def rings(shape):
    parts = [shape["coordinates"]] if shape["type"] == "Polygon" else shape["coordinates"]
    return [[to_px(*p) for p in ring] for part in parts for ring in part]


def picture(alert, sea, rows, pictures):
    """A piece of the satellite picture with the place marked, 1200 by 800."""
    if alert["kind"] == "rain":
        return
    day = alert["date"]
    if alert["kind"] == "sea":
        base, lines, dots = day, rings(next(d for d in sea if d["date"] == day)["brown_shape"]), []
        middle, wide = to_px(35.838, 34.4365), 960
    else:
        far = lambda p: abs(date.fromisoformat(p["d"]) - date.fromisoformat(day)).days + (90 if p["c"] > 5 else 0)
        base, lines = min(pictures, key=far)["d"], []
        dots = [to_px(r["x"], r["y"]) for r in rows if r["d"] == day and r["z"] != "plant"]
        xs, ys = zip(*dots)
        middle = (min(xs) + max(xs)) / 2, (min(ys) + max(ys)) / 2
        wide = max(420, (max(xs) - min(xs)) * 1.4, (max(ys) - min(ys)) * 2.1)
    image = Image.open(OUT / "pictures" / f"{base}.webp").convert("RGB")
    wide = min(wide, image.width, image.height * 1.5)
    left = min(max(0, middle[0] - wide / 2), image.width - wide)
    top = min(max(0, middle[1] - wide / 3), image.height - wide / 1.5)
    k = 2400 / wide  # drawn at twice the size, for smooth lines
    out = image.resize((2400, 1600), Image.LANCZOS, box=(left, top, left + wide, top + wide / 1.5))
    pen = ImageDraw.Draw(out)
    at = lambda p: ((p[0] - left) * k, (p[1] - top) * k)
    for ring in lines:
        pen.line([at(p) for p in ring], fill="#ffc38a", width=9, joint="curve")
    for p in dots:
        x, y = at(p)
        r = 20 * k  # 200 metres, about how far off the place can be
        pen.ellipse((x - r - 6, y - r - 6, x + r + 6, y + r + 6), outline="#fff", width=24)
        pen.ellipse((x - r, y - r, x + r, y + r), outline="#f08a2c", width=12)
    (OUT / "alerts").mkdir(exist_ok=True)
    out.resize((1200, 800), Image.LANCZOS).save(OUT / "alerts" / f"{alert['id']}.jpg", quality=84, optimize=True)
    alert["image"] = f"{SITE}data/alerts/{alert['id']}.jpg"


def feed(alerts, lang):
    """An Atom feed, which every news reader understands."""
    title = {"en": "Eye in orbit: alerts for Tripoli", "ar": "طرابلس من الفضاء: التنبيهات"}[lang]
    items = "".join(
        f"<entry><id>{SITE}#{a['id']}</id><title>{escape(a['title'][lang])}</title><updated>{a['made']}</updated><link href=\"{escape(a['link'][lang])}\"/>"
        f"<content type=\"html\">{escape(body(a, lang))}</content></entry>\n" for a in alerts)
    home = SITE + ("ar/" if lang == "ar" else "")
    return (f'<?xml version="1.0" encoding="utf-8"?>\n<feed xmlns="http://www.w3.org/2005/Atom" xml:lang="{lang}"><id>{home}</id><title>{title}</title>'
            f'<updated>{alerts[0]["made"] if alerts else "2026-12-30T00:00:00Z"}</updated><link href="{home}"/><link rel="self" href="{SITE}data/alerts/{lang}.xml"/>'
            f"<author><name>TripoliLabs</name></author>\n{items}</feed>\n")


def body(a, lang):
    picture = f'<p><img src="{a["image"]}" alt="" width="600"></p>' if a.get("image") else ""
    return f'<div dir="{"rtl" if lang == "ar" else "ltr"}">{picture}<p>{escape(a["text"][lang])}</p></div>'


def main(back=14):
    now = datetime.now(timezone.utc)
    today = now.date().isoformat()
    since = (now.date() - timedelta(back)).isoformat()
    path = OUT / "alerts.json"
    old = json.loads(path.read_text()) if path.exists() else []
    known = {a["id"] for a in old}
    sea, rows, places, pictures = read("sea.json")["days"], read("fires.json")["rows"], read("meta.json")["places"], read("pictures.json")
    found = [*sea_alerts(sea, since), *fire_alerts(rows, places, since)]
    try:
        r = get(FORECAST, params={"latitude": 34.44, "longitude": 35.84, "daily": "precipitation_sum", "timezone": "Asia/Beirut", "forecast_days": 3})
        found += rain_alerts(r.json()["daily"], today, old)
    except Exception as e:  # tomorrow's rain must never hold up the rest
        print("no forecast today:", e)
    new = [a for a in found if a["id"] not in known]
    for a in new:
        a["made"] = now.strftime("%Y-%m-%dT%H:%M:%SZ") if back <= 14 else f"{a['date']}T15:00:00Z"
        picture(a, sea, rows, pictures)
    alerts = sorted(new + old, key=lambda a: (a["made"], a["date"]), reverse=True)[:KEEP]
    path.write_text(json.dumps(alerts, ensure_ascii=False, indent=1))
    (OUT / "alerts").mkdir(exist_ok=True)
    for lang in ("en", "ar"):
        (OUT / "alerts" / f"{lang}.xml").write_text(feed(alerts, lang))
    keep = {a["id"] for a in alerts}
    for f in (OUT / "alerts").glob("*.jpg"):
        if f.stem not in keep:
            f.unlink()
    print(len(new), "new alerts:", *(a["id"] for a in new))
    if out := os.environ.get("GITHUB_OUTPUT"):
        with open(out, "a") as f:
            f.write(f"alerts={' '.join(a['id'] for a in new)}\n")


if __name__ == "__main__":
    main(*map(int, sys.argv[1:2]))
