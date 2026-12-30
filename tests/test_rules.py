"""Checks the rules on made-up scenes whose answer is known, and the saved results for sense.

    uv run pytest
"""
import json
import sys
from pathlib import Path

import numpy as np
import pytest

ROOT = Path(__file__).parent.parent
sys.path.insert(0, str(ROOT / "pipeline"))
import analyse  # noqa: E402
import fires  # noqa: E402
import sentinel2  # noqa: E402
from grid import H, HA, OUT, W, bounds, disc, to_lonlat, to_px  # noqa: E402

have = pytest.mark.skipif(not (OUT / "meta.json").exists(), reason="no results yet")
read = lambda name: json.loads((OUT / name).read_text())


def test_grid_there_and_back():
    for lon, lat in ((35.76, 34.40), (35.8395, 34.4555), (35.90, 34.49)):
        assert np.allclose(to_lonlat(*to_px(lon, lat)), (lon, lat), atol=1e-6)


def test_a_pixel_is_a_hundredth_of_a_hectare():
    assert HA == pytest.approx(0.01, rel=0.01)
    assert disc(35.84, 34.44, 1000).sum() * HA == pytest.approx(np.pi * 100, rel=0.02)


def scene(tmp_path, monkeypatch, water):
    """A sea with one square kilometre of `water` in it, 100 x 100 pixels."""
    clean = {"blue": 0.05, "green": 0.04, "red": 0.02, "swir16": 0.005}
    bands = {b: np.full((H, W), v, "float32") for b, v in clean.items()}
    for b, v in water.items():
        bands[b][300:400, 300:400] = v
    np.savez(tmp_path / "2026-01-01.npz", scl=np.full((H, W), 6, "uint8"), **{b: (v * 1e4).astype("uint16") for b, v in bands.items()})
    np.save(tmp_path / "sea.npy", np.ones((H, W), bool))
    np.save(tmp_path / "base.npy", np.full((H, W), 0.015, "float32"))
    monkeypatch.setattr(analyse, "S2", tmp_path)
    monkeypatch.setattr(analyse, "rain_before", lambda *_: 0)
    return analyse.sea_day(({"date": "2026-01-01", "time": "2026-01-01T08:30:00Z"}, tmp_path / "sea.npy", tmp_path / "base.npy"))


def test_brown_water_is_measured(tmp_path, monkeypatch):
    day = scene(tmp_path, monkeypatch, {"red": 0.12, "green": 0.11, "blue": 0.07})
    assert day["brown"] == pytest.approx(100, rel=0.03)
    assert day["murky"] == day["brown"]


def test_green_murk_is_cloudy_but_not_brown(tmp_path, monkeypatch):
    day = scene(tmp_path, monkeypatch, {"red": 0.06, "green": 0.12, "blue": 0.08})
    assert day["brown"] == 0 and day["murky"] == pytest.approx(100, rel=0.03)


def test_haze_and_glint_are_not_water_colour(tmp_path, monkeypatch):
    haze = scene(tmp_path, monkeypatch, {"red": 0.09, "green": 0.11, "blue": 0.14})
    glint = scene(tmp_path, monkeypatch, {"red": 0.08, "green": 0.10, "blue": 0.11, "swir16": 0.065})
    assert haze["murky"] == glint["murky"] == 0


def test_offset_label_is_checked_against_the_light():
    k, offset = 0.0001, -0.1
    honest = np.random.default_rng(1).uniform(1150, 4000, 10000)  # offset still in: nothing below 1000
    assert not sentinel2.already_removed(honest, k, offset)
    assert sentinel2.already_removed(honest - 1000, k, offset)
    assert not sentinel2.already_removed(honest - 1000, k, 0)


def test_only_fires_inside_the_map():
    w, s, e, n = bounds()
    assert fires.inside((w + e) / 2, (s + n) / 2)
    assert not fires.inside(35.5, 33.9)  # Beirut


@have
def test_results_agree_with_each_other():
    pictures, sea, meta = read("pictures.json"), read("sea.json")["days"], read("meta.json")
    kept = {p["d"] for p in pictures}
    assert [p["d"] for p in pictures] == sorted(kept)
    assert all((OUT / "pictures" / f"{d}.webp").exists() for d in kept)
    # Every day the sea page can point at has its own picture.
    assert {d["date"] for d in sea if d["murky"] >= 20} <= kept
    assert all(d["brown"] <= d["murky"] for d in sea)
    assert meta["latest"] >= max(kept)


@have
def test_no_picture_is_darkened_twice():
    # The six mislabelled pictures of early 2025 turned the sea black before they were caught.
    assert all(p["s"] != "#000000" for p in read("pictures.json"))


@have
def test_green_does_not_jump():
    share = list(read("land.json")["share_by_year"].values())
    assert max(abs(a - b) for a, b in zip(share, share[1:])) < 8


@have
def test_places_are_on_land():
    from PIL import Image

    facts = np.array(Image.open(OUT / "layers" / "facts.png"))
    for p in [*read("meta.json")["places"], *read("spots.json")["spots"]]:
        x, y = to_px(p["lon"], p["lat"])
        assert facts[int(y) // 3, int(x) // 3, 3] == 255, p


@have
def test_every_download_is_there_and_complete():
    import csv
    import zipfile

    down, rows = OUT / "download", read("downloads.json")["rows"]
    packed = set(zipfile.ZipFile(down / "eye-in-orbit.zip").namelist())
    assert {f.name for f in down.iterdir()} - {"eye-in-orbit.zip"} == {Path(n).name for n in packed}
    for name, count in rows.items():
        if name.endswith(".csv"):
            assert len(list(csv.reader((down / name).open(encoding="utf-8-sig")))) == count + 1, name
    assert rows["sea.csv"] == len(read("sea.json")["days"])
    assert rows["fires.csv"] == len(read("fires.json")["rows"])
