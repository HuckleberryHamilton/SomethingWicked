// @ts-check
// Flat-shaded low-poly geometry builder. Every triangle gets its own face
// normal and color, which is what gives the faceted, hand-cut look.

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
    this.v = [];
    // current transform: translate, rotY, scale
    this.tx = 0; this.ty = 0; this.tz = 0; this.ry = 0; this.s = 1; this.sy = 1;
    this.seed = 1;
  }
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
    const A = this.xf(a), B = this.xf(b), C = this.xf(c);
    const ux = B[0] - A[0], uy = B[1] - A[1], uz = B[2] - A[2];
    const vx = C[0] - A[0], vy = C[1] - A[1], vz = C[2] - A[2];
    let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    const l = Math.hypot(nx, ny, nz) || 1;
    nx /= l; ny /= l; nz /= l;
    for (const P of [A, B, C]) this.v.push(P[0], P[1], P[2], nx, ny, nz, col[0], col[1], col[2]);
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
    const { detail = 1, jitter = 0, sy = 1, vary = 0.08, flatBottom = false } = opts;
    const src = detail ? ICO1 : ICO;
    const verts = src.v.map((p) => {
      const j = jitter ? 1 + (this.rand() - 0.5) * jitter : 1;
      let y = p[1] * r * sy * j;
      if (flatBottom && y < 0) y *= 0.25;
      return [cx + p[0] * r * j, cy + y, cz + p[2] * r * j];
    });
    for (const [a, b, c] of src.f) this.tri(verts[a], verts[c], verts[b], shade(col, 1 - vary + this.rand() * vary * 2));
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

  get count() { return this.v.length / 9; }
  data() { return new Float32Array(this.v); }
}
