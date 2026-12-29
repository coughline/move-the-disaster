-- Load the Census 1 km grid for the lower 48 states. Safe to run again.
\set ON_ERROR_STOP on
\timing on

-- The grid's own projection: an equal-area Albers, so every square really is 1 km2.
-- EPSG:5070 has the same numbers; the Census file gives it no code.
DROP TABLE IF EXISTS grid_cell, load_raw CASCADE;
CREATE UNLOGGED TABLE load_raw (grid_id text, homes int, group_quarters int, states text,
                                state_fips text, land_m2 bigint, water_m2 bigint);
COPY load_raw FROM '/project/data/raw/CONUS_Grid_ACLF_112026.txt' (FORMAT csv, DELIMITER '|', HEADER);

-- The ID holds the position: CN_RRRR_CCCC. Row 1, column 1 is the northwest corner.
CREATE TABLE grid_cell AS
SELECT substr(grid_id, 4, 4)::smallint AS grid_row,
       substr(grid_id, 9, 4)::smallint AS grid_col,
       homes, group_quarters, states, land_m2::int, water_m2::int
FROM load_raw
WHERE grid_id <> 'TOTAL'  -- the last line of the file is a total, not a square
ORDER BY 1, 2;
DROP TABLE load_raw;
ALTER TABLE grid_cell ADD PRIMARY KEY (grid_row, grid_col);

-- A square's shape is worked out from its row and column instead of being stored 8 million times.
CREATE OR REPLACE FUNCTION cell_shape(grid_row int, grid_col int) RETURNS geometry
LANGUAGE sql IMMUTABLE AS $$
  SELECT ST_MakeEnvelope(-2381000 + (grid_col - 1) * 1000, 3178000 - grid_row * 1000,
                         -2381000 + grid_col * 1000,       3178000 - (grid_row - 1) * 1000, 5070)
$$;
ANALYZE grid_cell;

SELECT count(*) AS squares, sum(homes) AS homes, sum(group_quarters) AS group_quarters,
       count(*) FILTER (WHERE homes = 0) AS empty_squares, max(homes) AS most_homes,
       pg_size_pretty(pg_total_relation_size('grid_cell')) AS table_size
FROM grid_cell;
