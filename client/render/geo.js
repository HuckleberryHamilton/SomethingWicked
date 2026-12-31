// @ts-check
// Low-poly geometry builder. Triangles are emitted with a face normal and a
// colour; smooth() then softens the normals (and, for terrain, the colours)
// across shared corners within a crease angle, so rounded things read round
// and boxes stay crisp. Each vertex also carries a sway weight the vertex
// shader uses to move foliage in the wind.
//
// Vertex layout (10 floats): position 3, normal 3, colour 3, sway 1.
export const STRIDE = 10;

export function hex(h) {
  const n = parseInt(h.replace('#', ''), 16);
  return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
}

export const shade = (c, k) => [Math.min(1, c[0] * k), Math.min(1, c[1] * k), Math.min(1, c[2] * k)];
export const mix = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];

const ICO = (() => {
  const t = (1 + Math.sqrt(5)) / 2;
  const v = [[-1, t, 0], [1, t, 0], [-1, -t, 0], [1, -t, 0], [0, -1, t], [0, 1, t], [0, -1, -t], [0, 1, -t], [t, 0, -1], [t, 0, 1], [-t, 0, -1], [-t, 0, 1]].map((p) => {
    const l = Math.hypot(...p);
    return p.map((x) => x / l);
  });
  const f = [[0, 11, 5], [0, 5, 1], [0, 1, 7], [0, 7, 10], [0, 10, 11], [1, 5, 9], [5, 11, 4], [11, 10, 2], [10, 7, 6], [7, 1, 8], [3, 9, 4], [3, 4, 2], [3, 2, 6], [3, 6, 8], [3, 8, 9], [4, 9, 5], [2, 4, 11], [6, 2, 10], [8, 6, 7], [9, 8, 1]];
  return { v, f };
})();

function subdivide(v, f) {
  const verts = v.map((x) => x.slice());
  const cache = new Map();
  const mid = (a, b) => {
    const k = a < b ? a + '_' + b : b + '_' + a;
    if (cache.has(k)) return cache.get(k);
    const p = [(verts[a][0] + verts[b][0]) / 2, (verts[a][1] + verts[b][1]) / 2, (verts[a][2] + verts[b][2]) / 2];
    const l = Math.hypot(...p);
    verts.push(p.map((x) => x / l));
    cache.set(k, verts.length - 1);
    return verts.length - 1;
  };
  const faces = [];
  for (const [a, b, c] of f) {
    const ab = mid(a, b), bc = mid(b, c), ca = mid(c, a);
    faces.push([a, ab, ca], [b, bc, ab], [c, ca, bc], [ab, bc, ca]);
  }
  return { v: verts, f: faces };
}
const ICO1 = subdivide(ICO.v, ICO.f);

export class Geo {
  constructor() {
    /** @type {number[]} */
    /** vertex data, grown by doubling (no per-number array pushes) */
    this.v = new Float32Array(9600);
    this.n = 0;
    // current transform: translate, rotY, scale
    this.tx = 0; this.ty = 0; this.tz = 0; this.ry = 0; this.s = 1; this.sy = 1;
    this.seed = 1;
    /** sway weight for the next triangles; vertices above swayY sway more */
    this.sway = 0;
    this.swayY = 0;
  }
  /** Foliage mode: vertices sway in proportion to their height above the base. @param {number} k */
  wind(k, baseY = 0) { this.sway = k; this.swayY = baseY; return this; }
  /**
   * Polished metal, 0..1: a highlight where the sun catches it. Carried in
   * the same weight as the sway, below zero, so it costs no extra data.
   */
  shine(k) { this.sway = -0.9 * k; return this; }
  /** Its own light: drawn at its own colour whatever the hour (eyes, coals, crystals). */
  glow(k) { this.sway = k ? -2 : 0; return this; }
  rand() {
    this.seed = (this.seed * 16807) % 2147483647;
    return (this.seed - 1) / 2147483646;
  }
  at(x = 0, y = 0, z = 0, ry = 0, s = 1, sy = s) {
    this.tx = x; this.ty = y; this.tz = z; this.ry = ry; this.s = s; this.sy = sy;
    return this;
  }
  xf(p) {
    const c = Math.cos(this.ry), s = Math.sin(this.ry);
    const x = p[0] * this.s, y = p[1] * this.sy, z = p[2] * this.s;
    return [x * c + z * s + this.tx, y + this.ty, -x * s + z * c + this.tz];
  }
  /** Add one triangle (local coords), counter-clockwise when seen from outside. */
  tri(a, b, c, col) {
    this.triW(this.xf(a), this.xf(b), this.xf(c), col, col, col);
  }
  /** A triangle already in world space, with a colour per corner. */
  triW(A, B, C, ca, cb, cc) {
    const ux = B[0] - A[0], uy = B[1] - A[1], uz = B[2] - A[2];
    const vx = C[0] - A[0], vy = C[1] - A[1], vz = C[2] - A[2];
    let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    const l = Math.hypot(nx, ny, nz) || 1;
    nx /= l; ny /= l; nz /= l;
    const sw = this.sway, by = this.swayY + this.ty;
    const k = (P) => (sw < 0 ? sw : sw ? Math.max(0, Math.min(1.5, (P[1] - by) * 0.45)) * sw : 0);
    this.put(A, nx, ny, nz, ca, k(A));
    this.put(B, nx, ny, nz, cb, k(B));
    this.put(C, nx, ny, nz, cc, k(C));
  }
  /** Append one vertex. */
  put(P, nx, ny, nz, c, sway) {
    if (this.n + STRIDE > this.v.length) { const b = new Float32Array(this.v.length * 2); b.set(this.v); this.v = b; }
    const v = this.v, o = this.n;
    v[o] = P[0]; v[o + 1] = P[1]; v[o + 2] = P[2]; v[o + 3] = nx; v[o + 4] = ny; v[o + 5] = nz;
    v[o + 6] = c[0]; v[o + 7] = c[1]; v[o + 8] = c[2]; v[o + 9] = sway;
    this.n = o + STRIDE;
  }

  /** A world-space triangle with a normal and colour per corner (terrain). */
  triN(A, B, C, ca, cb, cc, na, nb, nc) {
    this.put(A, na[0], na[1], na[2], ca, 0);
    this.put(B, nb[0], nb[1], nb[2], cb, 0);
    this.put(C, nc[0], nc[1], nc[2], cc, 0);
  }

  /**
   * Smooth normals over vertices [from, to) that share a position, averaging
   * only faces within `crease` radians of each other (area-weighted, since
   * the face normals are summed before normalising). With colors, shared
   * corners also average their colours: soft gradients for terrain. Corners
   * count as shared within 1/grid metres (finer for small things like faces).
   */
  smooth(from = 0, to = this.count, crease = 0.75, colors = false, grid = 32) {
    const v = this.v, S = STRIDE;
    const cosC = Math.cos(crease);
    const n = to - from;
    if (n <= 0) return this;
    // group corners that share a position: a numeric key per quantised
    // position, and a linked list through the vertices of each group
    /** @type {Map<number, number>} */
    const head = new Map();
    const next = new Int32Array(n).fill(-1);
    for (let i = 0; i < n; i++) {
      const o = (from + i) * S;
      const kx = Math.round(v[o] * grid) + 524288, kz = Math.round(v[o + 2] * grid) + 524288, ky = Math.round(v[o + 1] * grid) & 2047;
      const key = (kx * 2097152 + kz) * 2048 + ky;
      const h = head.get(key);
      if (h !== undefined) next[i] = h;
      head.set(key, i);
    }
    const out = new Float32Array(n * 6);
    const has = new Uint8Array(n);
    for (const first of head.values()) {
      if (next[first] < 0) continue; // a lone corner keeps its face normal
      for (let i = first; i >= 0; i = next[i]) {
        const o = (from + i) * S;
        const nx = v[o + 3], ny = v[o + 4], nz = v[o + 5];
        let sx = 0, sy = 0, sz = 0, r = 0, g = 0, b = 0, c = 0;
        for (let j = first; j >= 0; j = next[j]) {
          const q = (from + j) * S;
          if (nx * v[q + 3] + ny * v[q + 4] + nz * v[q + 5] < cosC) continue;
          sx += v[q + 3]; sy += v[q + 4]; sz += v[q + 5];
          if (colors) { r += v[q + 6]; g += v[q + 7]; b += v[q + 8]; c++; }
        }
        const l = Math.hypot(sx, sy, sz) || 1, w = i * 6;
        out[w] = sx / l; out[w + 1] = sy / l; out[w + 2] = sz / l;
        if (colors && c) { out[w + 3] = r / c; out[w + 4] = g / c; out[w + 5] = b / c; has[i] = 2; } else has[i] = 1;
      }
    }
    for (let i = 0; i < n; i++) {
      if (!has[i]) continue;
      const o = (from + i) * S, w = i * 6;
      v[o + 3] = out[w]; v[o + 4] = out[w + 1]; v[o + 5] = out[w + 2];
      if (has[i] === 2) { v[o + 6] = out[w + 3]; v[o + 7] = out[w + 4]; v[o + 8] = out[w + 5]; }
    }
    return this;
  }

  quad(a, b, c, d, col) { this.tri(a, b, c, col); this.tri(a, c, d, col); }

  /** Axis-aligned box centered at (cx, cy, cz), optional local yaw. */
  box(cx, cy, cz, sx, sy, sz, col, ry = 0, vary = 0.06) {
    const hx = sx / 2, hy = sy / 2, hz = sz / 2;
    const c = Math.cos(ry), s = Math.sin(ry);
    const P = (x, y, z) => [cx + x * c + z * s, cy + y, cz - x * s + z * c];
    const v = [P(-hx, -hy, -hz), P(hx, -hy, -hz), P(hx, hy, -hz), P(-hx, hy, -hz), P(-hx, -hy, hz), P(hx, -hy, hz), P(hx, hy, hz), P(-hx, hy, hz)];
    const k = () => shade(col, 1 - vary + this.rand() * vary * 2);
    this.quad(v[4], v[5], v[6], v[7], k()); // +z
    this.quad(v[1], v[0], v[3], v[2], k()); // -z
    this.quad(v[5], v[1], v[2], v[6], k()); // +x
    this.quad(v[0], v[4], v[7], v[3], k()); // -x
    this.quad(v[7], v[6], v[2], v[3], k()); // top
    this.quad(v[0], v[1], v[5], v[4], k()); // bottom
    return this;
  }

  /** Frustum / cylinder / cone along +y from (cx, y0, cz). */
  cyl(cx, y0, cz, r0, r1, h, n, col, opts = {}) {
    const { top = true, bottom = false, colTop = null, tipX = 0, tipZ = 0, vary = 0.07, rot = 0 } = opts;
    for (let i = 0; i < n; i++) {
      const a0 = rot + (i / n) * Math.PI * 2, a1 = rot + ((i + 1) / n) * Math.PI * 2;
      const b0 = [cx + Math.cos(a0) * r0, y0, cz + Math.sin(a0) * r0];
      const b1 = [cx + Math.cos(a1) * r0, y0, cz + Math.sin(a1) * r0];
      const t0 = [cx + tipX + Math.cos(a0) * r1, y0 + h, cz + tipZ + Math.sin(a0) * r1];
      const t1 = [cx + tipX + Math.cos(a1) * r1, y0 + h, cz + tipZ + Math.sin(a1) * r1];
      const c = shade(col, 1 - vary + this.rand() * vary * 2);
      if (r1 > 0.0001) this.quad(b1, b0, t0, t1, c);
      else this.tri(b1, b0, t0, c);
      if (top && r1 > 0.0001) this.tri([cx + tipX, y0 + h, cz + tipZ], t1, t0, colTop || shade(col, 1.08));
      if (bottom) this.tri([cx, y0, cz], b0, b1, shade(col, 0.7));
    }
    return this;
  }

  /** Low-poly sphere (icosahedron, detail 0 or 1), optional jitter for rocks. */
  ball(cx, cy, cz, r, col, opts = {}) {
    const { detail = 1, jitter = 0, sy = 1, sx = 1, sz = 1, vary = 0.08, flatBottom = false } = opts;
    const src = detail ? ICO1 : ICO;
    const verts = src.v.map((p) => {
      const j = jitter ? 1 + (this.rand() - 0.5) * jitter : 1;
      let y = p[1] * r * sy * j;
      if (flatBottom && y < 0) y *= 0.25;
      return [cx + p[0] * r * sx * j, cy + y, cz + p[2] * r * sz * j];
    });
    for (const [a, b, c] of src.f) this.tri(verts[a], verts[c], verts[b], shade(col, 1 - vary + this.rand() * vary * 2));
    return this;
  }

  /** A tapered tube from a to b: arms, legs, branches, shafts. Capped at both ends unless told not to. */
  limb(a, b, r0, r1, n, col, opts = {}) {
    const { vary = 0.05, caps = true, flat = 1 } = opts;
    const dx = b[0] - a[0], dy = b[1] - a[1], dz = b[2] - a[2], L = Math.hypot(dx, dy, dz) || 1;
    const w = [dx / L, dy / L, dz / L];
    // two axes square to it; flat < 1 squashes the tube along the second
    const up = Math.abs(w[1]) > 0.92 ? [0, 0, 1] : [0, 1, 0];
    let ux = up[1] * w[2] - up[2] * w[1], uy = up[2] * w[0] - up[0] * w[2], uz = up[0] * w[1] - up[1] * w[0];
    const ul = Math.hypot(ux, uy, uz) || 1; ux /= ul; uy /= ul; uz /= ul;
    const vx = w[1] * uz - w[2] * uy, vy = w[2] * ux - w[0] * uz, vz = w[0] * uy - w[1] * ux;
    const at = (P, r, t) => { const c = Math.cos(t) * r, s = Math.sin(t) * r * flat; return [P[0] + ux * c + vx * s, P[1] + uy * c + vy * s, P[2] + uz * c + vz * s]; };
    for (let i = 0; i < n; i++) {
      const t0 = (i / n) * Math.PI * 2, t1 = ((i + 1) / n) * Math.PI * 2, c = shade(col, 1 - vary + this.rand() * vary * 2);
      const a0 = at(a, r0, t0), a1 = at(a, r0, t1), b0 = at(b, r1, t0), b1 = at(b, r1, t1);
      if (r1 > 0.0001) this.quad(a0, a1, b1, b0, c); else this.tri(a0, a1, b0, c);
      if (caps) { this.tri(a, a1, a0, c); if (r1 > 0.0001) this.tri(b, b0, b1, c); }
    }
    return this;
  }

  /** Triangular prism roof along local x. */
  roof(cx, y0, cz, w, d, h, col, ry = 0, overhang = 0.2) {
    const c = Math.cos(ry), s = Math.sin(ry);
    const P = (x, y, z) => [cx + x * c + z * s, y0 + y, cz - x * s + z * c];
    const hw = w / 2 + overhang, hd = d / 2 + overhang;
    const a = P(-hw, 0, -hd), b = P(hw, 0, -hd), cc = P(hw, 0, hd), dd = P(-hw, 0, hd);
    const e = P(-hw, h, 0), f = P(hw, h, 0);
    this.quad(dd, cc, f, e, col);
    this.quad(b, a, e, f, shade(col, 0.85));
    this.tri(a, dd, e, shade(col, 0.75));
    this.tri(cc, b, f, shade(col, 0.75));
    this.quad(a, b, cc, dd, shade(col, 0.5));
    return this;
  }

  /** Flat ring on the ground (for selection, auras). */
  ring(r0, r1, n, col) {
    for (let i = 0; i < n; i++) {
      const a0 = (i / n) * Math.PI * 2, a1 = ((i + 1) / n) * Math.PI * 2;
      const p0 = [Math.cos(a0) * r0, 0, Math.sin(a0) * r0], p1 = [Math.cos(a1) * r0, 0, Math.sin(a1) * r0];
      const q0 = [Math.cos(a0) * r1, 0, Math.sin(a0) * r1], q1 = [Math.cos(a1) * r1, 0, Math.sin(a1) * r1];
      this.quad(p0, q0, q1, p1, col);
    }
    return this;
  }
  disc(r, n, col) {
    for (let i = 0; i < n; i++) {
      const a0 = (i / n) * Math.PI * 2, a1 = ((i + 1) / n) * Math.PI * 2;
      this.tri([0, 0, 0], [Math.cos(a1) * r, 0, Math.sin(a1) * r], [Math.cos(a0) * r, 0, Math.sin(a0) * r], col);
    }
    return this;
  }

  /**
   * Copy a prefab's vertices in, scaled, turned about y and moved: a CPU
   * instance. Normals turn with it; colours and sway weights carry over.
   * tint multiplies the colours (per-prop variety); flag is added to every
   * sway weight (the cutaway mark, see scenery.js).
   * sy, when given, stretches it upward apart from s (tall slim giants).
   * @param {Geo} pf @param {number[]|null} [tint] @param {number} [flag] @param {number} [sy]
   */
  stamp(pf, x, y, z, s, ry, tint = null, flag = 0, sy = s) {
    const tr = tint ? tint[0] : 1, tg = tint ? tint[1] : 1, tb = tint ? tint[2] : 1;
    const src = pf.v, n = pf.n;
    while (this.n + n > this.v.length) { const b = new Float32Array(this.v.length * 2); b.set(this.v); this.v = b; }
    const v = this.v, c = Math.cos(ry), sn = Math.sin(ry);
    let o = this.n;
    for (let i = 0; i < n; i += STRIDE, o += STRIDE) {
      const px = src[i] * s, pz = src[i + 2] * s, nx = src[i + 3], nz = src[i + 5];
      v[o] = px * c + pz * sn + x; v[o + 1] = src[i + 1] * sy + y; v[o + 2] = -px * sn + pz * c + z;
      v[o + 3] = nx * c + nz * sn; v[o + 4] = src[i + 4]; v[o + 5] = -nx * sn + nz * c;
      v[o + 6] = Math.min(1, src[i + 6] * tr); v[o + 7] = Math.min(1, src[i + 7] * tg); v[o + 8] = Math.min(1, src[i + 8] * tb); v[o + 9] = src[i + 9] + flag;
    }
    this.n = o;
    return this;
  }

  /** Add a flag to the sway weight of vertices [from, to) (the cutaway mark). */
  flag(from, to, k) {
    for (let o = from * STRIDE + 9; o < to * STRIDE; o += STRIDE) this.v[o] += k;
    return this;
  }

  get count() { return this.n / STRIDE; }
  data() { return this.v.slice(0, this.n); }
}
