"""Downloads the city out of every usable Sentinel-2 picture.

    uv run pipeline/sentinel2.py [first-date] [last-date]

Reads the open archive on AWS through Earth Search; no account is needed. For each
pass it first reads only the scene map (cloud, shadow, water), over our box. If the
box is clear enough it then reads the colours. Results are kept in cache/s2, so a
second run only fetches what is new.
"""
import json
import os
import sys
import time
from concurrent.futures import ThreadPoolExecutor
from datetime import date

import numpy as np
import rasterio
import requests
from rasterio.enums import Resampling
from rasterio.vrt import WarpedVRT

from grid import CACHE, CRS, H, LAT0, TRANSFORM, W, disc

os.environ.update(
    GDAL_DISABLE_READDIR_ON_OPEN="EMPTY_DIR",
    CPL_VSIL_CURL_ALLOWED_EXTENSIONS=".tif",
    GDAL_HTTP_TIMEOUT="40",
    GDAL_HTTP_MAX_RETRY="4",
    GDAL_HTTP_RETRY_DELAY="1",
    GDAL_HTTP_MULTIPLEX="YES",
)
API = "https://earth-search.aws.element84.com/v1/search"
BANDS = {"blue": 10, "green": 10, "red": 10, "nir": 10, "swir16": 20, "swir22": 20}
MAX_SCENE_CLOUD = 80   # % over the whole 110 km scene; above this the city is hopeless
MAX_CITY_CLOUD = 0.35  # share of our box; the analyses are stricter still
DIR = CACHE / "s2"
CITY = disc(35.835, 34.438, 4200)


def search(first, last):
    body = {
        "collections": ["sentinel-2-l2a"],
        "intersects": {"type": "Point", "coordinates": [35.835, LAT0]},
        "datetime": f"{first}T00:00:00Z/{last}T23:59:59Z",
        "query": {"eo:cloud_cover": {"lt": MAX_SCENE_CLOUD}},
        "limit": 200,
    }
    found = []
    while True:
        r = requests.post(API, json=body, timeout=60)
        r.raise_for_status()
        page = r.json()
        found += page["features"]
        nxt = [l for l in page.get("links", []) if l["rel"] == "next"]
        if not nxt or not page["features"]:
            return found
        body = nxt[0]["body"]


def read(item, asset, how):
    href = item["assets"][asset]["href"]
    for attempt in range(3):
        try:
            with rasterio.open(href) as src, WarpedVRT(
                src, crs=CRS, transform=TRANSFORM, width=W, height=H, resampling=how
            ) as vrt:
                return vrt.read(1)
        except rasterio.errors.RasterioIOError:
            if attempt == 2:
                raise
            time.sleep(2)


def scale(item, asset):
    """Digital number to reflectance. The archive already removed ESA's 2022 offset
    from most files and says so per picture, so follow what each picture declares."""
    band = (item["assets"][asset].get("raster:bands") or [{}])[0]
    offset = band.get("offset", 0) or 0
    if item["properties"].get("earthsearch:boa_offset_applied"):
        offset = 0
    return band.get("scale", 0.0001), offset


def already_removed(dn, k, offset):
    """Some pictures (six in early 2025) say the offset is still in when it is not.
    Taking it off twice pushes the dark sea and green fields below zero, which light
    can never be, so more than 5% below zero means the label is wrong."""
    seen = dn[dn > 0]
    return bool(offset < 0 and seen.size and (seen * k + offset <= 0).mean() > 0.05)


def fetch(day, items):
    path = DIR / f"{day}.npz"
    note = DIR / f"{day}.json"
    if note.exists():
        return day, "kept"
    best = None
    for item in sorted(items, key=lambda i: ("36SYD" not in i["id"], i["id"])):
        scl = read(item, "scl", Resampling.nearest)
        if (scl > 0).mean() > 0.985:
            best = item, scl
            break
    if best is None:
        note.write_text(json.dumps({"date": day, "usable": False, "why": "partial"}))
        return day, "partial"
    item, scl = best
    cloud = np.isin(scl, (8, 9, 10))
    city, box = float(cloud[CITY].mean()), float(cloud.mean())
    info = {"date": day, "id": item["id"], "time": item["properties"]["datetime"],
            "city_cloud": round(city, 4), "box_cloud": round(box, 4), "usable": box <= MAX_CITY_CLOUD}
    if info["usable"]:
        out = {"scl": scl.astype("uint8")}
        raw = {band: read(item, band, Resampling.bilinear).astype("float32") for band in BANDS}
        mislabelled = already_removed(raw["blue"], *scale(item, "blue"))
        for band, dn in raw.items():
            k, o = scale(item, band)
            o = 0 if mislabelled else o
            out[band] = np.clip((dn * k + o) * 10000, 0, 20000).astype("uint16")
        info["scale"] = scale(item, "red")
        info["mislabelled"] = mislabelled
        info["offset_applied"] = item["properties"].get("earthsearch:boa_offset_applied")
        info["baseline"] = item["properties"].get("s2:processing_baseline")
        np.savez_compressed(path, **out)
    note.write_text(json.dumps(info))
    return day, "clear" if info["usable"] else "cloudy"


def main(first="2015-06-01", last=None):
    last = last or date.today().isoformat()
    DIR.mkdir(parents=True, exist_ok=True)
    years = range(int(first[:4]), int(last[:4]) + 1)
    spans = [(max(first, f"{y}-01-01"), min(last, f"{y}-12-31")) for y in years]
    with ThreadPoolExecutor(6) as pool:
        found = [i for part in pool.map(lambda s: search(*s), spans) for i in part]
    days = {}
    for item in found:
        if not item["assets"]["scl"]["href"].endswith(".tif"):
            continue  # a few passes only exist in a paid bucket
        days.setdefault(item["properties"]["datetime"][:10], []).append(item)
    print(f"{len(found)} pictures on {len(days)} days", flush=True)
    tally, start, failed = {}, time.time(), []

    def safe(pair):
        try:
            return fetch(*pair)
        except Exception as error:  # one bad file must not stop the rest
            return pair[0], f"failed: {error}"

    with ThreadPoolExecutor(int(os.environ.get("WORKERS", 14))) as pool:
        for n, (day, result) in enumerate(pool.map(safe, sorted(days.items(), reverse=True)), 1):
            key = result.split(":")[0]
            tally[key] = tally.get(key, 0) + 1
            if key == "failed":
                failed.append((day, result))
            if n % 50 == 0:
                print(f"{n}/{len(days)} {tally} {time.time() - start:.0f}s", flush=True)
    print("done", tally, f"{time.time() - start:.0f}s")
    for day, why in failed:
        print(day, why[:200])
    if failed and len(failed) > len(days) * 0.1:
        sys.exit("too many pictures failed")


if __name__ == "__main__":
    main(*sys.argv[1:])
