"""Night light over Tripoli, month by month since 2012.

    uv run pipeline/nights.py

Reads NASA's Black Marble (moonlight and cloud removed) as published by GIBS. GIBS
serves it as a grey picture whose shades stand for brightness, so each shade is
turned back into a number with NASA's own colour table. That table stops at 38.2
nW/cm2/sr: anything brighter reads as 38.2.
"""
import io
import json
import re
import sys
from concurrent.futures import ThreadPoolExecutor
from datetime import date, timedelta

import numpy as np
from PIL import Image

from grid import CACHE
from net import get

TILE = "https://gibs.earthdata.nasa.gov/wmts/epsg4326/best/VIIRS_{s}_GapFilled_BRDF_Corrected_DayNightBand_Radiance/default/{d}/500m/7/24/95.png"
TABLE = "https://gibs.earthdata.nasa.gov/colormaps/v1.3/VIIRS_DayNightBand_At_Sensor_Radiance.xml"
DEG = 2.25 / 512
TILE_W, TILE_N = -180 + 95 * 2.25, 90 - 24 * 2.25
C0, C1 = int((35.755 - TILE_W) / DEG), int((35.905 - TILE_W) / DEG) + 1
R0, R1 = int((TILE_N - 34.500) / DEG), int((TILE_N - 34.390) / DEG) + 1
STEP = 3  # every third night is plenty for a monthly median
CAP = 38.2


def table():
    path = CACHE / "night-table.json"
    if not path.exists():
        xml = get(TABLE).text
        pairs = {}
        for rgb, lo in re.findall(r'<ColorMapEntry rgb="(\d+),\d+,\d+" transparent="false"[^>]*?value="[\[(]([\d.]+)', xml):
            pairs[int(rgb)] = float(lo)
        path.write_text(json.dumps(pairs))
    pairs = {int(k): v for k, v in json.loads(path.read_text()).items()}
    grey = np.full(256, np.nan)
    known = sorted(pairs)
    grey[known[0]:] = np.interp(np.arange(known[0], 256), known, [pairs[k] for k in known])
    return grey


def night(sat, day, grey):
    r = get(TILE.format(s=sat, d=day))
    if r is None:
        return None
    im = np.array(Image.open(io.BytesIO(r.content)).convert("RGBA"))[R0:R1, C0:C1]
    value = grey[im[..., 0]]
    value[im[..., 3] == 0] = np.nan
    return value


def month(sat, year, mon, grey, pool):
    path = CACHE / "nights" / f"{sat}-{year}-{mon:02d}.npy"
    if path.exists():
        return path
    start = date(year, mon, 1)
    end = date(year + mon // 12, mon % 12 + 1, 1)
    days = [start + timedelta(i) for i in range(1, (end - start).days, STEP)]
    days = [d for d in days if d < date.today()]
    got = [n for n in pool.map(lambda d: night(sat, d.isoformat(), grey), days) if n is not None]
    if len(got) < 4:
        return None
    with np.errstate(all="ignore"):
        out = np.nanmedian(np.stack(got), 0).astype("float32")
    if end <= date.today():
        np.save(path, out)
    else:
        np.save(CACHE / "nights" / f"{sat}-{year}-{mon:02d}-part.npy", out)
    return path


def main(sat="SNPP", first="2012", last=None):
    (CACHE / "nights").mkdir(parents=True, exist_ok=True)
    grey, today = table(), date.today()
    with ThreadPoolExecutor(10) as pool, ThreadPoolExecutor(3) as months:
        jobs = [(y, m) for y in range(int(first), int(last or today.year) + 1) for m in range(1, 13) if date(y, m, 1) <= today]
        got = list(months.map(lambda j: month(sat, *j, grey, pool), jobs))
    print(sat, first, last, sum(g is not None for g in got), "of", len(jobs), "months")


if __name__ == "__main__":
    main(*sys.argv[1:])
