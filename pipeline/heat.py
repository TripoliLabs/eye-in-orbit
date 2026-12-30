"""Surface heat in summer, from Landsat 8 and 9.

    uv run pipeline/heat.py

Reads the surface temperature band from Microsoft's Planetary Computer (free, no
account), June to September, mid-morning. The heat sensor sees 100 m squares, so it
shows neighbourhoods, not single roofs. This is how hot the ground and roofs are,
not the air.
"""
import json
import os
from concurrent.futures import ThreadPoolExecutor

import numpy as np
import rasterio
import requests
from rasterio.enums import Resampling
from rasterio.vrt import WarpedVRT

from grid import CACHE, CRS, H, LAT0, TRANSFORM, W

os.environ.update(GDAL_DISABLE_READDIR_ON_OPEN="EMPTY_DIR", GDAL_HTTP_TIMEOUT="40", GDAL_HTTP_MAX_RETRY="4", GDAL_HTTP_RETRY_DELAY="1")
PC = "https://planetarycomputer.microsoft.com/api"
DIR = CACHE / "heat"


def search():
    r = requests.post(f"{PC}/stac/v1/search", timeout=90, json={
        "collections": ["landsat-c2-l2"],
        "intersects": {"type": "Point", "coordinates": [35.838, LAT0]},
        "datetime": "2013-01-01T00:00:00Z/2030-12-31T00:00:00Z",
        "query": {"platform": {"in": ["landsat-8", "landsat-9"]}, "eo:cloud_cover": {"lt": 60}},
        "limit": 1000,
    })
    r.raise_for_status()
    return [i for i in r.json()["features"]
            if i["properties"]["datetime"][5:7] in ("06", "07", "08", "09") and i["properties"]["landsat:wrs_path"] == "174"]


def fetch(item, token):
    day = item["properties"]["datetime"][:10]
    path = DIR / f"{day}.npz"
    if path.exists():
        return day, "kept"

    def read(asset, how):
        with rasterio.open(f"{item['assets'][asset]['href']}?{token}") as src, WarpedVRT(
            src, crs=CRS, transform=TRANSFORM, width=W, height=H, resampling=how) as vrt:
            return vrt.read(1)

    qa = read("qa_pixel", Resampling.nearest)
    bad = (qa & 0b11111) > 0  # fill, dilated cloud, cirrus, cloud, cloud shadow
    if bad.mean() > 0.4:
        return day, "cloudy"
    dn = read("lwir11", Resampling.bilinear)
    c = dn * 0.00341802 + 149.0 - 273.15
    c[bad | (dn == 0)] = np.nan
    np.savez_compressed(path, c=c.astype("float32"))
    return day, "clear"


def main():
    DIR.mkdir(parents=True, exist_ok=True)
    items = search()
    token = requests.get(f"{PC}/sas/v1/token/landsat-c2-l2", timeout=30).json()["token"]

    def safe(item):
        try:
            return fetch(item, token)
        except Exception as error:
            return item["properties"]["datetime"][:10], f"failed {str(error)[:120]}"

    with ThreadPoolExecutor(6) as pool:
        results = list(pool.map(safe, items))
    tally = {}
    for day, what in results:
        tally[what.split()[0]] = tally.get(what.split()[0], 0) + 1
        if what.startswith("failed"):
            print(day, what)
    print(len(items), "summer pictures", json.dumps(tally))


if __name__ == "__main__":
    main()
