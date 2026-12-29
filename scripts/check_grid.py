"""Check that a square's position can be worked out from its ID, against the Census shapes.

Usage: uv run --no-project python scripts/check_grid.py
"""
import sqlite3
import struct
from pathlib import Path

LEFT, TOP, SIZE = -2381000, 3178000, 1000
db = sqlite3.connect(Path(__file__).parent.parent / "data/raw/conus_2026_grid.gpkg")
envelope = struct.Struct("<4d")
checked = wrong = 0
for shape, grid_id in db.execute("SELECT sdogeometry, GRID_ID FROM conus_2026_grid"):
    row, col = int(grid_id[3:7]), int(grid_id[8:12])
    left, right, bottom, top = envelope.unpack_from(shape, 8)
    checked += 1
    wrong += (left, right, bottom, top) != (
        LEFT + (col - 1) * SIZE, LEFT + col * SIZE, TOP - row * SIZE, TOP - (row - 1) * SIZE)
print(f"{checked:,} squares checked, {wrong:,} in a different place")
