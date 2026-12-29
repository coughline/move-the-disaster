"""Pack every square that has a home into one small file for the browser.

Usage: uv run --no-project python scripts/export_grid.py

The browser needs the whole country at once, because the slider ranks every square against
every other. So this is one compact file instead of map tiles.

Format, before gzip: a uint32 header length, a JSON header, then two streams of varints
(small numbers take one byte, bigger ones take more). Squares run in 64 x 64 blocks, so
neighbors stay together: "gap" is the distance from the previous square with homes, and
"homes" is its count.
"""
import csv
import gzip
import json
import subprocess
from pathlib import Path

ROOT = Path(__file__).parent.parent
LEFT, TOP, BLOCK = -2381000, 3178000, 64
COLS = 73 * BLOCK    # wide enough for column 4645
QUERY = "COPY (SELECT grid_row, grid_col, homes FROM grid_cell WHERE homes > 0) TO STDOUT (FORMAT csv)"
TOTALS = "SELECT count(*), sum(homes), sum(land_m2) FROM grid_cell"


def psql(query):
    return subprocess.run(["docker", "compose", "exec", "-T", "db", "psql", "-U", "disaster", "-d", "disaster",
                           "-At", "-F", ",", "-c", query], cwd=ROOT, check=True, capture_output=True, text=True).stdout


def varint(out, number):
    while number > 127:
        out.append(number & 127 | 128)
        number >>= 7
    out.append(number)


squares, homes_total, land_m2 = map(int, psql(TOTALS).strip().split(","))
cells = []
for line in csv.reader(psql(QUERY).splitlines()):
    row, col, homes = int(line[0]) - 1, int(line[1]) - 1, int(line[2])
    block = row // BLOCK * (COLS // BLOCK) + col // BLOCK
    cells.append((block * BLOCK * BLOCK + row % BLOCK * BLOCK + col % BLOCK, homes))
cells.sort()

gaps, homes, previous = bytearray(), bytearray(), -1
for position, count in cells:
    varint(gaps, position - previous)
    varint(homes, count)
    previous = position
assert sum(count for _, count in cells) == homes_total

header = json.dumps({"left": LEFT, "top": TOP, "block": BLOCK, "cols": COLS, "cells": len(cells),
                     "gapBytes": len(gaps), "squares": squares, "homes": homes_total,
                     "landKm2": round(land_m2 / 1e6), "released": "November 2026"}).encode()
packed = gzip.compress(len(header).to_bytes(4, "little") + header + gaps + homes, 9, mtime=0)
(ROOT / "docs/data/homes.bin.gz").write_bytes(packed)
print(f"{len(cells):,} squares with homes, {len(packed) / 1e6:.2f} MB")
