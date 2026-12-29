# Exploring the U.S. Census Bureau Statistical Grid: Where America Lives, and What a Tornado Would Hit

**Live page:** https://coughline.github.io/move-the-disaster/

How big is a disaster? Lay the path of the 2011 Joplin tornado over any place in the lower 48 states, and see how many homes are in it today.

It has two stages:

1. **How empty is America?** A slider lights the fewest 1 km squares that hold a share of the country's homes. Half of them fit in 0.94% of the squares.
2. **Move the tornado.** Drag the path anywhere and turn it. The count updates as it moves, with a range.

This shows homes inside a path. It doesn't estimate damage, and it isn't a forecast.

## See it

    uv run --no-project python scripts\serve.py

Then open http://127.0.0.1:8767. The basemap needs the internet.

## Rebuild

Needs Docker Desktop, [uv](https://docs.astral.sh/uv/) and Node.js.

1. Put these in `data\raw`:
   - `CONUS_Grid_ACLF_112026.txt` and `conus_2026_grid.gpkg` (unzipped) from the [Census grid page](https://www.census.gov/geographies/grids.html)
   - `nist_fig_2_8.png` and `nist_fig_2_23.png`, the pictures inside those two figures in [NIST NCSTAR 3](https://doi.org/10.6028/NIST.NCSTAR.3)
   - `joplin_roads_osm.json`, points along the streets named in `trace_joplin.py`, from OpenStreetMap
2. Run:

```
docker compose up -d --wait
docker compose exec -T db psql -U disaster -d disaster -f sql/load.sql
uv run --no-project python scripts\check_grid.py
uv run --no-project python scripts\export_grid.py
uv run scripts\trace_joplin.py --picture
node scripts\check_browser.mjs
docker compose exec -T db psql -U disaster -d disaster -f sql/check_joplin.sql
uv run scripts\test_partial_squares.py
```

The last one also needs the building files in the `nc-flood-exposure` folder next door.

## How it works

- **The grid.** Every square is exactly 1 km2, because the Census Bureau uses an equal-area projection. A square's ID holds its row and column, so its position is worked out instead of stored. That lets the whole country fit in one 2.8 MB file.
- **Moving the path without changing its size.** On a web map, Minnesota is drawn larger than Texas, so sliding a shape across the screen would change its real size. The path is stored as meters east and north of its own center, then laid out on the curved Earth wherever it lands. Its area stays within 0.001 km2 of 34.31 km2 everywhere tested.
- **Counting.** The placed path is converted to the grid's own projection. Each square adds its homes times the share of it that is covered.
- **The range.** A fully covered square has no doubt, and a half-covered one has the most. See DECISIONS.md for the test.

## Files

- `docs/rules.js`: the counting rule, the range and the rounding
- `docs/grid.js`: the projection, placing the path and counting
- `docs/squares.js`: draws the squares and columns
- `sql/`: the PostGIS load and the Joplin check

## Data and credit

- Homes: U.S. Census Bureau Statistical Grid, address counts for November 2026.
- Tornado path: traced from NIST NCSTAR 3, Figures 2-8 and 2-23, and NOAA Storm Events records 296616, 296617 and 296620.
- Street positions for the trace, and the basemap: OpenStreetMap contributors, through OpenFreeMap and OpenMapTiles.
- Map library: MapLibre GL JS (BSD-3-Clause). Font: Familjen Grotesk (SIL Open Font License).
