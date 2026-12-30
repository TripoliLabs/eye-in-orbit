#!/usr/bin/env bash
# Fetches whatever is new since last time, then works everything out again.
# The first run downloads about 6 GB of pictures. After that it only takes what is new.
set -euo pipefail
cd "$(dirname "$0")/.."
run() { uv run "pipeline/$@"; }
run sentinel2.py &  one=$!
run fires.py &      two=$!
run weather.py &    three=$!
wait $one; wait $two; wait $three
run heat.py
run nights.py SNPP
run nights.py NOAA20 2026
run analyse.py
run export.py
run alerts.py
uv run pytest -q
