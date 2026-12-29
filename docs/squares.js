// Draws the lit squares as flat tiles or 3D columns, straight on the graphics card.
import { fromGrid } from "./grid.js";

const NODE = 16;    // work out exact map positions every 16 km, and fill in evenly between
const mercator = ([lon, lat]) => [(lon + 180) / 360,
  (1 - Math.asinh(Math.tan(lat * Math.PI / 180)) / Math.PI) / 2];

const VERTEX = `#version 300 es
in vec3 corner; in float shade; in vec2 origin; in vec4 sides; in float density;
uniform mat4 matrix; uniform float tall; uniform float faintest; out vec4 color;
void main() {
  vec2 at = origin + corner.x * sides.xy + corner.y * sides.zw;
  gl_Position = matrix * vec4(at, corner.z * density * tall, 1.0);
  float level = clamp(log(density + 1.0) / 9.2, 0.0, 1.0);
  vec3 tone = mix(vec3(0.72, 0.42, 0.20), vec3(1.0, 0.93, 0.74), level * level);
  float alpha = tall > 0.0 ? 1.0 : mix(faintest, 1.0, level);
  color = vec4(tone * mix(1.0, shade, step(1e-12, tall)) * alpha, alpha);
}`;
const FRAGMENT = `#version 300 es
precision mediump float; in vec4 color; out vec4 result; void main() { result = color; }`;

// A box with no floor: the top comes first, so flat tiles can draw just that. Then x, y, z, brightness.
const SIDES = [[[0, 0, 1], [1, 0, 1], [1, 1, 1], [0, 1, 1], 1], [[0, 1, 0], [1, 1, 0], [1, 1, 1], [0, 1, 1], 0.72],
  [[1, 0, 0], [1, 1, 0], [1, 1, 1], [1, 0, 1], 0.55], [[0, 0, 0], [0, 1, 0], [0, 1, 1], [0, 0, 1], 0.6],
  [[0, 0, 0], [1, 0, 0], [1, 0, 1], [0, 0, 1], 0.45]];
const BOX = new Float32Array(SIDES.flatMap(([a, b, c, d, light]) => [a, b, c, a, c, d].flatMap((p) => [...p, light])));

export class Squares {
  id = "squares"; type = "custom"; renderingMode = "3d";
  cutoff = 1; columns = true; faintest = 0.5;
  #nodes = new Map(); #count = 0; #anchor = [0, 0]; #dirty = true; #built = null;

  constructor(grid) { this.grid = grid; }

  onAdd(map, gl) {
    this.map = map; this.gl = gl;
    const program = this.program = gl.createProgram();
    for (const [type, source] of [[gl.VERTEX_SHADER, VERTEX], [gl.FRAGMENT_SHADER, FRAGMENT]]) {
      const shader = gl.createShader(type);
      gl.shaderSource(shader, source); gl.compileShader(shader);
      if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(shader));
      gl.attachShader(program, shader);
    }
    gl.linkProgram(program);
    this.matrixAt = gl.getUniformLocation(program, "matrix");
    this.tallAt = gl.getUniformLocation(program, "tall");
    this.faintestAt = gl.getUniformLocation(program, "faintest");
    this.vao = gl.createVertexArray();
    gl.bindVertexArray(this.vao);
    const attribute = (name, size, stride, offset, each) => {
      const at = gl.getAttribLocation(program, name);
      gl.enableVertexAttribArray(at);
      gl.vertexAttribPointer(at, size, gl.FLOAT, false, stride * 4, offset * 4);
      gl.vertexAttribDivisor(at, each);
    };
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, BOX, gl.STATIC_DRAW);
    attribute("corner", 3, 4, 0, 0); attribute("shade", 1, 4, 3, 0);
    this.buffer = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, this.buffer);
    attribute("origin", 2, 7, 0, 1); attribute("sides", 4, 7, 2, 1); attribute("density", 1, 7, 6, 1);
    gl.bindVertexArray(null);
  }

  update(changes = {}) { Object.assign(this, changes); this.#dirty = true; this.map?.triggerRepaint(); }

  /** Map positions of a 64 km block's corners and the points between them, 16 km apart. */
  #positions(b) {
    let points = this.#nodes.get(b.b);
    if (!points) {
      const { left, top, block } = this.grid.info, across = block / NODE + 1;
      points = new Float64Array(across * across * 2);
      for (let r = 0, k = 0; r < across; r++) for (let c = 0; c < across; c++) {
        const [x, y] = mercator(fromGrid(left + (b.col * block + c * NODE) * 1000, top - (b.row * block + r * NODE) * 1000));
        points[k++] = x; points[k++] = y;
      }
      this.#nodes.set(b.b, points);
    }
    return points;
  }

  #view() {
    const bounds = this.map.getBounds(), [x0, y0] = mercator([bounds.getWest(), Math.min(bounds.getNorth(), 80)]);
    const [x1, y1] = mercator([bounds.getEast(), Math.max(bounds.getSouth(), -80)]);
    return [x0, y0, x1, y1];
  }

  #build(size, view) {
    const { grid, cutoff } = this, { block } = grid.info, across = block / NODE + 1, wide = block / size;
    const pad = 0.3, dx = (view[2] - view[0]) * pad, dy = (view[3] - view[1]) * pad;
    const [x0, y0, x1, y1] = [view[0] - dx, view[1] - dy, view[2] + dx, view[3] + dy];
    const anchor = this.#anchor = [(x0 + x1) / 2, (y0 + y1) / 2];
    const sums = new Float64Array(wide * wide), gap = size === 1 ? 0.92 : 0.86;
    let out = new Float32Array(7 * 65536), n = 0;
    for (const b of grid.blocks) {
      const p = this.#positions(b), last = p.length;
      if (Math.max(p[across * 2 - 2], p[last - 2]) < x0 || Math.min(p[0], p[last - across * 2]) > x1
        || Math.max(p[last - 1], p[last - across * 2 + 1]) < y0 || Math.min(p[1], p[across * 2 - 1]) > y1) continue;
      sums.fill(0);
      for (let i = b.start; i < b.end; i++) {
        const homes = grid.homes[i];
        if (homes >= cutoff) sums[((grid.row[i] - b.row * block) / size | 0) * wide + ((grid.col[i] - b.col * block) / size | 0)] += homes;
      }
      for (let s = 0; s < sums.length; s++) {
        if (!sums[s]) continue;
        const r = (s / wide | 0) * size / NODE, c = s % wide * size / NODE, r0 = r | 0, c0 = c | 0, fr = r - r0, fc = c - c0;
        const a = (r0 * across + c0) * 2, d = a + across * 2;    // the four points around this square
        const ex = (p[a + 2] - p[a]) * (1 - fr) + (p[d + 2] - p[d]) * fr, ey = (p[a + 3] - p[a + 1]) * (1 - fr) + (p[d + 3] - p[d + 1]) * fr;
        const sx = (p[d] - p[a]) * (1 - fc) + (p[d + 2] - p[a + 2]) * fc, sy = (p[d + 1] - p[a + 1]) * (1 - fc) + (p[d + 3] - p[a + 3]) * fc;
        const west = [p[a] + (p[d] - p[a]) * fr, p[a + 1] + (p[d + 1] - p[a + 1]) * fr], k = size / NODE * gap;
        if (n + 7 > out.length) { const bigger = new Float32Array(out.length * 2); bigger.set(out); out = bigger; }
        out[n++] = west[0] + ex * fc - anchor[0]; out[n++] = west[1] + ey * fc - anchor[1];
        out[n++] = ex * k; out[n++] = ey * k; out[n++] = sx * k; out[n++] = sy * k;
        out[n++] = sums[s] / size ** 2;
      }
    }
    this.gl.bindBuffer(this.gl.ARRAY_BUFFER, this.buffer);
    this.gl.bufferData(this.gl.ARRAY_BUFFER, out.subarray(0, n), this.gl.DYNAMIC_DRAW);
    this.#count = n / 7;
    this.#built = { size, view: [x0, y0, x1, y1] };
    this.#dirty = false;
  }

  render(gl, args) {
    const zoom = this.map.getZoom(), view = this.#view(), old = this.#built;
    const size = zoom < 5 ? 8 : zoom < 6.2 ? 4 : zoom < 7.4 ? 2 : 1;
    if (this.#dirty || !old || old.size !== size || view[0] < old.view[0] || view[1] < old.view[1]
      || view[2] > old.view[2] || view[3] > old.view[3]) this.#build(size, view);
    const m = Float64Array.from(args.defaultProjectionData.mainMatrix), [x, y] = this.#anchor;
    for (let i = 0; i < 4; i++) m[12 + i] += m[i] * x + m[4 + i] * y;
    // Height is set in screen terms, so columns stay readable at every zoom.
    const pixels = Math.max(9, 22 - 2 * Math.max(0, zoom - 3.5));
    gl.useProgram(this.program);
    gl.uniformMatrix4fv(this.matrixAt, false, new Float32Array(m));
    gl.uniform1f(this.tallAt, this.columns ? pixels / 1000 / (512 * 2 ** zoom) : 0);
    gl.uniform1f(this.faintestAt, this.faintest);
    gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA); gl.disable(gl.CULL_FACE);
    if (!this.columns) gl.disable(gl.DEPTH_TEST);
    gl.bindVertexArray(this.vao);
    gl.drawArraysInstanced(gl.TRIANGLES, 0, this.columns ? 30 : 6, this.#count);
    gl.bindVertexArray(null);
  }
}
