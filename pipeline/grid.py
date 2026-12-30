"""The one grid every measurement shares.

Web Mercator, so a layer drops straight onto a web map, with pixels sized to be
10 m on the ground at Tripoli's latitude. One pixel is therefore 100 m2.
"""
import math
from pathlib import Path

import numpy as np
from rasterio.transform import from_origin

ROOT = Path(__file__).resolve().parent.parent
CACHE = ROOT / "cache"
OUT = ROOT / "public" / "data"

WEST, SOUTH, EAST, NORTH = 35.755, 34.390, 35.905, 34.500
LAT0 = (SOUTH + NORTH) / 2
R = 6378137.0
PX = 10 / math.cos(math.radians(LAT0))
CRS = "EPSG:3857"


def merc(lon, lat):
    return R * math.radians(lon), R * math.log(math.tan(math.pi / 4 + math.radians(lat) / 2))


X0, _y0 = merc(WEST, SOUTH)
_x1, Y1 = merc(EAST, NORTH)
W = round((_x1 - X0) / PX)
H = round((Y1 - _y0) / PX)
TRANSFORM = from_origin(X0, Y1, PX, PX)
X1, Y0 = X0 + W * PX, Y1 - H * PX
HA = 0.01  # hectares in a pixel


def to_px(lon, lat):
    """Column and row (as floats) of a place."""
    x, y = merc(lon, lat)
    return (x - X0) / PX, (Y1 - y) / PX


def to_lonlat(col, row):
    x, y = X0 + col * PX, Y1 - row * PX
    return math.degrees(x / R), math.degrees(2 * math.atan(math.exp(y / R)) - math.pi / 2)


def bounds():
    w, n = to_lonlat(0, 0)
    e, s = to_lonlat(W, H)
    return [round(v, 6) for v in (w, s, e, n)]


def disc(lon, lat, metres):
    """Every pixel within a distance of a place."""
    c, r = to_px(lon, lat)
    yy, xx = np.ogrid[:H, :W]
    return (xx + 0.5 - c) ** 2 + (yy + 0.5 - r) ** 2 <= (metres / 10) ** 2
