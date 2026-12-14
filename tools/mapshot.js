// @ts-check
// Paint the whole valley map to a PNG, as a witch sees it (hunters at the
// top, east on the left), with the rev10 additions: the flanks of the wider
// middle, the passes (snow above the snowline), and the four cave networks
// drawn where they lie under the mountains, with their mouths and seals.
//
//   node tools/mapshot.js [out.png] [seed] [--scale 2]
//
// Also prints the numbers b2 and the builds plug into (mouths, seals, halls,
// pass points), so the layout notes can be checked against the code.
import { writeFileSync } from 'node:fs';
import { deflateSync } from 'node:zlib';
import { VALLEY } from '../shared/constants.js';
import { zoneAt } from '../shared/zones.js';
import { outsideCore, outside, passAt, beckAt, onBeckBridge, flankOf, hinterlandAt, PASSES, FLANKS, SNOWLINE } from '../shared/shape.js';
import { roadX } from '../shared/world.js';
import { buildCaves, caveFloor, caveWarded, CTILE } from '../shared/caves.js';

const args = process.argv.slice(2);
const out = args.find((a) => a.endsWith('.png')) || 'map-rev10.png';
const seed = Number(args.find((a) => /^\d+$/.test(a)) || 20261204);
const si = args.indexOf('--scale');
const S = si >= 0 ? Number(args[si + 1]) : 1;

const MX = 420, H = VALLEY.half;
const W = Math.ceil(MX * 2 * S), Hh = Math.ceil(H * 2 * S);
const px = new Uint8Array(W * Hh * 4);
// in-game band colours (hud.js BAND) and the hinterland tints
const BAND = [[63, 92, 58], [75, 90, 56], [72, 66, 84], [106, 82, 58], [104, 92, 64]];
const HL = { witch: [52, 92, 80], hunter: [128, 92, 60] };
const BG = [16, 14, 20];
const caves = buildCaves(seed);

const set = (i, j, c, a = 1) => {
  if (i < 0 || j < 0 || i >= W || j >= Hh) return;
  const o = (j * W + i) * 4;
  px[o] = px[o] * (1 - a) + c[0] * a; px[o + 1] = px[o + 1] * (1 - a) + c[1] * a; px[o + 2] = px[o + 2] * (1 - a) + c[2] * a; px[o + 3] = 255;
};
// witch view: up the screen is +z, and screen-right is -x
const toI = (x) => Math.round((MX - x) * S), toJ = (z) => Math.round((H - z) * S);

for (let j = 0; j < Hh; j++) {
  const z = H - (j + 0.5) / S;
  const rx = roadX(z);
  for (let i = 0; i < W; i++) {
    const x = MX - (i + 0.5) / S;
    const o = outside(x, z);
    let c = BG;
    // caves first, so the valley draws over their mouth tunnels
    for (const n of caves) {
      if (caveFloor(n, x, z)) c = caveWarded(n, z) ? [150, 64, 56] : [196, 104, 70];
    }
    // the becks run under the mountain too: show their whole course
    const bk = Math.abs(z) > VALLEY.havenEdge && outsideCore(x, z) > 0 ? beckAt(x, z) : 0;
    if (bk > 0) c = [70, 130, 210];
    if (o <= 0) {
      const P = passAt(x, z);
      if (P && outsideCore(x, z) > 0 && !flankOf(x, z)) c = P.climb >= SNOWLINE ? [222, 228, 236] : [92, 150, 80];
      else if (flankOf(x, z)) c = [104, 88, 140];
      else {
        c = BAND[zoneAt(z)];
        const hl = hinterlandAt(x, z);
        if (hl) c = HL[hl];
      }
      if (Math.abs(x - rx) < 1.6 && outsideCore(x, z) < 0) c = [140, 118, 86];
      if (o > -1.5) c = c.map((v) => v * 0.55);
      if (bk > 0) c = onBeckBridge(x, z) ? [120, 90, 60] : [70, 130, 210];
    }
    set(i, j, c);
  }
}
const dot = (x, z, r, c) => { for (let dj = -r; dj <= r; dj++) for (let di = -r; di <= r; di++) if (di * di + dj * dj <= r * r) set(toI(x) + di, toJ(z) + dj, c); };
for (const n of caves) {
  for (const m of n.mouths) dot(m.x, m.z, Math.round(4 * S), m.kind === 'home' ? (n.owner === 'witch' ? [180, 140, 255] : [255, 170, 90]) : [255, 240, 120]);
  // the seal: a bar across the tunnel
  for (const g of n.seal.gates) for (let k = -5; k <= 5; k++) dot(g.x + k, g.z, Math.round(1.5 * S), [20, 20, 24]);
  dot(n.hall.x, n.hall.z, Math.round(3 * S), [255, 90, 70]);
}
for (const P of PASSES) for (const [k, p] of Object.entries(P.named)) dot(p.x, p.z, Math.round((p.tier === 0 && k !== 'summit' ? 2 : 3) * S), p.tier === 2 ? [160, 60, 160] : [40, 60, 40]);

// PNG
const crcT = new Uint32Array(256).map((_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
const crc = (b) => { let c = 0xffffffff; for (const v of b) c = crcT[(c ^ v) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
const chunk = (t, d) => { const len = Buffer.alloc(4); len.writeUInt32BE(d.length); const td = Buffer.concat([Buffer.from(t), d]); const c = Buffer.alloc(4); c.writeUInt32BE(crc(td)); return Buffer.concat([len, td, c]); };
const raw = Buffer.alloc((W * 4 + 1) * Hh);
for (let j = 0; j < Hh; j++) { raw[j * (W * 4 + 1)] = 0; Buffer.from(px.buffer, j * W * 4, W * 4).copy(raw, j * (W * 4 + 1) + 1); }
const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(W, 0); ihdr.writeUInt32BE(Hh, 4); ihdr[8] = 8; ihdr[9] = 6;
writeFileSync(out, Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]));

// the numbers
const r = (v) => Math.round(v);
console.log(`map: ${out} (${W}x${Hh}, seed ${seed})`);
for (const F of FLANKS) console.log(`flank ${F.id} "${F.name}" side ${F.side < 0 ? 'west' : 'east'} up to ${F.w} m wide, centred z ${F.z}`);
for (const P of PASSES) console.log(`pass ${P.id} "${P.name}" (${P.faction}) trail ${r(P.length)} m + spur ${r(P.spurLength)} m; ` + Object.entries(P.named).map(([k, p]) => `${k}${p.tier === 2 ? '*' : ''} (${r(p.x)}, ${r(p.z)})`).join(', ') + `; beck crosses at (${r(P.beck.bridge.x)}, ${r(P.beck.bridge.z)}), ${P.beck.feature} (* = side ledge)`);
for (const n of caves) {
  const area = n.tiles.reduce((a, t) => a + t, 0) * CTILE * CTILE;
  console.log(`cave ${n.id} "${n.name}" (${n.owner}) floor ${area} m², ${n.chambers.length} chambers, ${n.spots.length} spots; ` + n.mouths.map((m) => `${m.kind} mouth (${r(m.x)}, ${r(m.z)})`).join(', ') + `; ${n.links.length} links, seal z ${n.seal.z} with ${n.seal.gates.length} gate(s); hall (${r(n.hall.x)}, ${r(n.hall.z)}); sim dx ${n.dx}`);
}
