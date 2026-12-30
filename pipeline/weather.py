"""Hourly rain and wind over Tripoli since 2012, from the Open-Meteo archive (ERA5).

    uv run pipeline/weather.py
"""
import json
from datetime import date, timedelta

import requests

from grid import CACHE

ARCHIVE = "https://archive-api.open-meteo.com/v1/archive"
RECENT = "https://api.open-meteo.com/v1/forecast"
WANT = "precipitation,wind_speed_10m,wind_direction_10m"
PLACE = {"latitude": 34.44, "longitude": 35.84, "hourly": WANT, "timezone": "UTC"}


def main():
    out = {}
    end = date.today() - timedelta(days=6)
    r = requests.get(ARCHIVE, params={**PLACE, "start_date": "2012-01-01", "end_date": end.isoformat()}, timeout=110)
    r.raise_for_status()
    parts = [r.json()["hourly"]]
    r = requests.get(RECENT, params={**PLACE, "past_days": 14, "forecast_days": 1}, timeout=60)
    r.raise_for_status()
    parts.append(r.json()["hourly"])
    for h in parts:
        for t, rain, speed, way in zip(h["time"], h["precipitation"], h["wind_speed_10m"], h["wind_direction_10m"]):
            if t not in out and speed is not None:
                out[t] = [rain or 0, speed, way]
    (CACHE / "weather.json").write_text(json.dumps(out))
    print(len(out), "hours", min(out), max(out))


if __name__ == "__main__":
    main()
