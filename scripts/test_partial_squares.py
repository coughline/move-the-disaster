# /// script
# requires-python = ">=3.12"
# dependencies = ["numpy", "duckdb", "pyproj", "shapely"]
# ///
"""How far off is it to assume a square's homes are spread evenly?

Usage: uv run scripts/test_partial_squares.py

The grid can't answer this, so use a place where every building's position is known: Wake County,
NC, from the nc-flood-exposure project next door. Drop the Joplin footprint at random spots and
angles, count the buildings really inside, and compare with the count worked out from 1 km squares.

For each partly covered square, the error is modeled as spread * homes * sqrt(share * (1 - share)).
Half-covered squares are the least certain, and fully covered ones have no error. "spread" is
fitted on half of the drops and tested on the other half.
"""
import json
from pathlib import Path

import duckdb
import numpy as np
import shapely
from pyproj import Transformer
from shapely import affinity
from shapely.geometry import Polygon

ROOT = Path(__file__).parent.parent
WAKE = ROOT.parent / "nc-flood-exposure/data"
LEFT, TOP, DROPS = -2381000, 3178000, 1200

con = duckdb.connect()
con.execute("INSTALL spatial; LOAD spatial")
lon, lat = con.execute(f"""
    SELECT ST_X(c), ST_Y(c) FROM (SELECT ST_Centroid(b.geometry) AS c FROM '{WAKE / "buildings_wake.parquet"}' b
    JOIN '{WAKE / "building_zones_wake.parquet"}' z USING (id) WHERE z.footprint_sqft >= 400)""").fetchnumpy().values()
county = shapely.from_wkb(bytes(con.execute(f"SELECT ST_AsWKB(geometry) FROM '{WAKE / 'county_wake.parquet'}'").fetchone()[0]))
to_grid = Transformer.from_crs(4326, 5070, always_xy=True).transform
county = shapely.transform(county, lambda p: np.c_[to_grid(p[:, 0], p[:, 1])])
x, y = to_grid(lon, lat)
cols, rows = ((x - LEFT) // 1000).astype(int), ((TOP - y) // 1000).astype(int)
order = np.lexsort((cols, rows))
x, y, cols, rows = x[order], y[order], cols[order], rows[order]
keys, first, counts = np.unique(rows * 5000 + cols, return_index=True, return_counts=True)
squares = shapely.box(LEFT + keys % 5000 * 1000, TOP - (keys // 5000 + 1) * 1000,
                      LEFT + (keys % 5000 + 1) * 1000, TOP - keys // 5000 * 1000)
print(f"{len(x):,} buildings in {len(keys):,} squares")

shape = Polygon(json.loads((ROOT / "docs/data/joplin.json").read_text())["outline"]).buffer(0)
shapely.prepare(county)
rng = np.random.default_rng(2011)
west, south, east, north = county.bounds
truth, even, unit, low, high = [], [], [], [], []
while len(truth) < DROPS:
    placed = affinity.translate(affinity.rotate(shape, rng.uniform(0, 360), origin=(0, 0)),
                                rng.uniform(west, east), rng.uniform(south, north))
    if shapely.area(shapely.intersection(placed, county)) < 0.97 * placed.area:
        continue
    share = shapely.area(shapely.intersection(squares, placed)) / 1e6
    near = np.flatnonzero(share > 0)
    shapely.prepare(placed)
    partly = near[share[near] < 0.9999]
    inside = counts[near][share[near] >= 0.9999].sum()
    points = np.concatenate([np.arange(first[k], first[k] + counts[k]) for k in partly])
    truth.append(inside + shapely.contains_xy(placed, x[points], y[points]).sum())
    even.append((counts * share).sum())
    unit.append(np.sqrt((counts[partly] ** 2 * share[partly] * (1 - share[partly])).sum()))
    low.append(inside)
    high.append(counts[near].sum())

truth, even, unit, low, high = map(np.array, (truth, even, unit, low, high))
error = even - truth
fit, test = slice(0, DROPS // 2), slice(DROPS // 2, None)
print(f"Average error {error.sum() / truth.sum():+.1%}; typical miss {np.median(abs(error) / truth):.1%}; "
      f"9 in 10 within {np.quantile(abs(error) / truth, 0.9):.1%}")
print(f"Strict limits (inside only, every touched square): on average {np.mean(low / truth):.0%} to {np.mean(high / truth):.0%} of the truth")
width = np.quantile(abs(error[fit]) / unit[fit], 0.9)
print(f"Width for a 9-in-10 range: {width:.2f} x root of the sum. Holds {np.mean(abs(error[test]) <= width * unit[test]):.0%} "
      f"of the other half; twice that width holds {np.mean(abs(error[test]) <= 2 * width * unit[test]):.0%}")
print(f"That range is typically +/-{np.median(width * unit / even):.0%}")
