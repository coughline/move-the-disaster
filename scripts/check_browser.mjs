// Check the browser's counts against PostGIS, which works them out its own way.
// Usage: node scripts/check_browser.mjs
import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { readGrid, fewest, under, place, toGrid, fromGrid, overlap } from "../docs/grid.js";
import { homesInside, doubt } from "../docs/rules.js";

const root = fileURLToPath(new URL("..", import.meta.url));
const packed = gunzipSync(readFileSync(root + "docs/data/homes.bin.gz"));
const started = performance.now();
const grid = readGrid(packed.buffer.slice(packed.byteOffset, packed.byteOffset + packed.length));
console.log(`Unpacked ${grid.info.cells.toLocaleString()} squares in ${Math.round(performance.now() - started)} ms`);
const joplin = JSON.parse(readFileSync(root + "docs/data/joplin.json"));
const sql = (query) => execFileSync("docker", ["compose", "exec", "-T", "db", "psql", "-U", "disaster", "-d", "disaster", "-At", "-F", ","],
  { cwd: root, input: query, encoding: "utf8", maxBuffer: 1e8 }).trim().split("\n").map((l) => l.split(",").map(Number));
let failed = 0;
const check = (name, ok, detail) => { console.log(`${ok ? "ok  " : "FAIL"} ${name}: ${detail}`); failed += !ok; };

// 1. The slider's ranking.
const shares = [0.1, 0.25, 0.5, 0.75, 0.9, 0.95, 0.99];
const ranked = sql(`WITH s AS (SELECT homes, count(*) n, sum(homes) h FROM grid_cell WHERE homes > 0 GROUP BY homes),
  c AS (SELECT homes, sum(n) OVER w n, sum(h) OVER w h FROM s WINDOW w AS (ORDER BY homes DESC))
  SELECT DISTINCT ON (p) p, homes, n, h FROM c, unnest(ARRAY[${shares}]) p WHERE h >= p * 149679360 ORDER BY p, homes DESC;`);
ranked.forEach(([p, cutoff, squares, homes]) => {
  const mine = fewest(grid, p);
  check(`fewest squares for ${p * 100}%`, mine.cutoff === cutoff && mine.squares === squares && mine.homes === homes,
    `${mine.squares.toLocaleString()} squares with ${mine.cutoff}+ homes`);
});

// 2. The footprint at home and at 60 random places and angles.
let seed = 7;
const random = () => (seed = seed * 16807 % 2147483647) / 2147483647;
const drops = [[joplin.home, 0]];
while (drops.length < 61) drops.push([fromGrid(-2000000 + random() * 4000000, 500000 + random() * 2400000), random() * 360]);
const shapes = drops.map(([center, turn]) => place(joplin.outline, center, turn));
const postgis = sql(`WITH shape(id, geom) AS (VALUES ${shapes.map((s, i) =>
  `(${i}, ST_Transform(ST_GeomFromText('POLYGON((${[...s, s[0]].map((p) => p.join(" "))}))', 4269), 5070))`)})
  SELECT id, ST_Area(geom), coalesce(sum(homes * ST_Area(ST_Intersection(cell_shape(grid_row, grid_col), geom)) / 1e6), 0),
    ST_Area(ST_Transform(geom, 4269)::geography)
  FROM shape
  CROSS JOIN LATERAL generate_series(floor((ST_XMin(geom) + 2381000) / 1000)::int + 1, floor((ST_XMax(geom) + 2381000) / 1000)::int + 1) c
  CROSS JOIN LATERAL generate_series(floor((3178000 - ST_YMax(geom)) / 1000)::int + 1, floor((3178000 - ST_YMin(geom)) / 1000)::int + 1) r
  LEFT JOIN grid_cell ON grid_row = r::smallint AND grid_col = c::smallint
  GROUP BY id, geom ORDER BY id;`);
let worst = 0; const areas = [];
postgis.forEach(([id, area, homes, ground]) => {
  worst = Math.max(worst, Math.abs(homesInside(under(grid, shapes[id])) - homes)); areas.push(area / 1e6, ground / 1e6);
});
check("homes under 61 footprints", worst < 0.5, `largest difference from PostGIS ${worst.toFixed(4)} homes`);
const least = Math.min(...areas), most = Math.max(...areas);
check("size stays the same everywhere", (most - least) / most < 0.001, `${least.toFixed(3)} to ${most.toFixed(3)} km2`);
const back = Math.max(...drops.map(([p]) => Math.hypot(...fromGrid(...toGrid(...p)).map((v, i) => v - p[i]))));
check("projection there and back", back < 1e-7, `${back.toExponential(1)} degrees`);
const home = under(grid, shapes[0]);
console.log(`Back on Joplin: ${Math.round(homesInside(home)).toLocaleString()} homes, give or take ${Math.round(doubt(home))}. NIST: 7,411 damaged residential buildings.`);
process.exit(failed ? 1 : 0);
