"""Turns everything in cache/ into the small files the website reads.

    uv run pipeline/analyse.py

Every number on the site comes from here. The rules are written next to the code
that applies them, and docs/method.md explains them in plain words.
"""
import json
import math
import struct
import sys
import warnings
from collections import defaultdict
from concurrent.futures import ProcessPoolExecutor
from datetime import datetime, timedelta, timezone

import numpy as np
from PIL import Image
from rasterio.features import shapes
from scipy import ndimage as nd
from shapely.geometry import mapping, shape
from shapely import transform as remap
from shapely.ops import unary_union

import nights as night_module
from grid import CACHE, H, HA, OUT, ROOT, TRANSFORM, W, bounds, disc, to_lonlat, to_px
from net import get
from places import HOT, NEIGHBOURHOODS, RIVER_MOUTHS

warnings.filterwarnings("ignore", "All-NaN")  # spots under cloud in every picture stay empty on purpose

S2 = CACHE / "s2"
CLOUDY = (3, 8, 9, 10)          # shadow, cloud, probable cloud, thin cloud
BAD = (0, 1, 3, 8, 9, 10, 11)
MURKY = 0.03                    # red reflectance above that spot's own normal
MIN_PATCH = 300                 # pixels (3 ha); smaller patches are waves and boats
WORKERS = 6


def load(day, *bands):
    z = np.load(S2 / f"{day}.npz")
    return [z[b] if b == "scl" else z[b].astype("float32") / 1e4 for b in bands]


def index(year_from=2017):
    rows = [json.loads(p.read_text()) for p in sorted(S2.glob("*.json"))]
    return [r for r in rows if r.get("usable") and r["date"] >= str(year_from)]


def save(name, data):
    path = OUT / name
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(data, ensure_ascii=False, separators=(",", ":")))


def km(lon1, lat1, lon2, lat2):
    return math.hypot((lon1 - lon2) * 111.32 * math.cos(math.radians(34.44)), (lat1 - lat2) * 110.94)


def outline(mask, tolerance=8, min_px=0):
    """GeoJSON of the true pixels, lightly smoothed."""
    polys = [shape(g) for g, v in shapes(mask.astype("uint8"), mask=mask, transform=TRANSFORM) if v]
    polys = [p for p in polys if p.area >= min_px * TRANSFORM.a ** 2]
    if not polys:
        return None
    merged = unary_union(polys).simplify(tolerance)
    R = 6378137.0

    def back(xy):
        lon = np.degrees(xy[:, 0] / R)
        lat = np.degrees(2 * np.arctan(np.exp(xy[:, 1] / R)) - np.pi / 2)
        return np.round(np.column_stack([lon, lat]), 5)

    return mapping(remap(merged, back))


# ---- weather -------------------------------------------------------------------

WEATHER = {}


def weather():
    if not WEATHER:
        WEATHER.update(json.loads((CACHE / "weather.json").read_text()))
    return WEATHER


def rain_before(when, hours):
    w = weather()
    return round(sum(w.get((when - timedelta(hours=h)).strftime("%Y-%m-%dT%H:00"), [0])[0] for h in range(hours)), 1)


# ---- land and sea ---------------------------------------------------------------

def _wet(day):
    green, nir, swir, scl = load(day, "green", "nir", "swir16", "scl")
    v = ((green - nir) / (green + nir + 1e-4) > 0.0) & (swir < 0.06)
    return np.where(np.isin(scl, CLOUDY + (0, 1)), 2, v).astype("uint8")


def water_mask(days, pool):
    """Water on most of the clear looks at that spot."""
    wet, seen = np.zeros((H, W), "uint16"), np.zeros((H, W), "uint16")
    for v in pool.map(_wet, days):
        wet += v == 1
        seen += v != 2
    mask = wet > seen * 0.5
    lab, _ = nd.label(mask)
    return lab == np.bincount(lab[mask]).argmax()  # the sea, not ponds and pools


def _red_over_glint(day):
    red, swir, scl = load(day, "red", "swir16", "scl")
    v = red - swir  # sun glint and foam brighten both bands alike, mud only the red
    v[np.isin(scl, CLOUDY)] = np.nan
    return v.astype("float16")


def patches(mask):
    lab, _ = nd.label(nd.binary_opening(mask, iterations=2))
    keep = np.flatnonzero(np.bincount(lab.ravel()) >= MIN_PATCH)
    return np.isin(lab, keep[keep > 0])


def area(mask):
    return round(float(mask.sum() * HA), 1)


def sea_day(args):
    row, sea_path, base_path = args
    day = row["date"]
    sea, base = np.load(sea_path), np.load(base_path)
    red, green, blue, swir, scl = load(day, "red", "green", "blue", "swir16", "scl")
    cloud = nd.binary_dilation(np.isin(scl, CLOUDY) | (swir > 0.08), iterations=6)
    lift = red - swir - base
    # Haze and thin smoke are bluish; river mud, stirred sand and algae are not.
    murky = patches((lift > MURKY) & (green - blue > 0.005) & sea & ~cloud)
    # Brown is the mud itself: nearly as much red as green.
    brown = patches(murky & (red - swir > 0.8 * (green - swir)))
    out = {"date": day, "murky": area(murky), "brown": area(brown), "near": {}, "seen": {}}
    for name, (lon, lat) in RIVER_MOUTHS.items():
        zone = disc(lon, lat, 2500) & sea
        out["seen"][name] = round(float((zone & ~cloud).sum() / zone.sum()), 2)
        out["near"][name] = area(brown & zone)
    when = datetime.fromisoformat(row["time"].replace("Z", "+00:00"))
    out["rain5"], out["rain2"] = rain_before(when, 120), rain_before(when, 48)
    if out["murky"] >= 10:
        out["murky_shape"] = outline(murky, 20)
    if out["brown"] >= 3:
        out["brown_shape"] = outline(brown, 14)
    return out


def sea(rows, pool):
    recent = [r["date"] for r in rows if r["box_cloud"] < 0.03][-60:]
    mask = nd.binary_erosion(water_mask(recent, pool), iterations=3)  # stay clear of the surf
    calm = [d for d in recent if d[5:7] in ("06", "07", "08", "09", "10")][-30:]
    base = np.nanmedian(np.stack(list(pool.map(_red_over_glint, calm))).astype("float32"), 0)
    np.save(CACHE / "sea.npy", mask)
    np.save(CACHE / "base.npy", np.nan_to_num(base))
    days = list(pool.map(sea_day, [(r, CACHE / "sea.npy", CACHE / "base.npy") for r in rows]))
    good = [d for d in days if min(d["seen"].values()) >= 0.7]
    # Only pictures that show both river mouths can say "clean".
    print(f"sea: {len(good)} of {len(days)} pictures show both river mouths")
    save("sea.json", {"days": good})
    return {d["date"]: d for d in days}


# ---- green and new land ----------------------------------------------------------

def _ndvi(day):
    red, nir, scl = load(day, "red", "nir", "scl")
    v = (nir - red) / (nir + red + 1e-4)
    v[np.isin(scl, BAD)] = np.nan
    return v.astype("float16")


def greenest(days, pool):
    """How green each spot gets in a year: the best of its seasonal medians."""
    quarters = defaultdict(list)
    for d in days:
        quarters[(int(d[5:7]) - 1) // 3].append(d)
    layers = []
    for q, ds in quarters.items():
        if len(ds) >= 2:
            pick = ds[:: max(1, len(ds) // 12)][:14]
            with np.errstate(all="ignore"):
                layers.append(np.nanmedian(np.stack(list(pool.map(_ndvi, pick))).astype("float32"), 0))
    return np.nanmax(np.stack(layers), 0), sorted(quarters)


def land(rows, pool):
    by_year = defaultdict(list)
    for r in rows:
        if r["box_cloud"] < 0.15:  # what cloud is left gets masked out
            by_year[int(r["date"][:4])].append(r["date"])

    def every_season(days):
        # A year without enough winter and spring pictures misses the green season
        # and would look bare.
        return all(sum((int(d[5:7]) - 1) // 3 == q for d in days) >= 3 for q in range(4))

    full = [y for y, ds in sorted(by_year.items()) if every_season(ds)]
    first, last = [min(full), min(full) + 1], [max(full) - 1, max(full)]
    greens = {}
    for y in full:
        greens[y], _ = greenest(by_year[y], pool)
    was = np.nanmax(np.stack([greens[y] for y in first if y in greens]), 0)
    now = np.nanmax(np.stack([greens[y] for y in last if y in greens]), 0)
    start = min(by_year)
    early_water = water_mask(by_year[start][:14] + (by_year.get(start + 1, [])[:6]), pool)
    late_water = water_mask(by_year[max(by_year)][-24:], pool)
    dry = ~late_water & ~early_water
    # Lost: clearly planted then, clearly not now, in both years, and at least 0.3 ha.
    lost = nd.binary_opening(dry & (was > 0.45) & (now < 0.30))
    gained = nd.binary_opening(dry & (was < 0.30) & (now > 0.45))

    def big(mask, least):
        lab, n = nd.label(mask)
        size = np.bincount(lab.ravel())
        keep = np.flatnonzero(size >= least)
        return np.isin(lab, keep[keep > 0])

    lost, gained = big(lost, 30), big(gained, 30)
    # At least 2 ha: smaller patches in the port are ships that never leave (checked by eye).
    new_land = big(nd.binary_opening(early_water & ~late_water), 200)
    city = disc(35.840, 34.436, 4500) & dry
    np.save(CACHE / "green.npy", now)
    np.save(CACHE / "land.npy", ~late_water)
    series = {y: round(float((greens[y][city] > 0.4).mean() * 100), 1) for y in full}
    out = {
        "from": first, "to": last, "sea_from": start,
        "share_by_year": series,
        "lost_ha": round(float(lost.sum() * HA)), "gained_ha": round(float(gained.sum() * HA)),
        "new_land_ha": round(float(new_land.sum() * HA), 1),
        "lost": outline(lost, 6), "gained": outline(gained, 6), "new_land": outline(new_land, 6),
    }
    save("land.json", out)
    paint(np.where(dry | new_land, now, np.nan), 0.1, 0.75, ["#e9dfc9", "#c9d08a", "#6fa551", "#1e6b3a", "#0b3d24"], "green.webp", 190)
    print("green:", series, "lost", out["lost_ha"], "ha, gained", out["gained_ha"], "ha, new land", out["new_land_ha"], "ha since", start)
    return out


# ---- colouring --------------------------------------------------------------------

def paint(values, lo, hi, stops, name, alpha):
    rgb = np.array([[int(s[i:i + 2], 16) for i in (1, 3, 5)] for s in stops], float)
    t = np.clip((values - lo) / (hi - lo), 0, 1) * (len(stops) - 1)
    ok = np.isfinite(t)
    t = np.nan_to_num(t)
    i = np.minimum(t.astype(int), len(stops) - 2)
    f = (t - i)[..., None]
    img = np.zeros(values.shape + (4,), "uint8")
    img[..., :3] = rgb[i] * (1 - f) + rgb[i + 1] * f
    img[..., 3] = np.where(ok, alpha, 0)
    (OUT / "layers").mkdir(parents=True, exist_ok=True)
    Image.fromarray(img).save(OUT / "layers" / name, quality=82, method=5, lossless=values.shape[0] < 200)


HEAT = ["#2b5c8a", "#7fb2c9", "#f3ead2", "#f08a2c", "#b3261e"]


def heat():
    files = sorted((CACHE / "heat").glob("*.npz"))
    ground = np.load(CACHE / "land.npy")
    ref = disc(35.840, 34.436, 4500) & ground
    years = defaultdict(list)
    for f in files:
        c = np.load(f)["c"]
        seen = np.isfinite(c[ref]).mean()
        if seen < 0.8:
            continue
        years[f.stem[:4]].append(c - np.nanmean(c[ref]))  # hotter or cooler than the city that day
    recent = [a for y in sorted(years)[-3:] for a in years[y]]
    with np.errstate(all="ignore"):
        now = np.nanmedian(np.stack(recent), 0)
    now[~ground] = np.nan
    np.save(CACHE / "heat.npy", now)
    paint(now, -6, 6, HEAT, "heat.webp", 200)
    hoods = [{"id": i, "delta": round(float(np.nanmean(now[disc(lon, lat, 350)])), 1),
              "green": round(float((np.load(CACHE / "green.npy")[disc(lon, lat, 350) & ground] > 0.4).mean() * 100))}
             for i, _, _, lon, lat in NEIGHBOURHOODS]
    inside = ref & np.isfinite(now)
    g = np.load(CACHE / "green.npy")[inside]
    out = {"years": sorted(years)[-3:], "pictures": len(recent), "hoods": hoods,
           "green_vs_bare": round(float(np.nanmean(now[inside][g > 0.55]) - np.nanmean(now[inside][g < 0.2])), 1)}
    save("heat.json", out)
    print("heat:", out)
    return now


# ---- nights ------------------------------------------------------------------------

def nights():
    rows, r0, c0 = [], night_module.R0, night_module.C0
    deg = night_module.DEG
    files = sorted((CACHE / "nights").glob("SNPP-*.npy"))
    if not files:
        return None
    shape_ = np.load(files[0]).shape
    lon = night_module.TILE_W + (c0 + np.arange(shape_[1]) + 0.5) * deg
    lat = night_module.TILE_N - (r0 + np.arange(shape_[0]) + 0.5) * deg
    d = np.hypot((lon[None] - 35.840) * 91.8, (lat[:, None] - 34.437) * 110.9)
    core = d <= 2.6
    months = {f.stem[5:]: np.load(f) for f in files if not f.stem.endswith("-part")}
    # Suomi NPP went quiet in November 2026. NOAA-20 carries the same camera but reads
    # a little darker, so it is scaled by the months in which both were watching.
    after = {f.stem[7:]: np.load(f) for f in sorted((CACHE / "nights").glob("NOAA20-*.npy")) if not f.stem.endswith("-part")}
    both = [np.nanmean(months[m][core]) / np.nanmean(after[m][core]) for m in after if m in months]
    scale = float(np.median(both)) if len(both) >= 6 else None
    for m, a in after.items():
        if m not in months and scale:
            months[m] = np.minimum(a * scale, night_module.CAP)
    stack = defaultdict(list)
    for m, a in sorted(months.items()):
        stack[m[:4]].append(a)
        rows.append({"month": m, "light": round(float(np.nanmean(a[core])), 1),
                     "capped": round(float((a[core] >= night_module.CAP - 0.3).mean() * 100))})
    box = [round(v, 5) for v in (lon[0] - deg / 2, lat[-1] - deg / 2, lon[-1] + deg / 2, lat[0] + deg / 2)]
    for y, arr in stack.items():
        with np.errstate(all="ignore"):
            paint(np.nanmedian(np.stack(arr), 0), 1, 38, ["#050914", "#1d2b52", "#8a5a3c", "#f2a93b", "#fff6d6"], f"night-{y}.webp", 225)
    yearly = {y: round(float(np.mean([r["light"] for r in rows if r["month"][:4] == y])), 1) for y in stack}
    save("nights.json", {"box": box, "cap": night_module.CAP, "months": rows, "yearly": yearly, "years": sorted(stack),
                          "scale": scale and round(scale, 3)})
    print("nights:", yearly, "NOAA-20 scaled by", scale)
    return lon, lat, np.nanmedian(np.stack(stack[max(stack)]), 0)


# ---- fires --------------------------------------------------------------------------

def fires():
    raw = json.loads((CACHE / "fires.json").read_text())
    rows, seen = [], set()
    for r in sorted(raw["rows"], key=lambda r: (r["date"], r["time"], r["sat"])):
        zone = next((z for z, (lon, lat, m) in HOT.items() if km(r["lon"], r["lat"], lon, lat) * 1000 <= m), "other")
        w = weather().get(f"{r['date']}T{r['time'][:2]}:00")
        rows.append({"d": r["date"], "t": r["time"], "x": round(r["lon"], 5), "y": round(r["lat"], 5), "p": round(r["frp"], 1),
                     "n": int(r["night"]), "z": zone, "s": r["sat"], **({"w": [round(w[1]), round(w[2])]} if w else {})})
    # One satellite per year, so that a second one joining in 2018 does not look like more fires.
    table = {}
    for y in sorted({r["d"][:4] for r in rows}):
        sat = "snpp" if y < "2018" else "noaa20"
        table[y] = {z: len({r["d"] for r in rows if r["d"][:4] == y and r["s"] == sat and r["z"] == z}) for z in (*HOT, "other")}
    # Where did the wind carry it? Every night with a hot spot by the highway or the landfill.
    nights_, hits = {}, defaultdict(int)
    for r in rows:
        if r["z"] in ("highway", "landfill") and r["d"] >= "2018" and "w" in r:
            nights_[(r["d"], r["z"])] = r
    to_sea = 0
    for r in nights_.values():
        blow = (r["w"][1] + 180) % 360
        lon, lat, _ = HOT[r["z"]]
        for i, _, _, hx, hy in NEIGHBOURHOODS:
            away = km(lon, lat, hx, hy)
            bearing = math.degrees(math.atan2((hx - lon) * 91.8, (hy - lat) * 110.9)) % 360
            off = abs((bearing - blow + 180) % 360 - 180)
            if away <= 4.5 and off <= 25:
                hits[i] += 1
        to_sea += blow >= 285 or blow <= 75
    save("fires.json", {"rows": rows, "days_by_year": table, "coverage": raw["coverage"], "zones": HOT,
                        "smoke": {"since": 2018, "events": len(nights_), "to_sea": to_sea, "hoods": dict(hits)}})
    print("fires:", table)
    print("smoke:", len(nights_), "events, to sea", to_sea, dict(sorted(hits.items(), key=lambda x: -x[1])))
    return rows


# ---- small daytime fires ------------------------------------------------------------

def _glow(day):
    """Spots far brighter in the longer infrared band than in the shorter one. Metal
    roofs shine in both; only something burning does this."""
    long_, short, scl = load(day, "swir22", "swir16", "scl")
    lab, n = nd.label((long_ > 0.45) & (long_ > short * 1.15), np.ones((3, 3)))
    out = []
    for i, box in enumerate(nd.find_objects(lab), 1):
        spot = lab[box] == i
        if not 2 <= spot.sum() <= 400:
            continue
        cy, cx = nd.center_of_mass(spot)
        y, x = box[0].start + cy, box[1].start + cx
        out.append((day, x, y, int(spot.sum()), float(long_[box][spot].max()), float(short[box][spot].max())))
    return out


def flames(rows, pool):
    ground = np.load(CACHE / "land.npy")
    every = [g for part in pool.map(_glow, [r["date"] for r in rows], chunksize=8) for g in part]
    x, y = np.array([g[1] for g in every]), np.array([g[2] for g in every])
    out = []
    for day, cx, cy, size, hot, short in every:
        if hot < 0.6 or hot < 2 * short or size < 3 or not ground[int(cy), int(cx)]:
            continue
        if ((x - cx) ** 2 + (y - cy) ** 2 < 25).sum() > 3:
            continue  # the same spot again and again is a roof or a chimney, not a fire
        lon, lat = to_lonlat(cx + 0.5, cy + 0.5)
        out.append({"d": day, "x": round(lon, 5), "y": round(lat, 5), "n": size})
    looks = defaultdict(int)
    for r in rows:
        looks[r["date"][:4]] += 1
    save("flames.json", {"rows": out, "looks": looks})
    by = defaultdict(int)
    for f in out:
        by[f["d"][:4]] += 1
    print("flames:", len(out), "in", len(rows), "pictures", {y: f"{by[y]}/{looks[y]}" for y in looks})
    return out


# ---- pictures -----------------------------------------------------------------------

def picture(day):
    path = OUT / "pictures" / f"{day}.webp"
    if not path.exists():
        a = np.stack(load(day, "red", "green", "blue"), -1)
        a = (np.clip((a - 0.004) / 0.30, 0, 1) ** (1 / 1.85) * 255).astype("uint8")
        Image.fromarray(a).save(path, quality=80, method=5)
    return path.stat().st_size


# Days worth keeping whatever the rules say.
PINNED = {"2022-09-22"}         # smoke from a fire at the landfill, blowing out to sea


def sea_colour(day):
    """The usual colour of the water within 700 m of the Abou Ali river mouth, as drawn
    in the picture. None when clouds hide most of it."""
    scl, = load(day, "scl")
    zone = disc(*RIVER_MOUTHS["abu_ali"], 700) & np.load(CACHE / "sea.npy")
    clear = zone & ~nd.binary_dilation(np.isin(scl, CLOUDY), iterations=3)
    if clear.sum() < 0.4 * zone.sum():
        return None
    rgb = np.array(Image.open(OUT / "pictures" / f"{day}.webp").convert("RGB"))[clear]
    return "#%02x%02x%02x" % tuple(int(v) for v in np.median(rgb, 0))


def pictures(rows, seas, pool):
    (OUT / "pictures").mkdir(parents=True, exist_ok=True)
    best = {}
    for r in rows:
        m = r["date"][:7]
        if r["box_cloud"] < 0.12 and (m not in best or r["box_cloud"] < best[m]["box_cloud"]):
            best[m] = r
    keep = {r["date"] for r in best.values()}
    since = (datetime.fromisoformat(rows[-1]["date"]) - timedelta(days=100)).date().isoformat()
    keep |= {r["date"] for r in rows if r["date"] >= since}
    plumes = sorted((d for d in seas.values() if min(d["seen"].values()) >= 0.7), key=lambda d: -(d["brown"] * 5 + d["murky"]))[:14]
    keep |= {d["date"] for d in plumes}
    keep |= {d["date"] for d in seas.values() if d["murky"] >= 20 and min(d["seen"].values()) >= 0.7}
    keep = sorted(keep | (PINNED & {r["date"] for r in rows}))
    total = sum(pool.map(picture, keep))
    for old in (OUT / "pictures").glob("*.webp"):
        if old.stem not in keep:
            old.unlink()
    info = {r["date"]: r for r in rows}
    colour = dict(zip(keep, pool.map(sea_colour, keep)))
    listing = [{"d": d, "s": colour[d], "c": round(info[d]["box_cloud"] * 100), "b": seas[d]["brown"], "m": seas[d]["murky"], "r": seas[d]["rain5"]} for d in keep]
    save("pictures.json", listing)
    print(f"pictures: {len(keep)}, {total / 1e6:.0f} MB")
    return listing


# ---- what the sky knows about any spot, and Atrigrid ---------------------------------

def buildings():
    """Every building with its volume, from the city file of tripolilabs.com."""
    path = ROOT.parent / "tripolilabs.com" / "public" / "city.bin"
    if not path.exists():
        path = CACHE / "city.bin"
        if not path.exists() and (r := get("https://tripolilabs.com/city.bin")):
            path.write_bytes(r.content)
    if path.exists():
        raw = path.read_bytes()
        n, _ = struct.unpack_from("<2h", raw)
        n &= 0xFFFF
        a = np.frombuffer(raw, "<i2", offset=4, count=n * 6)
        return n, a
    return None


def facts(now_heat, night):
    """A small picture whose colours are numbers: red = green cover within 150 m (%),
    green = heat against the city (0.1 C, 128 = average), blue = night light."""
    green = np.load(CACHE / "green.npy")
    ground = np.load(CACHE / "land.npy")
    r = 15
    yy, xx = np.ogrid[-r:r + 1, -r:r + 1]
    k = (xx ** 2 + yy ** 2 <= r * r).astype("float32")
    from scipy.signal import fftconvolve
    num = fftconvolve(((green > 0.4) & ground).astype("float32"), k, "same")
    den = fftconvolve(ground.astype("float32"), k, "same")
    share = np.where(den > 40, num / np.maximum(den, 1) * 100, np.nan)
    img = np.zeros((H, W, 4), "uint8")
    img[..., 0] = np.clip(np.nan_to_num(share), 0, 100)
    img[..., 1] = np.clip(np.nan_to_num(now_heat) * 10 + 128, 0, 255)
    if night:
        lon, lat, v = night
        gx, gy = np.meshgrid(*[np.arange(n) + 0.5 for n in (W, H)])
        west, north = to_lonlat(0, 0)
        east, south = to_lonlat(W, H)
        ix = np.clip(np.round((west + (gx / W) * (east - west) - lon[0]) / (lon[1] - lon[0])), 0, len(lon) - 1).astype(int)
        iy = np.clip(np.round((lat[0] - (north - gy / H * (north - south))) / (lat[0] - lat[1])), 0, len(lat) - 1).astype(int)
        img[..., 2] = np.clip(np.nan_to_num(v[iy, ix]), 0, 255)
    img[..., 3] = np.where(ground, 255, 0)
    Image.fromarray(img[1::3, 1::3]).save(OUT / "layers" / "facts.png", optimize=True)
    return share


def nodes():
    """Atrigrid's boxes, straight from its public API. The list is empty until the first is up."""
    try:
        r = get("https://atrigrid.com/api/sensors", tries=2, timeout=15)
        got = r.json() if r else []
    except Exception as error:
        print("atrigrid: not reachable", error)
        got = []
    out = []
    for s in got:
        if s.get("isSimulated"):
            continue
        place = s.get("location") or s
        lat, lon = place.get("latitude"), place.get("longitude")
        if lat is None or lon is None:
            continue
        out.append({"id": s.get("deviceId") or s.get("id"), "name": s.get("name") or place.get("name"), "lat": lat, "lon": lon})
    return out


def spots(share, now_heat, fire_rows, small_fires):
    """Where one more air sensor would tell us most, judged only from the sky.

    Each built-up place gets points for: how much is built there (a stand-in for
    people), how hot it gets, how little green it has, and how much burning was
    seen within 1.5 km since 2023. Each part counts the same."""
    b = buildings()
    if b is None:
        kept = OUT / "spots.json"
        return json.loads(kept.read_text())["spots"] if kept.exists() else []
    n, a = b
    a = a.reshape(6, n).astype("float64")
    x, y, tall, radius = a[0], a[1], a[3] / 10, a[4] / 10
    lon = 35.83846 + x / (111320 * math.cos(math.radians(34.43692)))
    lat = 34.43692 + y / 110940.0
    volume = np.pi * radius ** 2 * np.maximum(tall, 3)
    mass = np.zeros((H, W), "float32")
    for lo, la, v in zip(lon, lat, volume):
        c, r = to_px(lo, la)
        if 0 <= c < W and 0 <= r < H:
            mass[int(r), int(c)] += v
    mass = nd.uniform_filter(mass, 30)
    hot = np.zeros((H, W), "float32")
    for f in fire_rows:
        if f["d"] >= "2023" and f["z"] != "plant":
            c, r = to_px(f["x"], f["y"])
            if 0 <= c < W and 0 <= r < H:
                hot[int(r), int(c)] += 1
    for f in small_fires:
        if f["d"] >= "2023":
            c, r = to_px(f["x"], f["y"])
            hot[int(r), int(c)] += 1
    hot = nd.gaussian_filter(hot, 60, truncate=2.5)
    ok = (mass > np.percentile(mass[mass > 0], 40)) & np.isfinite(share) & np.isfinite(now_heat)

    def rank(v):
        out = np.zeros((H, W), "float32")
        order = v[ok].argsort().argsort()
        out[ok] = order / max(1, ok.sum() - 1)
        return out

    parts = {"people": rank(mass), "heat": rank(np.nan_to_num(now_heat)), "bare": rank(-np.nan_to_num(share)), "fires": rank(hot)}
    score = nd.uniform_filter(sum(parts.values()) / 4, 9)
    score[~ok] = 0
    found = []
    for _ in range(8):
        r, c = np.unravel_index(score.argmax(), score.shape)
        lo, la = to_lonlat(c + 0.5, r + 0.5)
        hood = min(NEIGHBOURHOODS, key=lambda h: km(lo, la, h[3], h[4]))
        found.append({"lon": round(lo, 5), "lat": round(la, 5), "score": round(float(score[r, c]) * 100),
                      "near": hood[0], **{k: round(float(v[r, c]) * 100) for k, v in parts.items()}})
        score[disc(lo, la, 800)] = 0
    return found


def main():
    OUT.mkdir(parents=True, exist_ok=True)
    only = set(sys.argv[1:])
    want = lambda name: not only or name in only
    rows = index()
    with ProcessPoolExecutor(WORKERS) as pool:
        if want("sea"):
            seas = sea(rows, pool)
            (CACHE / "seas.json").write_text(json.dumps(seas))
        if want("land"):
            land(rows, pool)
        if want("flames"):
            flames(rows, pool)
        if want("pictures"):
            pictures(rows, json.loads((CACHE / "seas.json").read_text()), pool)
    if only and not only & {"heat", "nights", "fires", "places"}:
        return
    now_heat, night, fire_rows = heat(), nights(), fires()
    share = facts(now_heat, night)
    small = json.loads((OUT / "flames.json").read_text())["rows"]
    save("spots.json", {"nodes": nodes(), "spots": spots(share, now_heat, fire_rows, small)})
    clear = [r for r in rows if r["box_cloud"] < 0.05]
    save("meta.json", {
        "bounds": bounds(), "size": [W, H], "latest": rows[-1]["date"], "first": rows[0]["date"], "pictures_checked": len(list(S2.glob("*.json"))),
        "pictures_clear": len(clear), "usable": len(rows), "made": datetime.now(timezone.utc).isoformat(timespec="minutes"),
        "places": [{"id": i, "en": en, "ar": ar, "lon": lon, "lat": lat} for i, en, ar, lon, lat in NEIGHBOURHOODS],
        "mouths": RIVER_MOUTHS,
    })


if __name__ == "__main__":
    main()
