// The Census grid: reading it, placing it on the map, and counting homes under a shape.

const A = 6378137, F = 1 / 298.257222101, E2 = F * (2 - F), E = Math.sqrt(E2), RAD = Math.PI / 180;

// The grid's projection, Albers equal-area with the Census Bureau's settings (Snyder 1987, p. 101).
const q = (s) => (1 - E2) * (s / (1 - E2 * s * s) - Math.log((1 - E * s) / (1 + E * s)) / (2 * E));
const m2 = (s) => (1 - s * s) / (1 - E2 * s * s);
const [s1, s2, s0] = [29.5, 45.5, 23].map((d) => Math.sin(d * RAD));
const N = (m2(s1) - m2(s2)) / (q(s2) - q(s1)), C = m2(s1) + N * q(s1);
const RHO0 = A * Math.sqrt(C - N * q(s0)) / N, QP = q(1);

export function toGrid(lon, lat) {
  const rho = A * Math.sqrt(C - N * q(Math.sin(lat * RAD))) / N, theta = N * (lon + 96) * RAD;
  return [rho * Math.sin(theta), RHO0 - rho * Math.cos(theta)];
}

export function fromGrid(x, y) {
  const rho = Math.hypot(x, RHO0 - y), theta = Math.atan2(x, RHO0 - y);
  const b = Math.asin((C - (rho * N / A) ** 2) / N / QP);
  const lat = b + (E2 / 3 + 31 * E2 ** 2 / 180 + 517 * E2 ** 3 / 5040) * Math.sin(2 * b)
    + (23 * E2 ** 2 / 360 + 251 * E2 ** 3 / 3780) * Math.sin(4 * b) + 761 * E2 ** 3 / 45360 * Math.sin(6 * b);
  return [theta / N / RAD - 96, lat / RAD];
}

/** Put a shape, stored as meters east and north of its center, down at a place, turned clockwise.
    It is laid out on the ground and not on a flat map, so its size never changes. */
export function place(offsets, [lon, lat], degrees) {
  const s = Math.sin(lat * RAD), c = Math.cos(lat * RAD), t = s / c, w = 1 - E2 * s * s;
  const across = A / Math.sqrt(w), along = A * (1 - E2) / w ** 1.5;    // Earth's curve east-west and north-south
  const sin = Math.sin(degrees * RAD), cos = Math.cos(degrees * RAD);
  return offsets.map(([x, y]) => {
    const e = x * cos + y * sin, n = y * cos - x * sin;
    return [lon + e / (across * c) * (1 + n * t / across) / RAD,
      lat + (n / along - e * e * t / (2 * across * along)) / RAD];
  });
}

/** Area shared by a shape and a box: trim the shape against each side of the box in turn. */
export function overlap(shape, x0, y0, x1, y1) {
  let points = shape;
  for (const [axis, limit, sign] of [[0, x0, 1], [0, x1, -1], [1, y0, 1], [1, y1, -1]]) {
    const kept = [];
    for (let i = 0; i < points.length; i++) {
      const a = points[i], b = points[(i + 1) % points.length];
      const da = (a[axis] - limit) * sign, db = (b[axis] - limit) * sign;
      if (da >= 0) kept.push(a);
      if (da * db < 0) kept.push([a[0] + (b[0] - a[0]) * da / (da - db), a[1] + (b[1] - a[1]) * da / (da - db)]);
    }
    points = kept;
  }
  let twice = 0;
  for (let i = 0; i < points.length; i++) {
    const a = points[i], b = points[(i + 1) % points.length];
    twice += (a[0] - x0) * (b[1] - y0) - (b[0] - x0) * (a[1] - y0);
  }
  return Math.abs(twice) / 2;
}

/** Unpack docs/data/homes.bin.gz, written by scripts/export_grid.py. */
export function readGrid(buffer) {
  const size = new DataView(buffer).getUint32(0, true), bytes = new Uint8Array(buffer, 4 + size);
  const info = JSON.parse(new TextDecoder().decode(new Uint8Array(buffer, 4, size)));
  const { cells, block, cols } = info, wide = cols / block;
  const row = new Uint16Array(cells), col = new Uint16Array(cells), homes = new Uint16Array(cells);
  let gap = 0, count = info.gapBytes, position = -1;
  const blocks = [];    // where each 64 x 64 block starts, to skip the ones out of view
  for (let i = 0; i < cells; i++) {
    let value = 0, shift = 0, byte;
    do { byte = bytes[gap++]; value |= (byte & 127) << shift; shift += 7; } while (byte > 127);
    position += value;
    const b = Math.floor(position / block ** 2), inside = position % block ** 2;
    row[i] = Math.floor(b / wide) * block + Math.floor(inside / block);
    col[i] = b % wide * block + inside % block;
    if (!blocks.length || blocks.at(-1).b !== b) blocks.push({ b, row: Math.floor(b / wide), col: b % wide, start: i });
    value = 0; shift = 0;
    do { byte = bytes[count++]; value |= (byte & 127) << shift; shift += 7; } while (byte > 127);
    homes[i] = value;
  }
  blocks.forEach((b, i) => { b.end = blocks[i + 1]?.start ?? cells; });

  // For each home count: how many squares have at least that many, and how many homes they hold.
  const squaresAt = new Float64Array(65537), homesAt = new Float64Array(65537);
  for (const h of homes) { squaresAt[h]++; homesAt[h] += h; }
  for (let h = 65535; h >= 0; h--) { squaresAt[h] += squaresAt[h + 1]; homesAt[h] += homesAt[h + 1]; }
  return { info, row, col, homes, blocks, byBlock: new Map(blocks.map((b) => [b.b, b])), squaresAt, homesAt };
}

/** The fewest squares that hold this share of homes. Taking the fullest first is always fewest. */
export function fewest(grid, share) {
  const need = grid.info.homes * share;
  let low = 1, high = 65535;    // the highest cutoff that still holds enough homes
  while (low < high) {
    const middle = (low + high + 1) >> 1;
    if (grid.homesAt[middle] >= need) low = middle; else high = middle - 1;
  }
  return { cutoff: low, squares: grid.squaresAt[low], homes: grid.homesAt[low] };
}

/** Every square with homes that a shape touches, and the share of the square it covers. */
export function under(grid, lonLats) {
  const { left, top, block, cols } = grid.info, shape = lonLats.map((p) => toGrid(...p));
  const xs = shape.map((p) => p[0]), ys = shape.map((p) => p[1]);
  const c0 = Math.floor((Math.min(...xs) - left) / 1000), c1 = Math.floor((Math.max(...xs) - left) / 1000);
  const r0 = Math.floor((top - Math.max(...ys)) / 1000), r1 = Math.floor((top - Math.min(...ys)) / 1000);
  const found = [];
  for (let br = Math.floor(r0 / block); br <= Math.floor(r1 / block); br++) {
    for (let bc = Math.floor(c0 / block); bc <= Math.floor(c1 / block); bc++) {
      if (bc < 0 || bc >= cols / block) continue;
      const b = grid.byBlock.get(br * cols / block + bc);
      if (!b) continue;
      for (let i = b.start; i < b.end; i++) {
        const r = grid.row[i], c = grid.col[i];
        if (r < r0 || r > r1 || c < c0 || c > c1) continue;
        const x = left + c * 1000, y = top - (r + 1) * 1000, share = overlap(shape, x, y, x + 1000, y + 1000) / 1e6;
        if (share > 0) found.push({ row: r, col: c, homes: grid.homes[i], share });
      }
    }
  }
  return found;
}
