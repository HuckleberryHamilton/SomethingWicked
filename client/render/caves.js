// @ts-check
// rev10: drawing the Deeps. A network is far bigger than a delve (up to
// about 140 x 240 tiles), so the scene never builds all of it: it builds a
// window of tiles round the heir, shaped like a delve layout, and hands that
// to the delve machinery (mesh, fog of war, the dark, the lamplight, the
// minimap). When the heir walks near the window's edge, a new window is
// built where they are. What the heir has seen of the network is kept for
// the whole network, so the dark doesn't come back as the window moves.
import { CTILE, inCaveSpace, caveOf, caveWarded } from '../../shared/caves.js';
import { DELVE_KINDS } from '../../shared/delves.js';

/** Window size in tiles, and how far the heir may stray from its middle before it moves. */
const WIN = 72;
const SLIDE = 18;

/** The look of the Deeps: the delve cave look, a little colder and darker. */
export const CAVE_K = {
  ...DELVE_KINDS.cave,
  name: 'Deep',
  look: { ...DELVE_KINDS.cave.look, floor: '#45403b', floor2: '#544c44', wall: '#302b28', wall2: '#463f39', light: [0.95, 0.72, 0.45], fog: '#070607', wallH: 2.1 },
};

/** What each heir has seen of each network, kept across windows. @type {Map<string, Uint8Array>} */
const seenNet = new Map();

/** A small stable hash for dressing. */
const hash = (a, b, s) => {
  let h = (Math.imul(a | 0, 374761393) + Math.imul(b | 0, 668265263) + Math.imul(s, 2147483647)) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
};

/** Copy a window's seen tiles back into the network's record. */
function flush(D) {
  const I = D?.info;
  if (!I || !I.cave) return;
  const all = seenNet.get(I.cave);
  if (!all) return;
  const { N, Nz } = I.net;
  for (let j = 0; j < WIN; j++) for (let i = 0; i < WIN; i++) {
    if (!D.seen[j * WIN + i]) continue;
    const gi = I.wx0 + i, gj = I.wz0 + j;
    if (gi < N && gj < Nz) all[gj * N + gi] = 1;
  }
}

/**
 * The delve-like view of the cave the heir stands in, or null in the valley.
 * Returns the scene's current view (same id) while the heir is still well
 * inside its window, so the scene keeps its mesh.
 * @param {any} scene the Scene (for its world, and the view it holds now)
 * @param {{x:number, z:number}} me
 * @param {string} faction
 */
export function caveView(scene, me, faction) {
  const D = scene.delve;
  if (!inCaveSpace(me.x)) { if (D?.info?.cave) flush(D); return null; }
  const net = caveOf(scene.world.caves || [], me.x);
  if (!net) return null;
  const X0 = net.x0 + net.dx, Z0 = net.z0;
  const ti = Math.floor((me.x - X0) / CTILE), tj = Math.floor((me.z - Z0) / CTILE);
  if (D?.info?.cave === net.id) {
    const I = D.info;
    if (Math.abs(ti - (I.wx0 + WIN / 2)) < SLIDE && Math.abs(tj - (I.wz0 + WIN / 2)) < SLIDE) return I;
    flush(D);
  }
  if (!seenNet.has(net.id)) seenNet.set(net.id, new Uint8Array(net.N * net.Nz));
  const all = /** @type {Uint8Array} */ (seenNet.get(net.id));
  const wx0 = ti - WIN / 2, wz0 = tj - WIN / 2;
  const tiles = new Uint8Array(WIN * WIN), seen = new Uint8Array(WIN * WIN);
  /** @type {{x:number, z:number, r:number}[]} */
  const props = [];
  for (let j = 0; j < WIN; j++) for (let i = 0; i < WIN; i++) {
    const gi = wx0 + i, gj = wz0 + j;
    if (gi < 0 || gj < 0 || gi >= net.N || gj >= net.Nz) continue;
    const k = gj * net.N + gi;
    seen[j * WIN + i] = all[k];
    if (net.tiles[k] !== 1) continue;
    tiles[j * WIN + i] = 1;
    // stalagmites and glowcaps by the walls, now and then
    const wallBy = [[1, 0], [-1, 0], [0, 1], [0, -1]].some(([a, b]) => net.tiles[(gj + b) * net.N + gi + a] !== 1);
    if (wallBy && hash(gi, gj, 7) > 0.93) props.push({ x: (i + 0.5) * CTILE, z: (j + 0.5) * CTILE, r: 1 + hash(gi, gj, 9) * 2 });
  }
  const ox = X0 + wx0 * CTILE, oz = Z0 + wz0 * CTILE;
  const home = net.mouths.find((m) => m.kind === 'home') || net.mouths[0];
  const con = net.mouths.find((m) => m.kind === 'contested') || net.mouths[1];
  const layout = {
    N: WIN, tiles, rooms: [], props, torches: [],
    // the delve machinery draws a way out at start and hall: here, the two mouths
    start: { x: home.cx - ox, z: home.cz - oz },
    hall: { x: con.cx - ox, z: con.cz - oz },
  };
  return {
    id: `cave:${net.id}:${wx0}:${wz0}`, cave: net.id, net, kind: 'cave', K: CAVE_K, layout, seen,
    ox, oz, wx0, wz0, name: net.name, cleared: true,
    // the seal: cold light across the gates for the side it shuts out
    seal: faction === net.owner ? null : net.seal.gates.map((g) => ({ x: g.x + net.dx, z: g.z })),
    owner: net.owner, warded: (z) => caveWarded(net, z),
  };
}

const WARD_COL = { witch: [0.65, 0.49, 1, 0.7], hunter: [1, 0.6, 0.29, 0.7] };

/**
 * Below in the Deeps: the seal's wardstones at each gate, in the owners'
 * colour, and for the side it shuts out a curtain of cold light across it.
 * @param {any} scene @param {Float32Array} m a scratch matrix
 */
export function drawCave(scene, m, trs) {
  const D = scene.delve, I = D?.info;
  if (!I?.cave) return;
  const R = scene.r, T = scene.time, net = I.net;
  for (const g of net.seal.gates) {
    const x = g.x + net.dx, z = g.z;
    if (!scene.near(x, z, 45) || scene.hiddenByFog(x, z)) continue;
    for (const s of [-1, 1]) {
      trs(m, x + s * 2.6, 0.9 + Math.sin(T * 1.7 + s) * 0.08, z, T * 0.6 * s, 0.55, 1.2, 0.55);
      R.draw(scene.meshes.shrineCrystal, m, WARD_COL[net.owner], 1, 0.35);
    }
    if (I.seal && Math.random() < 0.5) {
      // cold light: motes rising along the line they cannot cross
      const px = x + (Math.random() - 0.5) * 5;
      scene.particles.push({ x: px, y: 0.2, z: z + (Math.random() - 0.5) * 0.4, vx: 0, vy: 0.9 + Math.random() * 0.6, vz: 0, life: 1.6, t: 1.6, col: [0.6, 0.85, 1], size: 0.22, g: 0, star: Math.random() < 0.3 });
    }
  }
}

/**
 * In the valley: the cave mouths, a dark way down at the foot of the wall
 * with a faint glow to find it by (the flank mouths a little brighter, cold
 * air breathing out of them).
 */
export function drawMouths(scene, m, trs) {
  if (scene.delve) return;
  const R = scene.r, H = scene.world.heightAt, T = scene.time;
  for (const net of scene.world.caves || []) {
    for (const mo of net.mouths) {
      if (!scene.near(mo.x, mo.z, 70)) continue;
      const y = H(mo.x, mo.z);
      if (!scene.inView(mo.x, y + 1.5, mo.z, 5)) continue;
      // face out of the wall, into the valley
      trs(m, mo.x, y, mo.z, net.side < 0 ? -Math.PI / 2 : Math.PI / 2, 1.5);
      R.draw(scene.meshes.dm_cave, m);
      const col = mo.kind === 'contested' ? [0.7, 0.8, 1] : net.owner === 'witch' ? [0.75, 0.6, 1] : [1, 0.7, 0.45];
      if (Math.random() < 0.25) scene.burst(mo.x + (Math.random() - 0.5) * 2.5, y + 0.5, mo.z, 1, col, 0.6, 1.4, 0.4, -1, Math.random() < 0.4);
      scene.glints.push(mo.x, y + 4 + Math.sin(T * 2 + mo.z) * 0.15, mo.z, col[0], col[1], col[2], 0.8, -(1.1 + 0.3 * Math.sin(T * 4 + mo.x)));
    }
  }
}
