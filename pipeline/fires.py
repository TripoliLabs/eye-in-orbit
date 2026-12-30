"""Collects every hot spot the VIIRS instruments saw around Tripoli.

    uv run pipeline/fires.py

Finished years come from NASA FIRMS' yearly files for Lebanon. The current year has
no such file yet, so it is read day by day from NASA GIBS. Neither needs an account.
"""
import csv
import io
import json
from concurrent.futures import ThreadPoolExecutor
from datetime import date, timedelta

import mapbox_vector_tile

from grid import CACHE, EAST, NORTH, SOUTH, WEST
from net import get

FIRMS = "https://firms.modaps.eosdis.nasa.gov/data/country/{s}/{y}/{s}_{y}_Lebanon.csv"
GIBS = "https://gibs.earthdata.nasa.gov/wmts/epsg4326/best/VIIRS_{s}_Thermal_Anomalies_375m_All/default/{d}/500m/7/24/95.mvt"
SATS = {"snpp": ("viirs-snpp", "SNPP", 2012), "noaa20": ("viirs-jpss1", "NOAA20", 2018)}
DIR = CACHE / "fires"
TILE = 2.25  # degrees across one GIBS tile at this zoom
TILE_W, TILE_N = -180 + 95 * TILE, 90 - 24 * TILE


def inside(lon, lat):
    return WEST <= lon <= EAST and SOUTH <= lat <= NORTH


def year_file(sat, year):
    path = DIR / f"{sat}-{year}.json"
    if path.exists():
        return json.loads(path.read_text())
    r = get(FIRMS.format(s=SATS[sat][0], y=year))
    if r is None:
        return None
    rows = [
        dict(date=x["acq_date"], time=x["acq_time"].zfill(4), lon=float(x["longitude"]), lat=float(x["latitude"]),
             frp=float(x["frp"]), confidence=x["confidence"], night=x["daynight"] == "N", sat=sat)
        for x in csv.DictReader(io.StringIO(r.text))
        if inside(float(x["longitude"]), float(x["latitude"]))
    ]
    path.write_text(json.dumps(rows))
    return rows


def parse_tile(raw, sat, day):
    rows = []
    for layer in mapbox_vector_tile.decode(raw, default_options={"y_coord_down": True}).values():
        n = layer["extent"]
        for f in layer["features"]:
            p, g = f["properties"], f["geometry"]
            if g["type"] != "Point":
                continue
            lon = float(p.get("LONGITUDE", TILE_W + g["coordinates"][0] / n * TILE))
            lat = float(p.get("LATITUDE", TILE_N - g["coordinates"][1] / n * TILE))
            if inside(lon, lat):
                rows.append(dict(date=str(p.get("ACQ_DATE", day))[:10], time=str(p.get("ACQ_TIME", "")).replace(":", "").zfill(4),
                                 lon=lon, lat=lat, frp=float(p.get("FRP", 0)), confidence=str(p.get("CONFIDENCE", "")),
                                 night=str(p.get("DAYNIGHT", "")) == "N", sat=sat))
    return rows


def day_tile(sat, day):
    path = DIR / "days" / f"{sat}-{day}.json"
    if path.exists():
        return json.loads(path.read_text())
    r = get(GIBS.format(s=SATS[sat][1], d=day))
    if r is None:  # the satellite has no data that day
        return None
    rows = parse_tile(r.content, sat, day)
    if day < (date.today() - timedelta(days=3)).isoformat():  # recent days still change
        path.write_text(json.dumps(rows))
    return rows


def main():
    (DIR / "days").mkdir(parents=True, exist_ok=True)
    today = date.today()
    rows, seen = [], {}
    jobs = [(s, y) for s, (_, _, since) in SATS.items() for y in range(since, today.year + 1)]
    with ThreadPoolExecutor(8) as pool:
        for (sat, year), got in zip(jobs, pool.map(lambda j: year_file(*j), jobs)):
            if got is None:
                start = date(year, 1, 1)
                days = [(start + timedelta(i)).isoformat() for i in range((min(today, date(year, 12, 31)) - start).days + 1)]
                parts = list(pool.map(lambda d: day_tile(sat, d), days))
                got = [r for p in parts if p for r in p]
                seen[f"{sat}-{year}"] = [sum(p is not None for p in parts), len(days)]
            print(sat, year, len(got), "detections", seen.get(f"{sat}-{year}", ""), flush=True)
            rows += got
    (CACHE / "fires.json").write_text(json.dumps({"rows": rows, "coverage": seen}))


if __name__ == "__main__":
    main()
