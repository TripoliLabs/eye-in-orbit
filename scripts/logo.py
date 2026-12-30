"""Draws the logo and everything made from it.

    uv run --no-sync --with cairosvg scripts/logo.py

An eye that is also an orbit: the ring is a satellite's path, the orange dot is the
satellite, and the iris is the city it watches over. Same tile as Atrigrid's logo.
"""
import math
from io import BytesIO
from pathlib import Path

import cairosvg
from PIL import Image

PUBLIC = Path(__file__).resolve().parent.parent / "public"
INK, ORANGE, WHITE = "#0c2231", "#f08a2c", "#ffffff"
RX, RY, TILT = 11.4, 6.5, -22          # the ring, on a 32 unit tile
AT, DOT, LINE = -52, 2.6, 2.1            # where the satellite is on the ring, its size, and the ring's thickness
SPACE = 1.0                            # the clear space between the satellite and the ring, the same on both sides


def on_ring(angle):
    a, t = math.radians(angle), math.radians(TILT)
    x, y = RX * math.cos(a), RY * math.sin(a)
    return 16 + x * math.cos(t) - y * math.sin(t), 16 + x * math.sin(t) + y * math.cos(t)


def end(step):
    """Walks along the ring until the round end of the line leaves the wanted space."""
    angle = AT
    while math.dist(on_ring(angle), on_ring(AT)) < DOT + SPACE + LINE / 2:
        angle += step
    return on_ring(angle)


def mark(line, dot=ORANGE):
    (x0, y0), (x1, y1), (sx, sy) = end(0.1), end(-0.1), on_ring(AT)
    return (f'<path d="M{x0:.2f} {y0:.2f}A{RX} {RY} {TILT} 1 1 {x1:.2f} {y1:.2f}" fill="none" stroke="{line}" stroke-width="{LINE}" stroke-linecap="round"/>'
            f'<circle cx="16" cy="16" r="3.8" fill="{line}"/><circle cx="{sx:.2f}" cy="{sy:.2f}" r="{DOT}" fill="{dot}"/>')


def svg(body, corner=None, box="0 0 32 32"):
    tile = "" if corner is None else f'<rect width="32" height="32" rx="{corner}" fill="{INK}"/>'
    return f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="{box}">{tile}{body}</svg>\n'


def png(text, size, path):
    Image.open(BytesIO(cairosvg.svg2png(text.encode(), output_width=size, output_height=size))).save(path, optimize=True)


if __name__ == "__main__":
    (PUBLIC / "logo").mkdir(parents=True, exist_ok=True)
    (PUBLIC / "favicon.svg").write_text(svg(mark(WHITE), 9))
    (PUBLIC / "logo" / "logo.svg").write_text(svg(mark(WHITE), 9))
    (PUBLIC / "logo" / "mark.svg").write_text(svg(mark(INK), box="3 6 26 20"))
    (PUBLIC / "logo" / "mark-white.svg").write_text(svg(mark(WHITE), box="3 6 26 20"))
    png(svg(mark(WHITE), 9), 512, PUBLIC / "logo" / "logo-512.png")
    png(svg(mark(WHITE), 0), 180, PUBLIC / "apple-touch-icon.png")
    ico = Image.open(BytesIO(cairosvg.svg2png(svg(mark(WHITE), 9).encode(), output_width=96, output_height=96)))
    ico.save(PUBLIC / "favicon.ico", sizes=[(16, 16), (32, 32), (48, 48)])
    print("logo written to", PUBLIC)
