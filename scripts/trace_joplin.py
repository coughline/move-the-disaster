# /// script
# requires-python = ">=3.12"
# dependencies = ["numpy", "pillow", "pyproj", "shapely"]
# ///
"""Build the Joplin tornado footprint from two official surveys.

Usage: uv run scripts/trace_joplin.py

Inside Joplin: NIST NCSTAR 3, Figure 2-8 (center line) and Figure 2-23 (peak wind every 0.05
miles). The footprint's edge is where the wind reached EF-1 strength.
Outside Joplin: the points and widths in NOAA's Storm Events records 296616, 296617 and 296620.

The shape is stored as meters east and north of its own center, so it can be put down
anywhere without being stretched by a map projection.
"""
import json
from pathlib import Path

import numpy as np
from PIL import Image
from pyproj import Geod, Transformer
from shapely.geometry import LineString, Polygon
from shapely.ops import unary_union

ROOT = Path(__file__).parent.parent
RAW = ROOT / "data/raw"
YARD, MILE = 0.9144, 1609.344

# 1. Place Figure 2-8 on the ground, using street crossings that can be seen in it.
roads = json.loads((RAW / "joplin_roads_osm.json").read_text())


def crossing(*names):
    """Where two streets meet: the closest pair of points on them."""
    a, b = (np.array(sum((roads[n] for n in name.split("|")), [])) for name in names)
    gap = np.hypot((a[:, None, 0] - b[None, :, 0]) * 1.25, a[:, None, 1] - b[None, :, 1])
    i, j = np.unravel_index(gap.argmin(), gap.shape)
    lat, lon = (a[i] + b[j]) / 2
    return lon, lat


twentieth, thirty_second = "West 20th Street|East 20th Street", "West 32nd Street|East 32nd Street"
schifferdecker, main = "South Schifferdecker Avenue", "South Main Street"
range_line, duquesne = "South Range Line Road", "South Duquesne Road|Duquesne Road"
controls = [((36, 118), schifferdecker, twentieth), ((470, 124), main, twentieth),
            ((926, 128), range_line, twentieth), ((1142, 129), duquesne, twentieth),
            ((36, 342), schifferdecker, thirty_second), ((470, 346), main, thirty_second),
            ((926, 349), range_line, thirty_second), ((1142, 350), duquesne, thirty_second)]
utm = Transformer.from_crs(4326, 26915, always_xy=True)
pixels = np.array([c[0] for c in controls], float)
ground = np.array([utm.transform(*crossing(*c[1:])) for c in controls])
design = np.c_[pixels, np.ones(len(pixels))]
fit = np.linalg.lstsq(design, ground, rcond=None)[0]
misses = np.hypot(*(design @ fit - ground).T)
print(f"Street crossings land within {misses.max():.0f} m (typical {np.median(misses):.0f} m)")
print(f"Scale check: {np.hypot(*fit[0]) * 223:.0f} m for the figure's 1 mile (should be 1609)")

# 2. NIST's center line, read off Figure 2-8.
center_px = np.array([(0, 297), (36, 284), (137, 248), (236, 230), (384, 228), (500, 200), (610, 153), (720, 120),
                      (782, 111), (1040, 111), (1090, 114), (1142, 126), (1235, 153), (1275, 173), (1430, 276)], float)
center = np.c_[center_px, np.ones(len(center_px))] @ fit

# 3. NIST's wind grid. Dots are 0.05 miles apart. Figure 2-23 is the same picture at another scale.
dots = np.array(Image.open(RAW / "nist_fig_2_23.png").convert("RGB")).astype(int)
STEP, X0, Y0 = 1262 / 124, 23, 176.5
colors = {"EF0": (60, 170, 230), "EF1": (80, 215, 40), "EF2": (250, 240, 60), "EF3": (250, 160, 50), "EF4": (215, 20, 40)}
names, palette = list(colors), np.array(list(colors.values()))
band, tally = {}, dict.fromkeys(names, 0)
for i in range(125):
    x = X0 + i * STEP
    for j in range(-15, 27):
        y = Y0 + j * STEP
        if y > 432:
            continue
        patch = dots[round(y) - 2:round(y) + 3, round(x) - 2:round(x) + 3].reshape(-1, 3)
        colorful = patch[(patch.max(1) - patch.min(1)) > 110]
        if len(colorful) < 4:
            continue
        name = names[np.abs(palette - np.median(colorful, 0)).sum(1).argmin()]
        tally[name] += 1
        if name != "EF0":
            band.setdefault(i, []).append(y)
print("Dots read:", tally)


def to_ground(x, y):    # Figure 2-23 pixel to Figure 2-8 pixel to meters
    return np.array([(x + 14) / 0.9126, (y - 75.7) / 0.9126, 1]) @ fit


def smooth(values, reach=4):
    padded = np.pad(np.array(values, float), reach, mode="edge")
    return [np.median(padded[k:k + 2 * reach + 1]) for k in range(len(values))]


columns = sorted(band)
tops = smooth([np.percentile(band[i], 1) - STEP / 2 for i in columns])
bottoms = smooth([np.percentile(band[i], 99) + STEP / 2 for i in columns])
city = Polygon([to_ground(X0 + i * STEP, y) for i, y in zip(columns, tops)]
               + [to_ground(X0 + i * STEP, y) for i, y in zip(columns[::-1], bottoms[::-1])]).simplify(25)
widths = (np.array(bottoms) - tops) / STEP * 0.05
print(f"EF-1 band: {np.median(widths):.2f} miles wide (typical), {widths.max():.2f} at most")

# 4. NOAA's surveyed points and widths, west and east of the city.
start, enter, leave, end = (np.array(utm.transform(lon, lat)) for lon, lat in
                            [(-94.5932, 37.0524), (-94.5701, 37.0560), (-94.4105, 37.0544), (-94.2213, 36.9838)])


def strip(points, yards):
    return LineString(points).buffer(yards * YARD / 2, cap_style="flat", join_style="round")


west = strip([start, enter, center[1]], 300)
east = strip([center[-2], center[-1], leave, end], 1000)
ends = LineString([start, enter]).buffer(1), LineString([leave, end]).buffer(1)
footprint = unary_union([west, city, east]).buffer(40).buffer(-40).simplify(20)
assert footprint.geom_type == "Polygon", footprint.geom_type
footprint = Polygon(footprint.exterior)
line = LineString([start, enter, *center[1:], leave, end])

# 5. Store it as meters from its own center, measured on the ground and not on a map.
to_lonlat = Transformer.from_crs(26915, 4326, always_xy=True)
middle = to_lonlat.transform(*footprint.centroid.coords[0])
geod = Geod(ellps="GRS80")


def offsets(shape_coords):
    lon, lat = to_lonlat.transform(*np.array(shape_coords).T)
    bearing, _, distance = geod.inv(np.full(len(lon), middle[0]), np.full(len(lon), middle[1]), lon, lat)
    return [[round(d * np.sin(np.radians(b))), round(d * np.cos(np.radians(b)))] for b, d in zip(bearing, distance)]


lon, lat = to_lonlat.transform(*np.array(footprint.exterior.coords).T)
area = abs(geod.polygon_area_perimeter(lon, lat)[0]) / 1e6
result = {"name": "Joplin tornado", "date": "2011-05-22", "home": [round(v, 6) for v in middle],
          "areaKm2": round(area, 2), "lengthMiles": round(line.length / MILE, 1),
          "outline": offsets(footprint.exterior.coords[:-1]), "track": offsets(line.coords)}
(ROOT / "docs/data/joplin.json").write_text(json.dumps(result, separators=(",", ":")))
print({k: v for k, v in result.items() if k not in ("outline", "track")}, len(result["outline"]), "corners")

# Other footprints, to show how much this choice matters.
others = {"footprint": footprint, "city part only": city,
          "NOAA straight lines, widest widths": unary_union([strip([start, enter], 300), strip([enter, leave], 1600), strip([leave, end], 1000)]),
          "NIST center line, one mile wide in the city": unary_union([west, strip(center, 1760), east])}
(ROOT / "data/footprints.json").write_text(json.dumps(
    {k: Polygon(list(zip(*to_lonlat.transform(*np.array(v.exterior.coords).T)))).wkt for k, v in others.items()}))
import sys
if "--picture" in sys.argv:
    from PIL import ImageDraw
    picture = Image.open(RAW / "nist_fig_2_23.png").convert("RGB")
    back = lambda p: tuple((np.linalg.solve(np.c_[fit[:, :2], [0, 0, 1]].T, np.array([*p, 1]))[:2] * 0.9126 + [-14, 75.7]).round())
    ImageDraw.Draw(picture).line([back(p) for p in footprint.exterior.coords], fill=(255, 0, 255), width=3)
    ImageDraw.Draw(picture).line([back(p) for p in line.coords], fill=(255, 255, 255), width=2)
    picture.save(ROOT / "data/trace_check.png")
