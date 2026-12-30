"""Writes the results again as tables and maps that open in Excel, QGIS and the like.

    uv run pipeline/export.py

Everything lands in public/data/download/, with one zip of it all.
"""
import csv
import io
import json
import zipfile

from grid import OUT
from places import NEIGHBOURHOODS

DOWN = OUT / "download"
SATS = {"snpp": "Suomi NPP", "noaa20": "NOAA-20"}
AREAS = {"highway": "by the sea highway", "landfill": "landfill", "plant": "Deir Ammar power plant", "other": "elsewhere"}
read = lambda name: json.loads((OUT / name).read_text())
NAMES = {i: (en, ar) for i, en, ar, *_ in NEIGHBOURHOODS}

README = """Eye in orbit: Tripoli, Lebanon, from space
https://eye.tripolilabs.com

Free to use. Please credit "Eye in orbit, TripoliLabs".
Contains modified Copernicus Sentinel data. Fires and night lights: NASA. Heat: USGS and NASA.
sensor-places.csv uses building heights from GlobalBuildingAtlas (CC BY-NC 4.0), so it is for non-commercial use.
How every number is made, and what it can't tell you:
https://github.com/TripoliLabs/eye-in-orbit/blob/main/docs/method.md

sea.csv             Every day when both river mouths were free of cloud. Areas in hectares. cloudy_ha does
                    not include brown_ha. rain_5_days_mm is the rain in the five days before the picture.
sea-outlines.geojson  The outline of that water, on days with enough of it to draw.
fires.csv           Every hot spot seen by two satellites since 2012. power_mw is how strongly it glowed.
                    A place is right to within a few hundred metres. From 2018 there are two satellites,
                    so count days, or one satellite, when you compare years. wind_from is in degrees.
small-fires.csv     Places that glowed like a small open fire by day. Not confirmed by another satellite.
night-lights.csv    Light leaving the city by month, in nW/cm2/sr. at_limit_percent is the share of the
                    city that was brighter than the scale can show.
green.csv           Green share of the land within 4.5 km of the centre, by year.
land.geojson        Green lost, newly green, and sea that became land.
heat.csv            Summer surface heat of each neighbourhood against the city average, in degrees C.
sensor-places.csv   Where another air sensor would tell the most. Each part is a rank from 0 to 100.
pictures.csv        The pictures shown on the site, with links.
"""


def table(name, head, rows):
    text = io.StringIO()
    w = csv.writer(text, lineterminator="\n")
    w.writerow(head)
    w.writerows(rows)
    # The mark at the start makes Excel read the Arabic names correctly.
    (DOWN / name).write_text("\ufeff" + text.getvalue(), encoding="utf-8")
    return len(rows)


def shapes(name, features):
    (DOWN / name).write_text(json.dumps({"type": "FeatureCollection", "features": [
        {"type": "Feature", "properties": p, "geometry": g} for g, p in features if g]}, separators=(",", ":")))
    return len(features)


def main():
    DOWN.mkdir(parents=True, exist_ok=True)
    sea, fires, nights, land, heat, spots = (read(f"{n}.json") for n in ("sea", "fires", "nights", "land", "heat", "spots"))
    cloudy = lambda d: round(max(0, d["murky"] - d["brown"]), 1)
    rows = {
        "sea.csv": table("sea.csv", ["date", "brown_ha", "cloudy_ha", "brown_near_abu_ali_ha", "brown_near_bahsas_ha", "rain_5_days_mm"],
                         [[d["date"], d["brown"], cloudy(d), d["near"]["abu_ali"], d["near"]["bahsas"], d["rain5"]] for d in sea["days"]]),
        "fires.csv": table("fires.csv", ["date", "time_utc", "latitude", "longitude", "power_mw", "at_night", "area", "satellite", "wind_kmh", "wind_from"],
                           [[f["d"], f"{f['t'][:2]}:{f['t'][2:]}", f["y"], f["x"], f["p"], "yes" if f["n"] else "no", AREAS[f["z"]], SATS[f["s"]], *f.get("w", ["", ""])] for f in fires["rows"]]),
        "small-fires.csv": table("small-fires.csv", ["date", "latitude", "longitude", "pixels_20m"], [[f["d"], f["y"], f["x"], f["n"]] for f in read("flames.json")["rows"]]),
        "night-lights.csv": table("night-lights.csv", ["month", "light", "at_limit_percent"], [[m["month"], m["light"], m["capped"]] for m in nights["months"]]),
        "green.csv": table("green.csv", ["year", "green_percent"], list(land["share_by_year"].items())),
        "heat.csv": table("heat.csv", ["neighbourhood", "neighbourhood_ar", "degrees_from_average", "green_percent"],
                          [[*NAMES[h["id"]], h["delta"], h["green"]] for h in heat["hoods"]]),
        "sensor-places.csv": table("sensor-places.csv", ["rank", "near", "near_ar", "latitude", "longitude", "score", "buildings", "heat", "lack_of_green", "burning_nearby"],
                                   [[i, *NAMES[s["near"]], s["lat"], s["lon"], s["score"], s["people"], s["heat"], s["bare"], s["fires"]] for i, s in enumerate(spots["spots"], 1)]),
        "pictures.csv": table("pictures.csv", ["date", "cloud_percent", "link"],
                              [[p["d"], p["c"], f"https://eye.tripolilabs.com/data/pictures/{p['d']}.webp"] for p in read("pictures.json")]),
        "sea-outlines.geojson": shapes("sea-outlines.geojson", [(d.get(f"{k}_shape"), {"date": d["date"], "kind": word, "hectares": d[k]})
                                                               for d in sea["days"] for k, word in (("murky", "brown or cloudy"), ("brown", "brown")) if d.get(f"{k}_shape")]),
        "land.geojson": shapes("land.geojson", [(land["lost"], {"kind": "green lost", "hectares": land["lost_ha"]}), (land["gained"], {"kind": "newly green", "hectares": land["gained_ha"]}),
                                               (land["new_land"], {"kind": "sea that became land", "hectares": land["new_land_ha"]})]),
    }
    (DOWN / "README.txt").write_text(README)
    pack = DOWN / "eye-in-orbit.zip"
    with zipfile.ZipFile(pack, "w", zipfile.ZIP_DEFLATED, compresslevel=9) as z:
        for name in ("README.txt", *rows):
            z.write(DOWN / name, f"eye-in-orbit/{name}")
    (OUT / "downloads.json").write_text(json.dumps({"zip_kb": round(pack.stat().st_size / 1024), "rows": rows}))
    print("download:", rows, f"zip {pack.stat().st_size / 1024:.0f} kB")


if __name__ == "__main__":
    main()
