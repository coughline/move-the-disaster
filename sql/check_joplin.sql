-- Put the tornado back on Joplin and count the homes, under several footprints.
-- "even" assumes a square's homes are spread evenly over it. "inside" counts only squares wholly
-- inside, and "touched" counts every square the footprint touches, so the truth is between those two.
WITH shape AS (
  SELECT key AS footprint, ST_Transform(ST_Segmentize(ST_GeomFromText(value, 4326), 0.002), 5070) AS geom
  FROM json_each_text(pg_read_file('/project/data/footprints.json')::json)
), touched AS (
  SELECT footprint, homes, ST_Area(ST_Intersection(cell, geom)) / 1e6 AS share
  FROM shape
  CROSS JOIN LATERAL generate_series(floor((ST_XMin(geom) + 2381000) / 1000)::int + 1, floor((ST_XMax(geom) + 2381000) / 1000)::int + 1) c
  CROSS JOIN LATERAL generate_series(floor((3178000 - ST_YMax(geom)) / 1000)::int + 1, floor((3178000 - ST_YMin(geom)) / 1000)::int + 1) r
  JOIN grid_cell ON grid_row = r::smallint AND grid_col = c::smallint
  CROSS JOIN LATERAL cell_shape(grid_row, grid_col) AS cell
  WHERE ST_Intersects(cell, geom)
)
SELECT footprint, round(sum(share)::numeric, 2) AS area_km2, count(*) AS squares,
       round(sum(homes * share)) AS even, coalesce(sum(homes) FILTER (WHERE share > 0.9999), 0) AS inside, sum(homes) AS touched
FROM touched GROUP BY footprint ORDER BY footprint;
