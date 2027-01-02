// @ts-check
// World view: builds static chunks lazily, interpolates replicated entities,
// runs cosmetic effects, owns the camera and answers screen-space picking.
import { Renderer, CUT_LIFT, defaultGrade } from './gl.js';
import { mat4, perspective, lookAt, mul, invert, trs, attach, transform4, ortho } from './mat.js';
import { Geo, hex, mix } from './geo.js';
import * as M from './models.js';
import { zoneAt } from '../../shared/zones.js';
import { modelOf, scaleOf } from '../../shared/data/monsters.js';
import { townOf, cachedHeight, roadX } from '../../shared/world.js';
import { regionPair, BIOMES } from '../../shared/regions.js';
import { DELVE_KINDS, DELVE_KIND_LIST, genLayout, reveal, DTILE } from '../../shared/delves.js';
import { caveView, drawCave, drawMouths, caveLights } from './caves.js';
import { buildGrass } from './grass.js';
import { artFx, flightEdge, drawFlight, artGround, artGroundGlow, drawArtFx, artSigns, ART_ZONES } from './arts.js';
import { inCaveSpace } from '../../shared/caves.js';
import { F } from '../../shared/protocol.js';
import { easeAngle, TURN_RATE } from './turn.js';
import { decorLinks, ITEMS } from '../../shared/data/items.js';
import { DYES, FACTION_DYE, HAT_LOOK, BOOT_LOOK, glintColour } from '../../shared/data/looks.js';

/** A trinket's flicker: once every `every` seconds, glints `gap` seconds apart. */
const GLINT = { every: 10, gap: 0.38 };
import { intake, walk, presence } from './views.js';
import { bodyOf, cullRadius, standY, monsterMeshes } from './bodies.js';
import { sphereNearSight, scenerySizes, VARIETY_DEFAULT, VARIETY_MAX } from './scenery.js';

const CHUNK = 24;
const ENV = [
  { fog: hex('#9fb0d4'), sky: hex('#cbd5ff'), sun: hex('#fff0d2') },
  { fog: hex('#8693ad'), sky: hex('#b9c4e6'), sun: hex('#f8e6c8') },
  { fog: hex('#4c4552'), sky: hex('#a596b0'), sun: hex('#ffb48c') },
  { fog: hex('#b09676'), sky: hex('#e3d2b8'), sun: hex('#ffe0b0') },
  { fog: hex('#d2bf98'), sky: hex('#f0e2c4'), sun: hex('#fff2d0') },
];
const RAID = { fog: hex('#3a2430'), sky: hex('#b08aa0'), sun: hex('#ff8a6a') };
/** Night falls with Raid Night: a cold moon, deep fog, and every fire matters. */
const NIGHT = { fog: hex('#141a2c'), sky: hex('#34406a'), sun: hex('#7f93d8') };
/**
 * The valley's year (shared/sim/calendar.js) leans the light a little: fresh
 * green in spring, warm in summer, amber in autumn, cold and snowy in winter.
 * w is how far the air leans, gw how far the ground does.
 */
const SEASON_LOOK = {
  spring: { fog: hex('#a9c7b6'), sky: hex('#d8eed9'), sun: hex('#fff6dc'), ground: hex('#5e9447'), w: 0.16, gw: 0.12 },
  summer: { fog: hex('#c9c3a2'), sky: hex('#e6efff'), sun: hex('#fff1c2'), ground: hex('#7c923d'), w: 0.12, gw: 0.1 },
  autumn: { fog: hex('#bb926a'), sky: hex('#ecd3b0'), sun: hex('#ffce8e'), ground: hex('#9b6a33'), w: 0.28, gw: 0.28 },
  winter: { fog: hex('#c3cfe0'), sky: hex('#e4ecf8'), sun: hex('#dfe8ff'), ground: hex('#e4eaf2'), w: 0.38, gw: 0.42 },
};
/** In a long freeze, winter bites harder. */
const FREEZE_LEAN = 1.4;
const FIRE = [1, 0.55, 0.22];
const FLASH = [1, 1, 1, 0.55];
/** Heirs are drawn a little over life size, so they read on a phone; where they stand and what hits them is unchanged. */
const HEIR_SCALE = 1.1;
/** where the hand of the arm just drawn is, for what it holds */
const HAND = new Float32Array(4);
/** How far the sun's shadow box reaches around the camera (metres, half-size). */
const SHADOW_R = 46;
const SUN = (() => { const v = [-0.45, 0.82, 0.35]; const l = Math.hypot(...v); return new Float32Array(v.map((x) => x / l)); })();
const FAC_COL = { witch: hex('#a77dff'), hunter: hex('#ff9a4a'), none: hex('#d8d8e0') };
const PROJ_COL = { doom: hex('#ff6a2a'), hex: hex('#c08cff'), bolt: hex('#e8edf2'), silver: hex('#dfe9ff'), spit: hex('#9cd35a'), drain: hex('#8ff4ff'), bastion: hex('#ffd27a'), leech: hex('#7dffb0'), stake: hex('#fff4d0'), barb: hex('#ff5a66') };
/** Gatherable nodes glint in their resource's colour so they read apart from scenery. */
export const NODE_GLINT = { timber: [1, 0.78, 0.42], stone: [0.82, 0.9, 1], herb: [0.55, 1, 0.5], ore: [1, 0.58, 0.32], moonshard: [0.62, 0.86, 1], glowcap: [0.6, 1, 0.85], jet: [0.7, 0.6, 0.9], frostwort: [0.5, 0.82, 1], skyiron: [0.55, 0.68, 1] };
/** Ambient motes by band: pollen at home, embers in the contested middle. */
const MOTE = [[1, 0.95, 0.7], [0.9, 1, 0.7], [1, 0.55, 0.3], [0.9, 1, 0.7], [1, 0.95, 0.7]];

/**
 * Plain weapon shots (not abilities) are a small shape with a streak behind
 * it and nothing else: no sparks. Abilities keep their particle trails.
 * head: [size, halo size] of the glowing ball (bolt draws the bolt mesh);
 * len/w: the streak's longest length and width; tc: the streak's colour.
 */
const SHOT_LOOK = {
  hex: { head: [0.12, 0.26], len: 1.8, w: 0.09, tc: hex('#a070ff') },
  bolt: { head: null, len: 2.2, w: 0.05, tc: [1, 0.78, 0.5] },
  spit: { head: [0.14, 0.24], len: 1.0, w: 0.08, tc: hex('#7cc24a') },
  drain: { head: [0.12, 0.24], len: 1.6, w: 0.07, tc: hex('#5fd8f0') },
  bastion: { head: [0.18, 0.34], len: 2.4, w: 0.1, tc: hex('#ffc260') },
};
/** How long a melee slash shows (ms). */
const SLASH_MS = 200;

/** The slash mesh: a 150 degree band in front, fading from the blade's end back to its start. */
function slashArc(col) {
  const g = new Geo(), n = 14, a0 = -1.3, a1 = 1.3;
  for (let i = 0; i < n; i++) {
    const t0 = i / n, t1 = (i + 1) / n;
    const pt = (t, r) => { const a = a0 + (a1 - a0) * t; return [Math.sin(a) * r, 0, Math.cos(a) * r]; };
    // t = 0 is where the stroke ends (bright, wide); t = 1 where it began
    const k = 1 - (t0 + t1) / 2, w0 = 0.08 + 0.3 * (1 - t0), w1 = 0.08 + 0.3 * (1 - t1);
    const c = col.map((x) => x * (0.15 + 0.85 * k * k));
    g.quad(pt(t0, 1), pt(t0, 1 - w0), pt(t1, 1 - w1), pt(t1, 1), c);
  }
  return g;
}

/** How long a melee swing takes on screen (ms). */
const SWING_MS = 320;
const REST = -0.3, RAISED = -0.95, STRUCK = 1.75, ROLL_UP = -0.35, ROLL_END = 0.6;
/**
 * Melee swing pose for t in 0..1: a quick raise over the shoulder, a slash
 * forward and down across the body, then recovery. Returns [weapon pitch,
 * weapon roll, body lean, trail strength]. Positive pitch tips the blade
 * toward where the heir faces; positive roll carries it across the body.
 * @param {number} t
 */
export function swingPose(t) {
  if (!(t >= 0) || t >= 1) return [REST, 0, 0, 0];
  if (t < 0.16) { const k = 1 - (1 - t / 0.16) ** 2; return [REST + (RAISED - REST) * k, ROLL_UP * k, -0.06 * k, 0]; }
  if (t < 0.44) { const k = 1 - (1 - (t - 0.16) / 0.28) ** 3; return [RAISED + (STRUCK - RAISED) * k, ROLL_UP + (ROLL_END - ROLL_UP) * k, -0.06 + 0.24 * k, 1]; }
  const u = (t - 0.44) / 0.56, k = u * u * (3 - 2 * u);
  return [STRUCK + (REST - STRUCK) * k, ROLL_END * (1 - k), 0.18 * (1 - k), 0];
}

/** How each kind of ground looks: its disc, its turning ring, its particles. */
const ZONE_LOOK = {
  cinders: { disc: [1, 0.35, 0.1, 1], ring: [1, 0.5, 0.15, 1], p: [1, 0.55, 0.2], rate: 0.8 },
  cauldron: { disc: [0.3, 0.85, 0.45, 1], ring: [0.5, 1, 0.6, 1], p: [0.6, 1, 0.65], rate: 0.6, up: true },
  caltrops: { disc: [0.55, 0.55, 0.6, 1], ring: [0.8, 0.8, 0.85, 1], p: [0.9, 0.9, 1], rate: 0.35, still: true },
  ...ART_ZONES, // rev18
};

export class Scene {
  /** @param {HTMLCanvasElement} canvas @param {any} world */
  constructor(canvas, world) {
    this.r = new Renderer(canvas);
    // heights are asked for hundreds of times a frame: cache them in tiles
    world.heightAt = cachedHeight(world.heightAt);
    this.world = world;
    /** @type {Map<string, {mesh:any, wmesh:any, cx:number, cz:number, bx:number, by:number, bz:number, br:number}>} */
    this.chunks = new Map();
    /** @type {string[]} */
    this.chunkQueue = [];
    this.chunkAt = { x: 1e9, z: 1e9 };
    /** chunks waiting for a rebuild (the size slider moved) */
    this.stale = new Set();
    /** scenery size variety, 0..VARIETY_MAX */
    this.variety = VARIETY_DEFAULT;
    /** tall scenery between camera and player dissolves */
    this.cutaway = true;
    /** props bucketed by chunk, so a chunk build only touches its own */
    this.propBins = new Map();
    // rock blockers are props too; their footprint is their collision radius
    // (b.r) and their own size (b.s) only makes them taller: drawing them at
    // b.r * b.s left rocks up to a quarter wider than where they block
    const blk = (world.blockers || []).filter((b) => !b.drawn).map((b) => ({ k: b.k, x: b.x, z: b.z, s: b.r, hs: b.s, r: b.rot, m: 1 }));
    /** every prop as drawn, with m: its size multiplier (see setVariety). g and hid are the world's giants (solid on the server): drop them and the giants draw at sapling size over their invisible trunks */
    this.allProps = [...world.props.map((p) => ({ k: p.k, x: p.x, z: p.z, s: p.s, r: p.r, g: p.g, hid: p.hid, m: 1 })), ...blk];
    for (const p of this.allProps) {
      const k = Math.floor(p.x / CHUNK) + ',' + Math.floor(p.z / CHUNK);
      let a = this.propBins.get(k);
      if (!a) this.propBins.set(k, (a = []));
      a.push(p);
    }
    this.sizeProps();
    /** waystones this House knows (set from inventory) */
    this.knownWays = new Set();
    this.extras = M.staticStructures(world);
    this.meshes = {};
    this.homes = new Map();
    this.views = new Map();
    this.fx = [];
    this.pt = new Float32Array(8 * 2048);
    this.ptN = 0;
    this.particles = [];
    this.nodesDown = new Set();
    this.camT = { x: 0, z: 0 };
    this.zoom = 1;
    this.yaw = 0.5;
    this.yawTarget = 0.5;
    this.env = { fog: [...ENV[0].fog], sky: [...ENV[0].sky], sun: [...ENV[0].sun], ground: [0.3, 0.35, 0.25] };
    this.waterDeep = [0.06, 0.16, 0.2];
    this.waterShallow = [0.25, 0.42, 0.42];
    /** @type {any[]} open delves out in the valley */
    this.delves = [];
    /** @type {any} the delve we are inside, if any */
    this.delve = null;
    this.simTime = 0;
    this.raid = false;
    /** 0 = full day, 1 = deep night (eased) */
    this.night = 0;
    this.shadows = true;
    /** lite effects: no ambient motes or node sparkle trails (battery) */
    this.lite = false;
    /** rev27: the Rich look (Options › Effects): glow, contact shade, grade, mist (post.js) */
    this.rich = false;
    /** the grade and glow for this frame, eased toward the place and hour */
    this.grade = defaultGrade();
    /** the camera's vertical field of view (radians), for the post passes */
    this.vfov = 0.5;
    /** Rich on a device that keeps falling behind: the contact shade goes first */
    this.aoOff = false;
    /** @type {Float32Array|null} the mist's floor, strength and reach, reused each frame */
    this.mistBuf = null;
    /** @type {Map<string, {mesh:any, cx:number, cz:number}|null>} Rich: grass tufts by chunk (null: nothing grows there) */
    this.grass = new Map();
    /** @type {{x:number, z:number, r:number}[]|null} where grass never grows */
    this.bare = null;
    /** which way the camera looked when the grass was made (it faces the camera) */
    this.grassSide = 0;
    this.lvp = mat4();
    this.pl = new Float32Array(16);
    this.pc = new Float32Array(12);
    this.vp = mat4(); this.view = mat4(); this.proj = mat4(); this.inv = mat4();
    this.camPos = new Float32Array(3);
    /** the camera's forward axis (unit), from yaw and pitch */
    this.camFwd = new Float32Array([0, -0.82, 0.57]);
    this.camDist = 46;
    this.w = 1; this.h = 1; this.dpr = 1;
    this.time = 0;
    this.objState = null;
    this.selfId = null;
    /** rev26: your own Crow Step or Smoke Step as your screen plays it: {at, dur} in ms */
    this.selfFlight = null;
    /** @type {Record<number, {lk?: number}>} player names and looks, from the snapshots */
    this.meta = {};
    this.faction = 'witch';
    this.moveMarker = null;
    /** @type {((dt:number)=>void)|null} */
    this.predict = null;
    this.shake = 0;
    /** star glints drawn this frame only (node beacons, caches) */
    this.glints = [];
    /** view-frustum planes (a, b, c, d) x 6, refreshed with the camera */
    this.planes = new Float32Array(24);
    /** ready-or-not nodes within 40 m of the camera, refreshed as it moves */
    this.nodesNear = [];
    this.nodesNearAt = { x: 1e9, z: 1e9 };
    this.frameN = 0;
    /** the shadow map is redrawn every other frame at high frame rates */
    this.shadowEvery = 1;
    this.shadowDirty = true;
    this.buildMeshes();
  }

  buildMeshes() {
    const R = this.r, m = this.meshes;
    const up = (g) => R.mesh(g.smooth(0, g.count, 0.8).data());
    // heirs are built as they are met (heirMesh): only their likenesses, for
    // illusions and revenants, and the weapons are made up front
    for (const f of /** @type {const} */ (['witch', 'hunter'])) m[f] = this.fine(M.likeness(f));
    for (const f of /** @type {const} */ (['witch', 'hunter'])) { m['sh_' + f] = R.mesh(M.shadowBody(f).data()); m['sh_' + f + '_hood'] = R.mesh(M.shadowBody(f, true).data()); }
    for (const k of Object.keys(M.WEAPON_MESH)) m['w_' + k] = this.fine(M.weapon(k));
    // every mesh the monster table names, so a new monster can't go undrawn
    for (const k of monsterMeshes()) if (!m[k]) m[k] = M.FINER.has(k) ? this.fine(M.monster(k)) : up(M.monster(k));
    for (const k of DELVE_KIND_LIST) m['dm_' + k] = R.mesh(M.delveMouth(k).data());
    // every kind of node the world holds (the pass's frostwort and sky-iron were missed until rev23, and a missing mesh stopped the frame)
    for (const k of new Set(this.world.nodes.map((n) => n.k))) m['n_' + k] = up(M.node(k));
    for (const k of ['shadow', 'ring', 'disc', 'orb', 'bolt', 'shrineCrystal', 'trap', 'cache', 'flame', 'keg', 'banner', 'brand', 'clock', 'hand', 'maw', 'boulder']) m[k] = up(M.simple(k));
    // a melee blow's slash: a thin arc in the side's colour, brightest where the blade ends
    for (const f of /** @type {const} */ (['witch', 'hunter'])) m['arc_' + f] = R.mesh(slashArc(mix(FAC_COL[f], [1, 1, 1], 0.35)).data());
  }

  /** Upload a mesh of small rounded things: normals soften across finer corners. */
  fine(g) { return this.r.mesh(g.smooth(0, g.count, 1.0, false, 256).data()); }

  /**
   * One part of an heir, built the first time somebody wears it: the body
   * (garb in its dye, head in the House's look, hat), an arm, a leg or a cape.
   * @param {'body'|'arm'|'leg'|'cape'} part @param {'witch'|'hunter'} f
   */
  heirMesh(part, f, dye, look, key = '') {
    const id = `h_${part}_${f}_${dye}_${look}_${key}`;
    let mesh = this.meshes[id];
    if (mesh) return mesh;
    let g;
    if (part === 'body') { g = f === 'witch' ? M.witchGarb(dye, look) : M.hunterGarb(dye, look); M.head(f, look, g); M.hat(f, key, look, g); }
    else if (part === 'arm') g = M.limb(f, 'arm', look, dye);
    else if (part === 'leg') g = M.limb(f, 'leg', 0, dye, key);
    else g = M.cape(f, dye, look);
    return (this.meshes[id] = mesh = this.fine(g));
  }

  /** How far terrain is kept and drawn (grows with zoom, since fog does). */
  viewRadius() { return Math.max(90, this.camDist * 2.3 + 34); }

  /**
   * Queue the chunks around (x, z), nearest first, and free the far ones.
   * The valley is big: only a neighbourhood of it lives on the GPU.
   */
  ensureChunks(x, z) {
    this.chunkAt = { x, z };
    const R = this.viewRadius() + CHUNK;
    /** @type {{k:string, d:number}[]} */
    const want = [];
    const i0 = Math.floor((x - R) / CHUNK), i1 = Math.floor((x + R) / CHUNK);
    const j0 = Math.floor((z - R) / CHUNK), j1 = Math.floor((z + R) / CHUNK);
    for (let i = i0; i <= i1; i++) {
      for (let j = j0; j <= j1; j++) {
        const cx = i * CHUNK + CHUNK / 2, cz = j * CHUNK + CHUNK / 2;
        const d = Math.hypot(cx - x, cz - z);
        if (d > R) continue;
        const k = i + ',' + j;
        if (this.chunks.has(k) && !this.stale.has(k)) continue;
        if (!M.chunkVisible(i * CHUNK, j * CHUNK, (i + 1) * CHUNK, (j + 1) * CHUNK)) continue;
        want.push({ k, d });
      }
    }
    want.sort((a, b) => a.d - b.d);
    this.chunkQueue = want.map((w) => w.k);
    const drop = R + CHUNK * 2;
    for (const [k, c] of this.chunks) {
      if (Math.hypot(c.cx - x, c.cz - z) > drop) { this.r.free(c.mesh); this.r.free(c.wmesh); this.chunks.delete(k); this.stale.delete(k); }
    }
  }

  /**
  /** Work out every prop's drawn size for the current variety (the giants are the world's). */
  sizeProps() {
    const m = scenerySizes(this.world, this.allProps, this.variety, roadX);
    this.allProps.forEach((p, i) => { p.m = m[i]; });
  }

  /**
   * Scenery variety (the Options slider, 0..VARIETY_MAX). Chunks already
   * built are rebuilt in place, nearest first, and stay drawn until then.
   */
  setVariety(v) {
    const next = Math.max(0, Math.min(VARIETY_MAX, +v || 0));
    if (next === this.variety) return;
    this.variety = next;
    this.sizeProps();
    for (const k of this.chunks.keys()) this.stale.add(k);
    this.ensureChunks(this.camT.x, this.camT.z);
  }

  buildSomeChunks(budgetMs = 6) {
    const t0 = performance.now();
    while (this.chunkQueue.length && performance.now() - t0 < budgetMs) {
      const k = /** @type {string} */ (this.chunkQueue.shift());
      const old = this.chunks.get(k);
      if (old && !this.stale.has(k)) continue;
      // a stale chunk stays on screen until its rebuild is ready
      if (old) { this.r.free(old.mesh); this.r.free(old.wmesh); this.chunks.delete(k); }
      this.stale.delete(k);
      const [i, j] = k.split(',').map(Number);
      const x0 = i * CHUNK, z0 = j * CHUNK;
      const built = M.buildChunk(this.world, x0, z0, x0 + CHUNK, z0 + CHUNK, this.propBins.get(k) || [], this.extras, { variety: this.variety });
      const data = built.g.data();
      const wmesh = built.water ? this.r.mesh(built.water.data()) : null;
      // a bounding sphere for culling (props can overhang the chunk)
      let ax = 1e9, ay = 1e9, az = 1e9, bx = -1e9, by = -1e9, bz = -1e9;
      for (let i = 0; i < data.length; i += 10) {
        const x = data[i], y = data[i + 1], z = data[i + 2];
        if (x < ax) ax = x; if (x > bx) bx = x; if (y < ay) ay = y; if (y > by) by = y; if (z < az) az = z; if (z > bz) bz = z;
      }
      if (ax > bx) { ax = bx = x0; ay = by = 0; az = bz = z0; }
      this.chunks.set(k, { mesh: this.r.mesh(data), wmesh, cx: x0 + CHUNK / 2, cz: z0 + CHUNK / 2, bx: (ax + bx) / 2, by: (ay + by) / 2, bz: (az + bz) / 2, br: Math.hypot(bx - ax, by - ay, bz - az) / 2 });
      this.shadowDirty = true;
    }
  }

  /** Near enough to the camera to bother drawing. */
  near(x, z, r) { return Math.abs(x - this.camT.x) < r && Math.abs(z - this.camT.z) < r; }

  /** Rebuild only homes that changed. */
  setTown(homes, myHouseId) {
    const seen = new Set();
    for (const h of homes) {
      const key = h.f + ':' + h.plot;
      seen.add(key);
      const sig = h.tier + '|' + JSON.stringify(h.decor) + '|' + (h.id === myHouseId);
      const cur = this.homes.get(key);
      if (cur && cur.sig === sig) { cur.info = h; continue; }
      if (cur) this.r.free(cur.mesh);
      const pl = townOf(h.f).plots[h.plot];
      if (!pl) continue;
      const g = new Geo();
      g.seed = h.plot * 17 + 3;
      const y = this.world.heightAt(pl.x, pl.z);
      M.home(g, h.f, h.tier, pl.x, y, pl.z, pl.rot);
      for (const d of h.decor) {
        const lx = d.cx - 2.5, lz = 2.5 - d.cz;
        const c = Math.cos(pl.rot), s = Math.sin(pl.rot);
        const links = decorLinks(h.decor, d);
        M.decor(g, d.k, pl.x + lx * c + lz * s, y + 0.05, pl.z - lx * s + lz * c, pl.rot + (links ? 0 : d.rot), links);
      }
      if (h.id === myHouseId) {
        // laid on the ground as drawn, so it doesn't tear against the slope as you walk past
        M.groundRing(g, this.world, pl.x, pl.z, 3.0, 3.25, 48, FAC_COL[h.f]);
      }
      this.homes.set(key, { sig, mesh: this.r.mesh(g.data()), info: h, x: pl.x, z: pl.z });
    }
    for (const [k, v] of this.homes) if (!seen.has(k)) { this.r.free(v.mesh); this.homes.delete(k); }
  }

  // ── snapshot intake ──
  /** @param {any} snap @param {number} interval @param {number} [age] @param {number} [due] see views.js */
  applySnapshot(snap, interval, age = 0, due = undefined) {
    intake(this.views, snap.ents, performance.now(), interval, age, due);
    this.nodesDown = new Set(snap.nodes || []);
    if (snap.dvs) this.delves = snap.dvs.map((d) => ({ id: d[0], x: d[1], z: d[2], kind: DELVE_KIND_LIST[d[3]], lvl: d[4], closes: d[5], name: d[6] }));
    // below in the Deeps (rev10), the scene builds the cave round you like a delve
    this.setDelve(snap.me.dl || caveView(this, snap.me, this.faction));
    // rev10: how far you see below by your light, and the fires near you
    this.caveDk = snap.me.dk || 0;
    this.fiNear = snap.me.fi || [];
    this.beaconLit = snap.me.bcl > 0;
    this.simTime = snap.time;
    this.objState = snap.obj;
    if (snap.obj) this.raid = snap.obj.se.raid;
  }

  /** Build (or drop) the inside of the delve we are in. */
  setDelve(dl) {
    if (dl && this.delve && this.delve.id === dl.id) { this.delve.info = dl; return; }
    if (this.delve) { this.r.free(this.delve.mesh); if (this.delve.shroud) this.r.free(this.delve.shroud); this.delve = null; }
    if (!dl) return;
    const K = dl.K || DELVE_KINDS[dl.kind];
    const layout = dl.layout || genLayout(dl.seed, dl.kind);
    const g = M.delveMesh(layout, dl.kind, K, dl.ox, dl.oz);
    this.delve = {
      id: dl.id, info: dl, kind: dl.kind, K, layout, mesh: this.r.mesh(g.data()),
      torches: layout.torches.map((t) => ({ x: dl.ox + t.x, z: dl.oz + t.z })),
      portals: [{ x: dl.ox + layout.start.x, z: dl.oz + layout.start.z, hall: false }, { x: dl.ox + layout.hall.x, z: dl.oz + layout.hall.z, hall: true }],
      fog: hex(K.look.fog), light: K.look.light,
      // fog of war: what this heir has seen of the place, and the dark over the rest
      seen: dl.seen || new Uint8Array(layout.N * layout.N), shroud: null, shroudDirty: true, shroudAt: 0,
    };
    this.shadowDirty = true;
  }

  /** Cosmetic reactions to sim events. */
  onEvent(ev) {
    const y = this.world.heightAt(ev.x ?? 0, ev.z ?? 0);
    const v = ev.id != null ? this.views.get(ev.id) : null;
    switch (ev.e) {
      case 'hit':
        if (v) v.hitT = performance.now();
        if (ev.b) {
          // a plain weapon blow: the shot or the blade already showed it; the
          // body flashes and one small spark marks the spot (a crit, a few)
          this.spark(ev.x, y + 1, ev.z, ev.pl ? [1, 0.35, 0.3] : [1, 0.85, 0.5], ev.crit);
          break;
        }
        this.burst(ev.x, y + 1, ev.z, ev.crit ? 14 : 6, ev.pl ? [1, 0.35, 0.3] : [1, 0.85, 0.5], ev.crit ? 7 : 4, 0.4);
        if (ev.crit) this.burst(ev.x, y + 1.1, ev.z, 5, [1, 0.95, 0.6], 5, 0.35, 0.2, 2, true);
        break;
      case 'swing':
        if (v) v.swingT = performance.now();
        break;
      case 'tele':
        this.fx.push({ k: ev.rock ? 'rocks' : 'tele', x: ev.x, z: ev.z, r: ev.r, t0: this.time, life: ev.t });
        break;
      case 'fx':
        this.fxEvent(ev, y, v);
        break;
      case 'node':
        if (ev.ready) this.nodesDown.delete(ev.id); else this.nodesDown.add(ev.id);
        break;
    }
  }

  fxEvent(ev, y, v) {
    const T = this.time;
    switch (ev.k) {
      case 'firelit': this.burst(ev.x, y + 0.8, ev.z, 36, [1, 0.6, 0.2], 4, 1.2, 0.5, -3, true); this.fx.push({ k: 'pillar', x: ev.x, z: ev.z, r: 0.6, t0: T, life: 1.0, col: hex('#ff9a3c') }); break;
      case 'gust': this.fx.push({ k: 'ring', x: ev.x, z: ev.z, r: ev.r, t0: T, life: 1.2, col: hex('#dfefff') }); this.burst(ev.x - (ev.dx || 0) * ev.r, y + 1.2, ev.z - (ev.dz || 0) * ev.r, 40, [0.92, 0.96, 1], 9, 1.2, ev.r * 0.5, 0); break;
      case 'howl': this.fx.push({ k: 'ring', x: ev.x, z: ev.z, r: 15, t0: T, life: 0.9, col: hex('#a8c8ff') }); break;
      case 'cairn': this.burst(ev.x, y + 1, ev.z, 30, [0.9, 0.9, 0.85], 3, 1.2, 0.6, -3, true); this.fx.push({ k: 'pillar', x: ev.x, z: ev.z, r: 0.8, t0: T, life: 1.4, col: hex('#f2efe6') }); break;
      case 'hexfire': this.fx.push({ k: 'ring', x: ev.x, z: ev.z, r: ev.r, t0: T, life: 0.5, col: hex('#b27bff') }); this.burst(ev.x, y + 0.5, ev.z, 30, [0.7, 0.4, 1], 8, 0.7, ev.r); break;
      case 'bramble': this.fx.push({ k: 'ring', x: ev.x, z: ev.z, r: ev.r, t0: T, life: 0.6, col: hex('#5fbf5a') }); this.burst(ev.x, y + 0.3, ev.z, 26, [0.4, 0.85, 0.35], 6, 0.6, ev.r); break;
      case 'slam':
        if (ev.rock) {
          // stone, not a spell: grey dust, chips, and the stones lie where they landed a while
          this.burst(ev.x, y + 0.3, ev.z, 34, [0.62, 0.58, 0.52], 6, 1.1, ev.r, 1);
          this.burst(ev.x, y + 0.3, ev.z, 14, [0.4, 0.37, 0.34], 8, 0.6, ev.r * 0.7, 6);
          this.fx.push({ k: 'rubble', x: ev.x, z: ev.z, r: ev.r, t0: T, life: 5 });
          this.shake = 0.35;
          break;
        }
        this.fx.push({ k: 'ring', x: ev.x, z: ev.z, r: ev.r, t0: T, life: 0.45, col: hex('#ff5a3c') }); this.burst(ev.x, y + 0.3, ev.z, 30, [1, 0.55, 0.3], 7, 0.6, ev.r); this.shake = 0.35; break;
      case 'shield': this.fx.push({ k: 'bubble', id: ev.id, t0: T, life: 6, col: hex('#7fe8ff') }); break;
      case 'tonic': this.burst(ev.x, y + 1, ev.z, 16, [0.5, 1, 0.55], 4, 1.0, 0.6, -2); break;
      case 'levelup':
        this.fx.push({ k: 'ring', x: ev.x, z: ev.z, r: 3, t0: T, life: 0.9, col: hex('#ffe27a') });
        this.fx.push({ k: 'pillar', x: ev.x, z: ev.z, r: 1.1, t0: T, life: 1.4, col: hex('#ffe27a') });
        this.burst(ev.x, y + 0.5, ev.z, 40, [1, 0.9, 0.4], 6, 1.2, 0.8, -4);
        this.burst(ev.x, y + 0.3, ev.z, 26, [1, 0.95, 0.6], 2.5, 1.6, 1.1, -5, true);
        break;
      case 'death': this.burst(ev.x, y + 1, ev.z, 50, [0.9, 0.2, 0.2], 9, 1.2, 0.6); break;
      case 'mdeath': this.burst(ev.x, y + 0.6, ev.z, 18, [0.6, 0.85, 0.35], 6, 0.8, 0.6); break;
      case 'dodge': this.burst(ev.x, y + 0.4, ev.z, 10, [0.85, 0.85, 1], 3, 0.4, 0.3); break;
      case 'trap': this.burst(ev.x, y + 0.3, ev.z, 16, [1, 0.8, 0.5], 5, 0.5, 0.4); break;
      case 'recall': this.burst(ev.x, y + 0.5, ev.z, 24, [0.6, 0.8, 1], 3, 2.0, 0.6, -2); break;
      case 'arrive': this.burst(ev.x, y + 0.5, ev.z, 24, [1, 0.9, 0.6], 4, 0.8, 0.6, -2); break;
      case 'secondwind': this.fx.push({ k: 'ring', x: ev.x, z: ev.z, r: 2.5, t0: T, life: 0.8, col: hex('#ffffff') }); break;
      case 'shrine': this.burst(ev.x, y + 2, ev.z, 60, ev.owner ? FAC_COL[ev.owner] : [1, 1, 1], 9, 1.4, 1.5, -3); break;
      case 'breach': this.burst(ev.x, y + 3, ev.z, 120, [1, 0.6, 0.3], 14, 2.0, 2.5); this.shake = 0.8; break;
      case 'summon': this.burst(ev.x, y + 1, ev.z, 30, [0.5, 0.9, 0.3], 6, 0.8, 2); break;
      case 'build': this.burst(ev.x, y + 1, ev.z, 30, [1, 0.9, 0.6], 5, 1, 1.5, -2); break;
      case 'loot': this.burst(ev.x, y + 0.5, ev.z, 20, [1, 0.85, 0.3], 5, 0.8, 0.4, -3); this.burst(ev.x, y + 0.6, ev.z, 8, [1, 0.95, 0.6], 3, 0.9, 0.4, -2, true); break;
      case 'gathered': { const c = NODE_GLINT[ev.r] || [1, 1, 1]; this.burst(ev.x, y + 0.5, ev.z, 14, c, 3.5, 0.9, 0.5, -3, true); this.fx.push({ k: 'ring', x: ev.x, z: ev.z, r: 1.6, t0: T, life: 0.5, col: c }); break; }
      case 'craft': this.burst(ev.x, y + 1.2, ev.z, 30, [1, 0.85, 0.45], 4, 1.1, 0.6, -3, true); this.fx.push({ k: 'ring', x: ev.x, z: ev.z, r: 2.2, t0: T, life: 0.8, col: hex('#ffd36a') }); break;
      // rev26: the crows and the smoke follow the heir's own flight (drawEntities); the event only shows Smoke Step's snare
      case 'blink': if (ev.r) this.fx.push({ k: 'ring', x: ev.x, z: ev.z, r: ev.r, t0: T, life: 0.5, col: hex('#c8c0b4') }); break;
      case 'mark': {
        const c = ev.col === 'curse' ? [0.6, 0.3, 1] : ev.col === 'brand' ? [1, 0.82, 0.3] : [1, 0.3, 0.2];
        this.fx.push({ k: 'ring', x: ev.x, z: ev.z, r: ev.r, t0: T, life: 0.6, col: ev.col === 'curse' ? hex('#9a5cff') : ev.col === 'brand' ? hex('#ffd36a') : hex('#ff4d3c') });
        this.burst(ev.x, y + 1.2, ev.z, 16, c, 3, 0.7, ev.r * 0.5, -1, true);
        break;
      }
      // ── the long road ──
      case 'broom': this.burst(ev.x, y + 0.6, ev.z, 24, [0.75, 0.55, 1], 4, 0.6, 0.5, -1, true); break;
      case 'veil': this.burst(ev.x, y + 1, ev.z, 30, [0.7, 0.75, 1], 2.5, 1.0, 0.7, -1); this.fx.push({ k: 'ring', x: ev.x, z: ev.z, r: 2, t0: T, life: 0.7, col: hex('#b8c4ff') }); break;
      case 'unveil': this.burst(ev.x, y + 1, ev.z, 18, [0.85, 0.85, 1], 4, 0.5, 0.5, 0, true); break;
      case 'familiar': {
        // below ground the crow lights the passages ahead for you and your party
        const D = this.delve;
        if (D && (ev.id === this.selfId || (v && v.flags & F.PARTY))) {
          if (reveal(D.layout, D.seen, ev.x - D.info.ox, ev.z - D.info.oz, ev.r)) D.shroudDirty = true;
          if (reveal(D.layout, D.seen, (ev.x + (ev.fx0 ?? ev.x)) / 2 - D.info.ox, (ev.z + (ev.fz0 ?? ev.z)) / 2 - D.info.oz, ev.r * 0.6)) D.shroudDirty = true;
        }
        this.lineFx(ev.fx0 ?? ev.x, ev.fz0 ?? ev.z, ev.x, ev.z, y + 2.4, [0.6, 0.45, 0.95], 18);
        this.fx.push({ k: 'ring', x: ev.x, z: ev.z, r: ev.r, t0: T, life: 1.2, col: hex('#a78bff') });
        break;
      }
      case 'raise': this.fx.push({ k: 'pillar', x: ev.x, z: ev.z, r: 0.9, t0: T, life: 1.0, col: hex('#7fe0b0') }); this.burst(ev.x, y + 0.2, ev.z, 36, [0.45, 0.9, 0.6], 4, 1.0, 0.8, -3); break;
      case 'bloodprice': this.burst(ev.x, y + 1, ev.z, 30, [0.85, 0.1, 0.2], 3, 0.9, 0.4, 3); this.fx.push({ k: 'ring', x: ev.x, z: ev.z, r: 1.6, t0: T, life: 0.5, col: hex('#c0203a') }); break;
      case 'bolas': this.burst(ev.x, y + 0.6, ev.z, 14, [0.85, 0.75, 0.55], 3, 0.5, 0.4); this.fx.push({ k: 'ring', x: ev.x, z: ev.z, r: 1, t0: T, life: 0.5, col: hex('#e6d3a3') }); break;
      case 'holywater': this.fx.push({ k: 'ring', x: ev.x, z: ev.z, r: ev.r, t0: T, life: 0.6, col: hex('#9fe4ff') }); this.burst(ev.x, y + 0.8, ev.z, 36, [0.65, 0.9, 1], 5, 0.8, ev.r * 0.6, 2); break;
      case 'flare': this.fx.push({ k: 'pillar', x: ev.x, z: ev.z, r: 0.7, t0: T, life: 0.9, col: hex('#fff2c0') }); this.fx.push({ k: 'ring', x: ev.x, z: ev.z, r: ev.r, t0: T, life: 0.8, col: hex('#ffe9a0') }); this.burst(ev.x, y + 4, ev.z, 60, [1, 0.95, 0.75], 7, 1.0, 0.5, 2, true); break;
      case 'hook': this.lineFx(ev.x, ev.z, ev.x2, ev.z2, y + 1.1, [0.8, 0.8, 0.85], 14); break;
      case 'aim': this.fx.push({ k: 'ring', x: ev.x, z: ev.z, r: 1.2, t0: T, life: ev.t || 1.5, col: hex('#ffcf7a') }); break;
      case 'deadeye': this.lineFx(ev.x, ev.z, ev.x2, ev.z2, y + 1.2, [1, 0.95, 0.75], 40); this.shake = Math.max(this.shake, 0.2); break;
      case 'lodestone': this.fx.push({ k: 'ring', x: ev.x, z: ev.z, r: ev.r, t0: T, life: 0.7, col: hex('#9aa4b8') }); this.burst(ev.x, y + 0.6, ev.z, 26, [0.7, 0.75, 0.85], 3, 0.8, ev.r * 0.7, -2); break;
      case 'waymark': this.fx.push({ k: 'pillar', x: ev.x, z: ev.z, r: 0.5, t0: T, life: 1.2, col: hex('#9fd0ff') }); break;
      case 'waystep': this.burst(ev.x, y + 0.8, ev.z, 22, [0.6, 0.8, 1], 4, 0.6, 0.5, -1); break;
      case 'oath': this.fx.push({ k: 'pillar', x: ev.x, z: ev.z, r: 1, t0: T, life: 1.2, col: hex('#e8e0c8') }); this.burst(ev.x, y + 0.6, ev.z, 30, [0.95, 0.9, 0.75], 3, 1.2, 0.6, -3, true); break;
      case 'stake': this.burst(ev.x, y + 1, ev.z, 26, [1, 0.95, 0.8], 7, 0.5, 0.3, 4, true); this.shake = Math.max(this.shake, 0.15); break;
      case 'pk': this.fx.push({ k: 'ring', x: ev.x, z: ev.z, r: 2, t0: T, life: 0.7, col: hex('#ff4d5e') }); break;
      case 'rouse': this.fx.push({ k: 'ring', x: ev.x, z: ev.z, r: ev.r, t0: T, life: 1.2, col: hex('#ff5a3c') }); this.burst(ev.x, y + 0.5, ev.z, 50, [1, 0.35, 0.2], 7, 1.2, ev.r * 0.6); this.shake = 0.3; break;
      case 'chest': this.burst(ev.x, y + 0.8, ev.z, 90, [1, 0.85, 0.35], 8, 1.6, 1.2, -4); this.burst(ev.x, y + 1, ev.z, 30, [1, 0.95, 0.7], 4, 2, 1.5, -3, true); this.fx.push({ k: 'ring', x: ev.x, z: ev.z, r: 6, t0: T, life: 1.2, col: hex('#ffe27a') }); this.fx.push({ k: 'pillar', x: ev.x, z: ev.z, r: 1.6, t0: T, life: 1.6, col: hex('#ffe27a') }); break;
      case 'waystone': this.burst(ev.x, y + 3, ev.z, 40, [0.7, 0.85, 1], 4, 1.4, 0.6, -2); break;
      case 'enrage': this.burst(ev.x, y + 1, ev.z, 30, [1, 0.3, 0.2], 6, 0.8, 0.8); break;
      case 'mend': this.burst(ev.x, y + 1, ev.z, 26, [1, 0.35, 0.45], 3, 1.1, 0.6, -2); this.fx.push({ k: 'ring', x: ev.x, z: ev.z, r: 2.2, t0: T, life: 0.7, col: hex('#ff6f8a') }); break;
      case 'covenant': this.fx.push({ k: 'pillar', x: ev.x, z: ev.z, r: 0.9, t0: T, life: 1.1, col: hex('#c04a6a') }); this.burst(ev.x, y + 0.6, ev.z, 20, [0.8, 0.2, 0.35], 3, 1.0, 0.5, -3, true); break;
      case 'doom': this.fx.push({ k: 'ring', x: ev.x, z: ev.z, r: ev.r, t0: T, life: 0.55, col: hex('#ff6a2a') }); this.burst(ev.x, y + 0.6, ev.z, 50, [1, 0.45, 0.15], 9, 0.8, ev.r * 0.7); this.burst(ev.x, y + 0.8, ev.z, 20, [0.3, 0.1, 0.3], 5, 1.0, ev.r * 0.5); this.shake = Math.max(this.shake, 0.25); break;
      case 'purify': this.burst(ev.x, y + 1, ev.z, 26, [1, 0.9, 0.55], 3, 1.1, 0.6, -2); this.fx.push({ k: 'ring', x: ev.x, z: ev.z, r: 2.2, t0: T, life: 0.7, col: hex('#ffe08a') }); break;
      case 'sanctify': this.fx.push({ k: 'pillar', x: ev.x, z: ev.z, r: 0.9, t0: T, life: 1.1, col: hex('#e8c35a') }); this.burst(ev.x, y + 0.6, ev.z, 20, [1, 0.85, 0.45], 3, 1.0, 0.5, -3, true); break;
      case 'challenge': this.fx.push({ k: 'ring', x: ev.x, z: ev.z, r: ev.r, t0: T, life: 0.7, col: hex('#d9dde8') }); break;
      case 'judgement': this.fx.push({ k: 'ring', x: ev.x, z: ev.z, r: ev.r, t0: T, life: 0.6, col: hex('#fff2c0') }); this.burst(ev.x, y + 0.3, ev.z, 30, [1, 0.95, 0.7], 6, 0.6, ev.r); break;
      case 'writ': this.fx.push({ k: 'ring', x: ev.x, z: ev.z, r: ev.r, t0: T, life: 0.8, col: hex('#ff7a5c') }); this.burst(ev.x, y + 0.3, ev.z, 24, [0.75, 0.75, 0.82], 4, 0.7, ev.r); break;
      case 'reveal': this.fx.push({ k: 'ring', x: ev.x, z: ev.z, r: ev.r, t0: T, life: 0.9, col: hex('#ff7a5c') }); this.burst(ev.x, y + 1.6, ev.z, 20, [1, 0.5, 0.35], 4, 0.9, 1, -1, true); break;
      case 'mirror': this.burst(ev.x, y + 1, ev.z, 30, [0.55, 0.85, 1], 4, 0.8, 0.9, -1, true); this.fx.push({ k: 'ring', x: ev.x, z: ev.z, r: 3, t0: T, life: 0.6, col: hex('#7fd8ff') }); break;
      case 'shatter': this.burst(ev.x, y + 1, ev.z, 36, [0.7, 0.9, 1], 6, 0.6, 0.5, 2, true); this.fx.push({ k: 'ring', x: ev.x, z: ev.z, r: 3.2, t0: T, life: 0.5, col: hex('#b8ecff') }); break;
      case 'charm': this.burst(ev.x, y + 1.6, ev.z, 24, [0.5, 1, 0.75], 3, 1.0, 0.5, -2, true); this.fx.push({ k: 'ring', x: ev.x, z: ev.z, r: 1.6, t0: T, life: 0.8, col: hex('#7fffc0') }); break;
      case 'charmend': this.burst(ev.x, y + 1.4, ev.z, 14, [0.9, 0.5, 0.6], 3, 0.6, 0.4); break;
      case 'beguile': this.burst(ev.x, y + 1.9, ev.z, 10, [1, 0.7, 1], 2, 0.9, 0.3, -1, true); break;
      case 'firedamp': this.burst(ev.x, y + 1, ev.z, 50, [0.6, 1, 0.5], 9, 0.9, ev.r); this.shake = 0.6; break;
      case 'fade': this.burst(ev.x, y + 0.8, ev.z, 18, [0.6, 0.85, 1], 2.5, 0.8, 0.5, -2); break;
      case 'pack': case 'bear': { const c = hex(ev.col || '#8fe07a'); this.burst(ev.x, y + 0.5, ev.z, 30, c, 4, 1.0, 1.2, -2, true); this.fx.push({ k: 'ring', x: ev.x, z: ev.z, r: 2.6, t0: T, life: 0.7, col: c }); break; }
      case 'affinity': { const c = hex(ev.col || '#e8c35a'); this.fx.push({ k: 'pillar', x: ev.x, z: ev.z, r: 1.2, t0: T, life: 1.6, col: c }); this.burst(ev.x, y + 0.5, ev.z, 50, c, 5, 1.4, 1, -4, true); break; }
      case 'mantle': this.fx.push({ k: 'ring', x: ev.x, z: ev.z, r: ev.r, t0: T, life: 0.8, col: hex('#e2d2a8') }); this.fx.push({ k: 'pillar', x: ev.x, z: ev.z, r: 0.8, t0: T, life: 1.0, col: hex('#8a6ab8') }); this.burst(ev.x, y + 1, ev.z, 28, [0.55, 0.4, 0.75], 3, 1.0, 0.7, -1, true); break;
      case 'reckoning': this.fx.push({ k: 'ring', x: ev.x, z: ev.z, r: ev.r, t0: T, life: 0.6, col: hex('#e2d2a8') }); this.burst(ev.x, y + 0.6, ev.z, 46, [0.45, 0.25, 0.6], 8, 0.7, ev.r * 0.8); this.burst(ev.x, y + 0.6, ev.z, 20, [0.9, 0.85, 0.7], 5, 0.6, ev.r * 0.6); this.shake = Math.max(this.shake, 0.2); break;
      case 'portal': this.fx.push({ k: 'ring', x: ev.x, z: ev.z, r: 3, t0: T, life: 1.4, col: hex('#9fd0ff') }); this.burst(ev.x, y + 0.6, ev.z, 60, [0.6, 0.8, 1], 5, 1.5, 1.6, -3, true); break;
      default: artFx(this, ev, y); // rev18: the wider library (render/arts.js)
    }
    void v;
  }

  /** The mark a plain weapon blow leaves: one short star, a few on a crit. */
  spark(x, y, z, col, crit = false) {
    if (this.particles.length >= 1800) return;
    this.particles.push({ x, y, z, vx: 0, vy: 0.2, vz: 0, life: 0.18, t: 0.18, col, size: crit ? 0.9 : 0.55, g: 0, star: true });
    if (crit) this.burst(x, y + 0.1, z, 3, [1, 0.95, 0.6], 3, 0.25, 0.15, 0, true);
  }

  /** A streak of sparks from one point to another (a hook's line, a shot, a crow's flight). */
  lineFx(x0, z0, x1, z1, y, col, n) {
    for (let i = 0; i <= n && this.particles.length < 1800; i++) {
      const t = i / n;
      this.particles.push({ x: x0 + (x1 - x0) * t, y, z: z0 + (z1 - z0) * t, vx: 0, vy: 0.3, vz: 0, life: 0.35 + t * 0.2, t: 0.35 + t * 0.2, col, size: 0.3, g: 0, star: true });
    }
  }

  burst(x, y, z, n, col, speed, life, spread = 0.3, grav = 6, star = false) {
    for (let i = 0; i < n && this.particles.length < 1800; i++) {
      const a = Math.random() * Math.PI * 2, u = Math.random() * 2 - 1, s = speed * (0.3 + Math.random() * 0.7);
      const h = Math.sqrt(1 - u * u);
      this.particles.push({
        x: x + Math.cos(a) * spread * Math.random(), y, z: z + Math.sin(a) * spread * Math.random(),
        vx: Math.cos(a) * h * s, vy: Math.abs(u) * s + 1, vz: Math.sin(a) * h * s,
        life, t: life, col, size: (star ? 0.5 : 0.25) + Math.random() * 0.25, g: grav, star,
      });
    }
  }

  /** One beat of a trinket's flicker, if this is its moment. */
  trinketGlint(v, y, tk, il) {
    const d = ITEMS[tk];
    if (!d || !this.near(v.x, v.z, 40)) return;
    const t = this.time + (v.id * 2.399) % GLINT.every;
    const beat = Math.floor(t / GLINT.every), at = t - beat * GLINT.every;
    const k = Math.floor(at / GLINT.gap);
    if (k >= (d.tier || 1)) return;
    const mark = beat * 8 + k;
    if (v.glintMark === mark) return;
    v.glintMark = mark;
    const lv = Math.max(0, Math.min(1, ((il || 1) - 1) / 24));
    const col = glintColour(d).map((c) => Math.min(1, c * (0.7 + 0.3 * lv) + 0.25 * lv));
    const fx = Math.sin(v.rot), fz = Math.cos(v.rot);
    this.particles.push({ x: v.x + fx * 0.26, y: y + (v.extra === 'hunter' ? 1.0 : 1.04), z: v.z + fz * 0.26, vx: 0, vy: 0.15, vz: 0, life: 0.32, t: 0.32, col, size: 0.35 + 0.55 * lv, g: 0, star: true });
  }

  // ── camera ──
  setView(w, h, dpr) { this.w = w; this.h = h; this.dpr = dpr; this.r.resize(w, h, dpr); }

  updateCamera(dt, focus, faction) {
    this.yawTarget = (faction === 'hunter' ? Math.PI : 0) + 0.52;
    let dy = this.yawTarget - this.yaw;
    while (dy > Math.PI) dy -= Math.PI * 2;
    while (dy < -Math.PI) dy += Math.PI * 2;
    this.yaw += dy * Math.min(1, dt * 3);
    const k = Math.hypot(focus.x - this.camT.x, focus.z - this.camT.z) > 25 ? 1 : Math.min(1, dt * 8);
    this.camT.x += (focus.x - this.camT.x) * k;
    this.camT.z += (focus.z - this.camT.z) * k;
    const portrait = this.h > this.w;
    const aspect = this.w / this.h;
    // Frame by the narrow side: portrait phones get ~24 world units across.
    const dist = (portrait ? 38 : 36) * this.zoom;
    this.camDist = dist;
    const pitch = 0.96;
    const ty = this.world.heightAt(this.camT.x, this.camT.z) + 0.8;
    let sx = 0, sz = 0;
    if (this.shake > 0) { this.shake -= dt; sx = (Math.random() - 0.5) * this.shake; sz = (Math.random() - 0.5) * this.shake; }
    // look a little ahead toward the enemy so portrait shows more of what is coming
    const ahead = portrait ? 4 : 1.5;
    const fx = Math.sin(this.yaw), fz = Math.cos(this.yaw);
    const cx = this.camT.x + fx * ahead + sx, cz = this.camT.z + fz * ahead + sz;
    const ex = cx - fx * Math.cos(pitch) * dist, ez = cz - fz * Math.cos(pitch) * dist, ey = ty + Math.sin(pitch) * dist;
    this.camPos[0] = ex; this.camPos[1] = ey; this.camPos[2] = ez;
    // where the camera looks, from its yaw and pitch alone (shake moves eye
    // and target together): steady, so the see-through shapes stay put
    this.camFwd[0] = fx * Math.cos(pitch); this.camFwd[1] = -Math.sin(pitch); this.camFwd[2] = fz * Math.cos(pitch);
    const narrow = 30 * (Math.PI / 180);
    const vfov = portrait ? 2 * Math.atan(Math.tan(narrow / 2) / aspect) : narrow;
    this.vfov = vfov;
    perspective(this.proj, vfov, aspect, 2, 260);
    lookAt(this.view, ex, ey, ez, cx, ty, cz);
    mul(this.vp, this.proj, this.view);
    invert(this.inv, this.vp);
    this.extractPlanes();
    // screen basis on the ground for the joystick
    this.right = [this.view[0], this.view[8]];
    this.fwd = [fx, fz];
  }

  /** Six frustum planes from the view-projection matrix (Gribb & Hartmann). */
  extractPlanes() {
    const m = this.vp, P = this.planes;
    const rows = [[m[3] + m[0], m[7] + m[4], m[11] + m[8], m[15] + m[12]], [m[3] - m[0], m[7] - m[4], m[11] - m[8], m[15] - m[12]],
      [m[3] + m[1], m[7] + m[5], m[11] + m[9], m[15] + m[13]], [m[3] - m[1], m[7] - m[5], m[11] - m[9], m[15] - m[13]],
      [m[3] + m[2], m[7] + m[6], m[11] + m[10], m[15] + m[14]], [m[3] - m[2], m[7] - m[6], m[11] - m[10], m[15] - m[14]]];
    rows.forEach((r, i) => { const l = Math.hypot(r[0], r[1], r[2]) || 1; P[i * 4] = r[0] / l; P[i * 4 + 1] = r[1] / l; P[i * 4 + 2] = r[2] / l; P[i * 4 + 3] = r[3] / l; });
  }

  /** Is a sphere at least partly on screen and not lost in the fog? */
  inView(x, y, z, r) {
    const P = this.planes;
    for (let i = 0; i < 24; i += 4) if (P[i] * x + P[i + 1] * y + P[i + 2] * z + P[i + 3] < -r) return false;
    const c = this.camPos;
    const fogEnd = this.camDist * 2.3 + 2;
    return Math.hypot(x - c[0], y - c[1], z - c[2]) - r < fogEnd;
  }

  /** Nodes near the camera, recomputed only when it has moved a few metres. */
  nearNodes() {
    const a = this.nodesNearAt;
    if (Math.abs(this.camT.x - a.x) > 4 || Math.abs(this.camT.z - a.z) > 4) {
      a.x = this.camT.x; a.z = this.camT.z;
      this.nodesNear = this.world.nodes.filter((n) => this.near(n.x, n.z, 64));
    }
    return this.nodesNear;
  }

  /** Map a screen-space stick vector (x right, y down) to a world direction. */
  stickToWorld(sx, sy) {
    const [rx, rz] = this.right, [fx, fz] = this.fwd;
    return [rx * sx - fx * sy, rz * sx - fz * sy];
  }

  project(x, y, z) {
    const p = transform4(this.vp, x, y, z);
    if (p[3] <= 0) return null;
    return [((p[0] / p[3]) * 0.5 + 0.5) * this.w, (1 - ((p[1] / p[3]) * 0.5 + 0.5)) * this.h, p[3]];
  }

  /** Screen point → ground point (iterative terrain intersection). */
  ground(sx, sy) {
    const nx = (sx / this.w) * 2 - 1, ny = 1 - (sy / this.h) * 2;
    const a = transform4(this.inv, nx, ny, -1), b = transform4(this.inv, nx, ny, 1);
    const o = [a[0] / a[3], a[1] / a[3], a[2] / a[3]];
    const e = [b[0] / b[3], b[1] / b[3], b[2] / b[3]];
    const d = [e[0] - o[0], e[1] - o[1], e[2] - o[2]];
    let h = this.world.heightAt(this.camT.x, this.camT.z);
    let p = null;
    for (let i = 0; i < 4; i++) {
      const t = (h - o[1]) / d[1];
      p = [o[0] + d[0] * t, o[2] + d[2] * t];
      h = this.world.heightAt(p[0], p[1]);
    }
    return p;
  }

  /** Nearest entity / node / shrine to a tap, within a thumb-sized radius. */
  pick(sx, sy, radiusPx = 38) {
    let best = null, bd = radiusPx;
    for (const v of this.views.values()) {
      if (v.gone || v.kind === 'j' || v.kind === 't' || v.kind === 'z') continue;
      if (v.id === this.selfId) continue;
      const B = bodyOf(v.kind, v.extra);
      const h = v.kind === 'm' ? Math.max(0.8, B.tall * 0.55) : 0.9;
      const p = this.project(v.x, standY(this.world, v.x, v.z, B.tall) + h, v.z);
      if (!p) continue;
      const d = Math.hypot(p[0] - sx, p[1] - sy) - (v.extra === 'gorb_mother' ? 40 : 0);
      if (d < bd) { bd = d; best = { type: v.kind === 'p' ? 'player' : v.kind === 'm' ? 'monster' : v.kind === 'c' ? 'cache' : 'ent', id: v.id, v }; }
    }
    for (const n of this.nearNodes()) {
      if (this.nodesDown.has(n.id)) continue;
      if (!this.near(n.x, n.z, 40)) continue;
      const p = this.project(n.x, this.world.heightAt(n.x, n.z) + 0.4, n.z);
      if (!p) continue;
      const d = Math.hypot(p[0] - sx, p[1] - sy) + 6;
      if (d < bd) { bd = d; best = { type: 'node', id: n.id, node: n }; }
    }
    for (const w of this.world.ways) {
      if (w.faction !== this.faction || !this.near(w.x, w.z, 40)) continue;
      const p = this.project(w.x, this.world.heightAt(w.x, w.z) + (w.hearth ? 0.5 : 2), w.z);
      if (!p) continue;
      const d = Math.hypot(p[0] - sx, p[1] - sy) - 4;
      if (d < bd) { bd = d; best = { type: 'waystone', id: w.id, w }; }
    }
    for (const L of this.world.lairs) {
      if (!this.near(L.x, L.z, 40)) continue;
      const p = this.project(L.x, this.world.heightAt(L.x, L.z) + 0.8, L.z);
      if (!p) continue;
      const d = Math.hypot(p[0] - sx, p[1] - sy) - 6;
      if (d < bd) { bd = d; best = { type: 'lair', id: L.id, L }; }
    }
    const boards = [...Object.values(this.world.towns).map((t) => ({ x: t.board.x, z: t.board.z, f: t.faction })), ...this.world.camps.map((c) => ({ x: c.x - 5.2, z: c.z - 1.2, f: c.faction }))];
    for (const b of boards) {
      if (b.f !== this.faction || !this.near(b.x, b.z, 40)) continue;
      const p = this.project(b.x, this.world.heightAt(b.x, b.z) + 1.4, b.z);
      if (!p) continue;
      const d = Math.hypot(p[0] - sx, p[1] - sy);
      if (d < bd) { bd = d; best = { type: 'board' }; }
    }
    for (const b of this.world.bastions) {
      const p = this.project(b.x, this.world.heightAt(b.x, b.z) + 3, b.z);
      if (!p) continue;
      const d = Math.hypot(p[0] - sx, p[1] - sy) - 30;
      if (d < bd) { bd = d; best = { type: 'bastion', id: 'b' + this.world.bastions.indexOf(b), b }; }
    }
    return best;
  }

  // ── frame ──
  /** Move every view to where it is now. Run before the camera follows one. */
  interpolate(dt) {
    const now = performance.now();
    for (const v of this.views.values()) {
      walk(v, now, dt);
      // turn with a steady exponential ease toward the latest facing, so a
      // turn flows across snapshots instead of snapping and holding
      v.rot = easeAngle(v.rot, v.trot, TURN_RATE, dt);
      if (v.flags & F.MOVING) v.walk += dt * 10;
    }
    if (this.predict) this.predict(dt);
  }

  frame(dt) {
    this.time += dt;
    const now = performance.now();
    const H = this.world.heightAt;

    // night falls for Raid Night (dusk in the last minute before it)
    const se = this.objState?.se;
    const wantNight = se ? (se.raid ? 1 : se.rl < 50 ? 1 - se.rl / 50 : 0) : 0;
    this.night += (wantNight - this.night) * Math.min(1, dt * 0.35);
    const night = this.night;
    // environment blends toward the zone the camera is in
    const zi = zoneAt(this.camT.z);
    let tgt = this.raid && zi >= 1 && zi <= 3 ? { fog: mix(ENV[zi].fog, RAID.fog, 0.6), sky: mix(ENV[zi].sky, RAID.sky, 0.5), sun: mix(ENV[zi].sun, RAID.sun, 0.5) } : ENV[zi];
    // the time of year, under the night (which still wins)
    const cal = se?.cal;
    const look = cal && !this.delve ? SEASON_LOOK[cal[1]] : null;
    const lean = look ? Math.min(0.8, look.w * (cal[4] && cal[1] === 'winter' ? FREEZE_LEAN : 1)) : 0;
    if (look) tgt = { fog: mix(tgt.fog, look.fog, lean), sky: mix(tgt.sky, look.sky, lean), sun: mix(tgt.sun, look.sun, lean) };
    if (night > 0.01) tgt = { fog: mix(tgt.fog, NIGHT.fog, 0.8 * night), sky: mix(tgt.sky, NIGHT.sky, 0.75 * night), sun: mix(tgt.sun, NIGHT.sun, 0.85 * night).map((v) => v * (1 - 0.45 * night)) };
    // below ground: the dark, a cold or warm cast by kind, and only torches
    if (this.delve) tgt = { fog: this.delve.fog, sky: mix(this.delve.fog, [0.35, 0.33, 0.42], 0.6), sun: mix([0.12, 0.12, 0.16], this.delve.light, 0.25) };
    // each region leans the air its own way: mist in the fen, ash in the waste
    const rp = regionPair(this.camT.x, this.camT.z);
    const bf = BIOMES[rp.a.biome].fog;
    if (bf && night < 0.9 && !this.delve) tgt = { ...tgt, fog: mix(tgt.fog, hex(bf), 0.4 * (1 - rp.t) * (1 - night)) };
    let ground = this.delve ? mix(this.delve.fog, hex(this.delve.K.look.floor), 0.5) : mix(tgt.fog, hex(BIOMES[rp.a.biome].ground), 0.55).map((v) => v * (0.75 - 0.35 * night));
    if (look) ground = mix(ground, look.ground.map((v) => v * (0.8 - 0.4 * night)), Math.min(0.85, look.gw * (cal[4] && cal[1] === 'winter' ? FREEZE_LEAN : 1)));
    const k = this.delve ? Math.min(1, dt * 4) : Math.min(1, dt * 1.5);
    for (const key of ['fog', 'sky', 'sun']) for (let i = 0; i < 3; i++) this.env[key][i] += (tgt[key][i] - this.env[key][i]) * k;
    for (let i = 0; i < 3; i++) this.env.ground[i] += (ground[i] - this.env.ground[i]) * k;
    const marsh = rp.a.biome === 'marsh' ? 1 : 0;
    this.waterDeep = mix(mix([0.06, 0.16, 0.2], [0.1, 0.12, 0.06], marsh), this.env.fog, 0.15).map((v) => v * (1 - 0.5 * night));
    this.waterShallow = mix(mix([0.25, 0.42, 0.42], [0.32, 0.34, 0.2], marsh), this.env.fog, 0.2).map((v) => v * (1 - 0.5 * night));

    const R = this.r;
    // counted for the frame meter
    R.drawCalls = 0; R.verts = 0; R.dots = 0;
    R.rich = this.rich;
    R.startFrame();
    this.updateFog();
    const m = mat4();
    trs(m, 0, 0, 0, 0);
    const VR = this.viewRadius();
    if (Math.hypot(this.camT.x - this.chunkAt.x, this.camT.z - this.chunkAt.z) > 10) this.ensureChunks(this.camT.x, this.camT.z);

    // ── the sun's shadow pass ──
    const fx = Math.sin(this.yaw), fz = Math.cos(this.yaw);
    const sx0 = this.camT.x + fx * 8, sz0 = this.camT.z + fz * 8;
    this.frameN++;
    const redrawShadow = this.shadowDirty || this.shadowEvery <= 1 || this.frameN % this.shadowEvery === 0;
    if (this.delve) R.noShadow();
    else if (this.shadows && !redrawShadow && this.r.shadow) {
      // reuse last frame's shadow map: the sun box only moves in 1/8 m steps
      this.r.shadowOn = true;
    } else if (this.shadows) {
      this.shadowDirty = false;
      const snap = (v) => Math.round(v * 8) / 8;
      const cx = snap(sx0), cz = snap(sz0), cy = H(cx, cz);
      const view = mat4(), proj = mat4();
      lookAt(view, cx + SUN[0] * 120, cy + SUN[1] * 120, cz + SUN[2] * 120, cx, cy, cz);
      ortho(proj, -SHADOW_R, SHADOW_R, -SHADOW_R, SHADOW_R, 20, 240);
      mul(this.lvp, proj, view);
      if (R.shadowBegin(this.lvp, this.h * this.dpr > 1400 ? 2048 : 1536)) {
        R.inShadow = true;
        const reach = SHADOW_R + CHUNK;
        for (const c of this.chunks.values()) if (Math.abs(c.cx - sx0) < reach && Math.abs(c.cz - sz0) < reach) R.draw(c.mesh, m);
        for (const h of this.homes.values()) if (Math.abs(h.x - sx0) < reach && Math.abs(h.z - sz0) < reach) R.draw(h.mesh, m);
        this.drawEntities(m, now, true);
        R.inShadow = false;
        R.shadowEnd();
        trs(m, 0, 0, 0, 0);
      }
    } else R.noShadow();

    // ── lights: the four that matter most near the camera ──
    this.pickLights(night);

    // ── the cutaway: tall scenery between the camera and you dissolves ──
    const self = this.selfId != null ? this.views.get(this.selfId) : null;
    const foc = R.focus;
    if (self && this.cutaway && !this.delve) {
      foc[0] = self.x; foc[1] = H(self.x, self.z) + 1.1; foc[2] = self.z; foc[3] = 1;
      if (this.faction === 'hunter') { R.cutCol[0] = 1; R.cutCol[1] = 0.62; R.cutCol[2] = 0.3; } else { R.cutCol[0] = 0.78; R.cutCol[1] = 0.55; R.cutCol[2] = 1; }
      R.cutShape = this.faction === 'hunter' ? 1 : 0;
      R.cutDir.set(this.camFwd);
    } else foc[3] = 0;
    const cam = this.camPos;
    // the circle is lifted CUT_LIFT up the screen, so the coarse check reaches that far too
    const cutNear = (x, y, z, r) => foc[3] > 0 && sphereNearSight(cam, foc, x, y, z, r, R.cutR + CUT_LIFT);

    R.time = this.time;
    const mist = this.rich ? this.mistNow(night, rp) : null;
    R.begin(this.vp, this.camPos, { fog: this.env.fog, sky: this.env.sky, ground: this.env.ground, sunCol: this.env.sun, sun: SUN, fogR: this.delve ? [this.camDist * 0.7, this.camDist * 1.7] : [this.camDist * 1.15, this.camDist * 2.3], shadowK: 1 - 0.7 * night, pl: this.pl, pc: this.pc, expo: 1.0 - 0.08 * night, mist: mist?.m, mistCol: mist?.c, cloud: this.rich && !this.delve ? 0.5 * (1 - night) : 0 });
    const waters = [];
    // the texture pass: the world's own surfaces only (off on Lite effects)
    R.setDetail(this.lite ? 0 : 1);
    if (this.delve) R.draw(this.delve.mesh, m);
    else for (const c of this.chunks.values()) {
      if (Math.hypot(c.cx - this.camT.x, c.cz - this.camT.z) > VR + CHUNK) continue;
      if (!this.inView(c.bx, c.by, c.bz, c.br)) continue;
      R.useCut(cutNear(c.bx, c.by, c.bz, c.br));
      R.draw(c.mesh, m);
      if (c.wmesh) waters.push(c.wmesh);
    }
    for (const h of this.homes.values()) {
      if (this.delve || !this.near(h.x, h.z, 75) || !this.inView(h.x, H(h.x, h.z) + 2, h.z, 7)) continue;
      R.useCut(cutNear(h.x, H(h.x, h.z) + 2, h.z, 7));
      R.draw(h.mesh, m);
    }
    R.useCut(false);
    if (this.rich && !this.delve) this.drawGrass(m);
    R.setDetail(0);
    // resource nodes, each with a glint so it reads apart from scenery
    this.glints.length = 0;
    // (below in a delve there are none; in the Deeps, those you've seen by your light)
    const caveBelow = !!this.delve?.info?.cave;
    for (const n of this.delve && !caveBelow ? [] : this.nearNodes()) {
      if (this.nodesDown.has(n.id)) continue;
      if (caveBelow ? !inCaveSpace(n.x) || this.hiddenByFog(n.x, n.z) : inCaveSpace(n.x)) continue;
      const ny = caveBelow ? 0 : H(n.x, n.z);
      if (!this.inView(n.x, ny + 0.5, n.z, 1.5)) continue;
      trs(m, n.x, ny, n.z, n.id, 1);
      R.draw(this.meshes['n_' + n.k], m);
      if (!this.near(n.x, n.z, 36)) continue;
      const c = NODE_GLINT[n.k] || [1, 1, 1];
      const tw = 0.55 + 0.45 * Math.sin(this.time * 3.1 + n.id * 1.7);
      const top = n.k === 'moonshard' ? 1.2 : n.k === 'herb' ? 0.75 : 0.95;
      this.glints.push(n.x, ny + top + Math.sin(this.time * 1.8 + n.id) * 0.08, n.z, c[0], c[1], c[2], 0.55 + 0.45 * tw, -(0.75 + 0.35 * tw));
      if (!this.lite && Math.random() < dt * 2.2) {
        const a = Math.random() * 6.283, rr = 0.2 + Math.random() * 0.5;
        this.particles.push({ x: n.x + Math.cos(a) * rr, y: ny + 0.2 + Math.random() * 0.5, z: n.z + Math.sin(a) * rr, vx: 0, vy: 0.5 + Math.random() * 0.5, vz: 0, life: 1.3, t: 1.3, col: c, size: 0.45 + Math.random() * 0.25, g: 0, star: true });
      }
    }
    if (!this.lite) this.ambient(dt, this.delve ? 0 : night);
    if (this.delve) this.drawDelve(m, dt);
    else this.drawObjectives(m);
    // rev10: the seal below, the cave mouths above
    if (this.delve?.info?.cave) drawCave(this, m, trs);
    else drawMouths(this, m, trs);
    this.drawEntities(m, now);
    // water after the bodies, so anyone wading is half under it
    R.drawWater(waters, this.waterDeep, this.waterShallow);
    this.drawTransparent(m, now, dt);
    this.drawParticles(dt);
    if (R.fb) {
      this.gradeNow(dt, night, zi);
      const tanY = Math.tan(this.vfov / 2);
      R.finish(this.grade, { near: 2, far: 260, tanY, tanX: tanY * (this.w / this.h), time: this.time });
    }
    this.buildSomeChunks(this.chunks.size < 6 ? 30 : 5);
  }

  /** Rich: grass on the green ground within reach of the camera, a chunk built a frame. */
  drawGrass(m) {
    const reach = 62, cx = this.camT.x, cz = this.camT.z;
    let built = false;
    // the blades face the camera, which turns round for the other side: start over if it has
    const side = this.camFwd[2] > 0 ? 1 : -1;
    if (side !== this.grassSide) { for (const g of this.grass.values()) if (g) this.r.free(g.mesh); this.grass.clear(); this.grassSide = side; }
    if (!this.bare) this.bare = this.bareGround();
    for (const c of this.chunks.values()) {
      const d = Math.hypot(c.cx - cx, c.cz - cz);
      if (d > reach) continue;
      const k = Math.floor(c.cx / CHUNK) + ',' + Math.floor(c.cz / CHUNK);
      let g = this.grass.get(k);
      if (g === undefined) {
        if (built) continue;
        built = true;
        const data = buildGrass(this.world, c.cx - CHUNK / 2, c.cz - CHUNK / 2, CHUNK, this.bare, [...this.camFwd]);
        g = data ? { mesh: this.r.mesh(data), cx: c.cx, cz: c.cz } : null;
        this.grass.set(k, g);
      }
      if (!g || !this.inView(g.cx, c.by, g.cz, CHUNK * 0.75)) continue;
      // not written to depth: the contact shade and ink lines leave the tufts be
      this.r.gl.depthMask(false);
      this.r.draw(g.mesh, m);
      this.r.gl.depthMask(true);
    }
    // let the far ones go
    if (this.frameN % 60 === 0) for (const [k, g] of this.grass) if (!g || Math.hypot(g.cx - cx, g.cz - cz) > reach + CHUNK * 2) { if (g) this.r.free(g.mesh); this.grass.delete(k); }
  }

  /** Where grass never grows: the plots, the hearths, camps, shrines, lairs and waystones. */
  bareGround() {
    const W = this.world, out = [];
    for (const f of /** @type {const} */ (['witch', 'hunter'])) {
      const t = W.towns[f];
      for (const p of t.plots) out.push({ x: p.x, z: p.z, r: 6 });
      out.push({ x: t.hearth.x, z: t.hearth.z, r: 4 });
      for (const k of ['bench', 'memorial', 'board']) if (t[k]) out.push({ x: t[k].x, z: t[k].z, r: 1.8 });
    }
    for (const c of W.camps) out.push({ x: c.x, z: c.z, r: 8 });
    for (const s of W.shrines) out.push({ x: s.x, z: s.z, r: 6 });
    for (const L of W.lairs) out.push({ x: L.x, z: L.z, r: 4 });
    for (const w of W.ways) out.push({ x: w.x, z: w.z, r: 2.5 });
    return out;
  }

  /**
   * Rich: mist lying in the low ground: thickest in the fen, at dusk and at
   * night, thin on a bright day, none below ground. Its floor is the ground
   * under the camera's focus, so it pools in the hollows you look down into.
   */
  mistNow(night, rp) {
    if (this.delve) return null;
    const bio = BIOMES[rp.a.biome];
    const fen = rp.a.biome === 'marsh' ? 1 - rp.t : 0;
    const k = Math.min(0.75, 0.2 + 0.25 * fen + 0.3 * night + (bio.fog ? 0.08 : 0));
    const y = this.world.heightAt(this.camT.x, this.camT.z) - 0.6;
    const col = mix(this.env.fog, [0.86, 0.88, 0.92], 0.35 * (1 - night)).map((v) => Math.min(1, v * (1.05 - 0.15 * night)));
    this.mistBuf ||= new Float32Array(4);
    this.mistBuf.set([y, k, this.camDist * 1.0, this.camDist * 1.6]);
    return { m: this.mistBuf, c: col };
  }

  /**
   * Rich: how the picture is finished for the place and hour. Dusk purples in
   * the shadows and brass in the light by day; cold blue at night with the
   * fires blooming; the contested middle a little drained; below ground dark
   * corners and torchlight that glows.
   */
  gradeNow(dt, night, zi) {
    const G = this.grade;
    const mid = zi === 2 ? 1 : 0;
    const below = this.delve ? 1 : 0;
    const want = {
      lift: mix(mix([0.03, 0.018, 0.048], [0.012, 0.02, 0.055], night), [0.02, 0.014, 0.03], below),
      gain: mix(mix([1.05, 1.0, 0.91], [0.94, 0.98, 1.08], night), [1.08, 0.98, 0.86], below),
      sat: 1.02 - 0.1 * night - 0.08 * mid,
      green: 0.32 * (1 - night),
      con: 0.24 + 0.06 * night + 0.06 * below,
      vig: 0.24 + 0.14 * night + 0.22 * below,
      bloom: 0.62 + 0.5 * night + 0.4 * below,
      thr: 0.86 - 0.14 * night - 0.2 * below,
      ao: (this.aoOff ? 0 : 1) * (0.6 - 0.15 * night),
      ink: 0.5 + 0.15 * below,
    };
    const k = Math.min(1, dt * 2);
    for (const key of /** @type {const} */ (['lift', 'gain'])) for (let i = 0; i < 3; i++) G[key][i] += (want[key][i] - G[key][i]) * k;
    for (const key of /** @type {const} */ (['sat', 'green', 'con', 'vig', 'bloom', 'thr'])) G[key] += (want[key] - G[key]) * k;
    G.ao = want.ao; G.ink = want.ink;
  }

  /** Drifting motes around the camera: pollen by day, fireflies by night, embers in the middle. */
  ambient(dt, night) {
    if (this.delve) {
      // dust hanging in the lamplight
      if (Math.random() < dt * 4 && this.particles.length < 1700) {
        const x = this.camT.x + (Math.random() - 0.5) * 26, z = this.camT.z + (Math.random() - 0.3) * 26;
        this.particles.push({ x, y: 0.3 + Math.random() * 2, z, vx: (Math.random() - 0.5) * 0.2, vy: 0.05, vz: (Math.random() - 0.5) * 0.2, life: 5, t: 5, col: this.delve.light, size: 0.14, g: 0, a: 0.5, tw: Math.random() * 6 });
      }
      return;
    }
    const zi = zoneAt(this.camT.z);
    const rate = (night > 0.3 ? 9 : 5) * dt;
    const n = Math.floor(rate) + (Math.random() < rate % 1 ? 1 : 0);
    const H = this.world.heightAt;
    for (let i = 0; i < n && this.particles.length < 1700; i++) {
      const x = this.camT.x + (Math.random() - 0.5) * 34, z = this.camT.z + (Math.random() - 0.3) * 34;
      const fire = night > 0.3;
      const col = fire ? [0.75, 1, 0.45] : MOTE[zi];
      const life = 3 + Math.random() * 3;
      this.particles.push({ x, y: H(x, z) + 0.4 + Math.random() * 2.2, z, vx: (Math.random() - 0.5) * 0.5, vy: (Math.random() - 0.3) * 0.25, vz: (Math.random() - 0.5) * 0.5, life, t: life, col, size: fire ? 0.32 : 0.18, g: 0, a: fire ? 0.9 : 0.45, tw: Math.random() * 6 });
    }
    // the time of year: snow drifting down in winter (thicker in a long freeze), a few falling leaves in autumn
    const cal = this.objState?.se?.cal;
    const k = cal ? cal[1] : '';
    if (k !== 'winter' && k !== 'autumn') return;
    const fall = (k === 'winter' ? (cal[4] ? 22 : 12) : 3) * dt;
    const m = Math.floor(fall) + (Math.random() < fall % 1 ? 1 : 0);
    for (let i = 0; i < m && this.particles.length < 1700; i++) {
      const x = this.camT.x + (Math.random() - 0.5) * 34, z = this.camT.z + (Math.random() - 0.3) * 34;
      const life = 4 + Math.random() * 2;
      const snow = k === 'winter';
      const col = snow ? [0.95, 0.97, 1] : [1, 0.62 + Math.random() * 0.2, 0.25];
      this.particles.push({ x, y: H(x, z) + 3 + Math.random() * 3, z, vx: (Math.random() - 0.5) * 0.6, vy: snow ? -0.75 : -0.55, vz: (Math.random() - 0.5) * 0.6, life, t: life, col, size: snow ? 0.15 : 0.2, g: 0, a: snow ? 0.85 : 0.7, tw: Math.random() * 6 });
    }
  }

  /** Fires, lanterns and glows: keep the four nearest the camera that are lit. */
  pickLights(night) {
    const H = this.world.heightAt, T = this.time;
    const cands = [];
    const flick = 0.9 + 0.1 * Math.sin(T * 13) * Math.sin(T * 7.3);
    const add = (x, z, y, r, col, gain) => {
      if (gain <= 0.01 || !this.near(x, z, 60)) return;
      cands.push({ x, y: H(x, z) + y, z, r, c: col.map((v) => v * gain), d: Math.hypot(x - this.camT.x, z - this.camT.z) - r });
    };
    if (this.delve) {
      // below: every torch, your own lantern, and the portals
      const D = this.delve;
      for (const t of D.torches) if (!this.hiddenByFog(t.x, t.z)) add(t.x, t.z, 1.6, 9, D.light, 1.25 * (0.85 + 0.15 * Math.sin(T * 11 + t.x)));
      const self = this.selfId != null ? this.views.get(this.selfId) : null;
      if (D.info.cave) caveLights(this, add);
      else if (self) add(self.x, self.z, 2.2, 10, [1, 0.85, 0.6], 0.9);
      for (const p of D.portals) if (!p.hall || D.info.cleared) add(p.x, p.z, 1.2, 8, [0.6, 0.75, 1], 1.1);
      cands.sort((a, b) => a.d - b.d);
      this.pl.fill(0); this.pc.fill(0);
      for (let i = 0; i < 4 && i < cands.length; i++) { const L = cands[i]; this.pl.set([L.x, L.y, L.z, L.r], i * 4); this.pc.set(L.c, i * 3); }
      return;
    }
    for (const f of ['witch', 'hunter']) { const t = this.world.towns[f]; add(t.hearth.x, t.hearth.z, 1.2, 10 + 8 * night, FIRE, (0.35 + 1.1 * night) * flick); }
    for (const d of this.delves) add(d.x, d.z, 1.4, 7, d.kind === 'glade' ? [0.5, 1, 0.75] : [0.75, 0.6, 1], 0.2 + 0.7 * night);
    for (const c of this.world.camps) add(c.x, c.z, 1.1, 9 + 7 * night, FIRE, (0.3 + 1.0 * night) * flick);
    // rev23: fires burning on the passes, the beacon, and a bothy's open door
    for (const [, x, z, left] of this.fiNear || []) if (left !== 0 && !inCaveSpace(x)) add(x, z, 1.5, 9 + 5 * night, FIRE, (0.75 + 0.7 * night) * flick);
    for (const id in this.world.passKit) {
      const K = this.world.passKit[id];
      if (this.beaconLit && K.faction === this.faction) add(K.places.beacon.x, K.places.beacon.z, 3.5, 18, FIRE, 1.2 * flick);
      for (const h of K.bothies) add(h.x, h.z, 1.6, 7, FIRE, (0.3 + 0.6 * night) * flick);
    }
    const self = this.selfId != null ? this.views.get(this.selfId) : null;
    if (self) add(self.x, self.z, 2.2, 11, [1, 0.82, 0.55], 0.85 * night);
    for (const st of this.objState?.lr || []) {
      const L = this.world.lairs[st[0]];
      if (L && st[1]) add(L.x, L.z, 1.6, 12, [1, 0.25, 0.15], 0.9 + 0.2 * Math.sin(T * 3));
    }
    for (const w of this.world.ways) if (!w.hearth && this.knownWays.has(w.id) && w.faction === this.faction) add(w.x, w.z, 3.2, 7, FAC_COL[w.faction], 0.7 * night);
    this.world.shrines.forEach((s, i) => { const o = this.objState?.sh?.[i]?.[1]; if (o) add(s.x, s.z, 2.6, 10, FAC_COL[o], 0.25 + 0.8 * night); });
    cands.sort((a, b) => a.d - b.d);
    this.pl.fill(0); this.pc.fill(0);
    for (let i = 0; i < 4 && i < cands.length; i++) {
      const L = cands[i];
      this.pl.set([L.x, L.y, L.z, L.r], i * 4);
      this.pc.set(L.c, i * 3);
    }
  }

  /** Is this world point below ground in a part of the delve nobody in your party has seen? */
  hiddenByFog(x, z) {
    const D = this.delve;
    if (!D) return false;
    const L = D.layout, tx = Math.floor((x - D.info.ox) / DTILE), tz = Math.floor((z - D.info.oz) / DTILE);
    if (tx < 0 || tz < 0 || tx >= L.N || tz >= L.N) return true;
    return !D.seen[tz * L.N + tx];
  }

  /** Below ground: you and your party light the way, and the dark lifts where you've been. */
  updateFog() {
    const D = this.delve;
    if (!D) return;
    const ox = D.info.ox, oz = D.info.oz;
    for (const v of this.views.values()) {
      if (v.kind !== 'p' || (v.id !== this.selfId && !(v.flags & F.PARTY))) continue;
      // in the Deeps your light decides how far you see; your party by their lanterns
      const r = !D.info.cave ? undefined : v.id === this.selfId ? Math.max(2, this.caveDk || 3) : v.flags & F.LIT ? 11 : 4;
      if (reveal(D.layout, D.seen, v.x - ox, v.z - oz, r)) D.shroudDirty = true;
    }
    if (!D.shroudDirty || this.time - D.shroudAt < 0.25) return;
    D.shroudDirty = false;
    D.shroudAt = this.time;
    if (D.shroud) this.r.free(D.shroud);
    D.shroud = this.r.mesh(M.shroudMesh(D.layout, D.seen, D.K, ox, oz).data());
  }

  /** Below ground: torch flames, portal swirls, dust in the lamplight. */
  drawDelve(m, dt) {
    const D = this.delve, R = this.r, T = this.time;
    if (D.shroud) R.draw(D.shroud, m);
    for (const t of D.torches) {
      if (!this.near(t.x, t.z, 40) || this.hiddenByFog(t.x, t.z)) continue;
      trs(m, t.x, 1.55, t.z, T * 2, 0.32, 0.32 + Math.sin(T * 13 + t.x) * 0.05, 0.32);
      R.draw(this.meshes.flame, m, null, 1, 0.25);
      if (Math.random() < 0.25) this.burst(t.x, 1.8, t.z, 1, D.light, 0.8, 0.8, 0.1, -1.5);
    }
    for (const p of D.portals) {
      const on = !p.hall || D.info.cleared;
      if (!on || !this.near(p.x, p.z, 40) || this.hiddenByFog(p.x, p.z)) continue;
      trs(m, p.x, 1.0 + Math.sin(T * 2) * 0.1, p.z, T * 1.5, 0.7, 1.3, 0.7);
      R.draw(this.meshes.shrineCrystal, m, [0.55, 0.75, 1, 0.6], 1, 0.3);
      if (Math.random() < dt * 30) {
        const a = Math.random() * 6.28, r = 1.6;
        this.particles.push({ x: p.x + Math.cos(a) * r, y: 0.2, z: p.z + Math.sin(a) * r, vx: -Math.cos(a) * 0.9, vy: 1.2, vz: -Math.sin(a) * 0.9, life: 1.2, t: 1.2, col: [0.6, 0.8, 1], size: 0.35, g: 0, star: Math.random() < 0.3 });
      }
    }
  }

  drawObjectives(m) {
    const R = this.r, H = this.world.heightAt, T = this.time;
    const o = this.objState;
    // delve mouths: a dark way down, a soft glow to find it by
    for (const d of this.delves) {
      if (!this.near(d.x, d.z, 70)) continue;
      const y = H(d.x, d.z);
      if (!this.inView(d.x, y + 1.5, d.z, 4)) continue;
      trs(m, d.x, y, d.z, this.faction === 'hunter' ? Math.PI : 0, 1);
      R.draw(this.meshes['dm_' + d.kind], m);
      const col = d.kind === 'glade' ? [0.5, 1, 0.75] : d.kind === 'crypt' ? [0.6, 0.75, 1] : [1, 0.7, 0.45];
      if (Math.random() < 0.3) this.burst(d.x + (Math.random() - 0.5) * 2, y + 0.4, d.z + 0.6, 1, col, 0.6, 1.4, 0.4, -1, Math.random() < 0.4);
      this.glints.push(d.x, y + 3.6 + Math.sin(T * 2 + d.id) * 0.15, d.z, col[0], col[1], col[2], 0.85, -(1.1 + 0.3 * Math.sin(T * 4 + d.id)));
    }
    this.world.shrines.forEach((s, i) => {
      if (!this.near(s.x, s.z, 60)) return;
      const st = o?.sh?.[i];
      const owner = st?.[1] || null;
      const prog = (st?.[0] || 0) / 100;
      const col = owner ? FAC_COL[owner] : prog > 0 ? mix(FAC_COL.none, FAC_COL.witch, prog) : mix(FAC_COL.none, FAC_COL.hunter, -prog);
      trs(m, s.x, H(s.x, s.z) + 2.6 + Math.sin(T * 1.6 + i) * 0.25, s.z, T * 0.8, 0.9);
      R.draw(this.meshes.shrineCrystal, m, [col[0], col[1], col[2], 0.65]);
    });
    this.world.bastions.forEach((b, i) => {
      if (!this.near(b.x, b.z, 70)) return;
      const st = o?.bs?.[i];
      if (st?.[2]) return;
      const y = H(b.x, b.z);
      const col = b.faction === 'witch' ? FAC_COL.witch : FAC_COL.hunter;
      if (b.faction === 'witch') trs(m, b.x, y + 8.6 + Math.sin(T * 2) * 0.2, b.z, T, 1.1);
      else trs(m, b.x, y + 6.4, b.z, T * 3, 1, 1 + Math.sin(T * 9) * 0.12, 1);
      R.draw(b.faction === 'witch' ? this.meshes.shrineCrystal : this.meshes.flame, m, [col[0], col[1], col[2], st?.[1] ? 0.2 : 0.45], 1, 0.4);
    });
    // town hearth fires
    const fires = [];
    for (const f of ['witch', 'hunter']) { const t = this.world.towns[f]; fires.push([t.hearth.x, t.hearth.z, 0.8]); }
    for (const c of this.world.camps) fires.push([c.x, c.z, 0.65]);
    for (const [fx, fz, sc] of fires) {
      if (!this.near(fx, fz, 60)) continue;
      trs(m, fx, H(fx, fz) + 0.3, fz, T * 2, sc, sc + Math.sin(T * 11) * 0.1, sc);
      R.draw(this.meshes.flame, m, null, 1, 0.3);
      if (Math.random() < 0.3) this.burst(fx, H(fx, fz) + 1, fz, 1, [1, 0.6, 0.2], 1, 1.2, 0.4, -1.5);
    }
    this.drawFires(m);
    // waystone caps: lit when your House knows them
    for (const w of this.world.ways) {
      if (w.hearth || !this.near(w.x, w.z, 60)) continue;
      const known = this.knownWays.has(w.id) && w.faction === this.faction;
      const col = known ? FAC_COL[w.faction] : [0.55, 0.55, 0.6];
      trs(m, w.x, H(w.x, w.z) + 3.3 + Math.sin(T * 1.8 + w.id) * 0.12, w.z, T * 0.9, 0.42);
      R.draw(this.meshes.shrineCrystal, m, [col[0], col[1], col[2], known ? 0.75 : 0.4], 1, known ? 0.3 : 1);
    }
    // roused lairs: a slow red pulse above the altar
    for (const st of o?.lr || []) {
      const L = this.world.lairs[st[0]];
      if (!L || !st[1]) continue;
      trs(m, L.x, H(L.x, L.z) + 1.6 + Math.sin(T * 3) * 0.15, L.z, T * 2, 0.5);
      R.draw(this.meshes.shrineCrystal, m, [1, 0.25, 0.2, 0.7], 1, 0.3);
    }
  }

  /**
   * rev23: the passes' fire stops, beacons and bothies. Lit: coals, a flame that
   * sinks as it burns down, sparks, and the ring its warmth reaches. Out: cold
   * charcoal and a thread of grey smoke.
   */
  drawFires(m) {
    const R = this.r, H = this.world.heightAt, T = this.time;
    for (const [id, x, z, left] of this.fiNear || []) {
      if (inCaveSpace(x) || !this.near(x, z, 60)) continue;
      const y = H(x, z);
      if (left === 0) {
        if (Math.random() < 0.04) this.particles.push({ x, y: y + 1.1, z, vx: 0.1, vy: 0.5, vz: 0.05, life: 2.4, t: 2.4, col: [0.5, 0.5, 0.54], size: 0.3, g: 0, a: 0.35, star: false });
        continue;
      }
      // the last half minute it sinks: time to feed it
      const k = left < 0 || left > 30 ? 1 : 0.45 + 0.55 * (left / 30);
      trs(m, x, y + 1.0, z, 0, 0.42);
      R.draw(this.meshes.orb, m, [1, 0.42, 0.12, 1], 0.85, 0);
      trs(m, x, y + 1.0, z, T * 2, 0.75 * k, (0.95 + Math.sin(T * 11 + id) * 0.12) * k, 0.75 * k);
      R.draw(this.meshes.flame, m, null, 1, 0.25);
      this.glints.push(x, y + 1.5, z, 1, 0.62, 0.25, 0.3 * k, (2.6 + 0.25 * Math.sin(T * 9 + id)) * k);
      if (Math.random() < 0.35 * k) this.burst(x, y + 1.7, z, 1, [1, 0.62, 0.25], 1, 1.2, 0.3, -1.5);
    }
    const kits = this.world.passKit;
    for (const id in kits) {
      const K = kits[id];
      // your own beacon, while it burns
      const b = K.places.beacon;
      if (b && K.faction === this.faction && this.beaconLit && this.near(b.x, b.z, 70)) {
        const y = H(b.x, b.z);
        trs(m, b.x, y + 1.6, b.z, T * 1.7, 2, 2.3 + Math.sin(T * 9) * 0.25, 2);
        R.draw(this.meshes.flame, m, null, 1, 0.25);
        this.glints.push(b.x, y + 3.4, b.z, 1, 0.6, 0.25, 0.35, 5);
        if (Math.random() < 0.7) this.burst(b.x, y + 3.6, b.z, 1, [1, 0.6, 0.2], 1.6, 1.8, 0.6, -2);
      }
      // smoke from each bothy's chimney: somebody keeps a fire in
      for (const h of K.bothies) {
        if (!this.near(h.x, h.z, 45) || Math.random() > 0.16) continue;
        this.particles.push({ x: h.x, y: H(h.x, h.z) + 3.6, z: h.z, vx: 0.25, vy: 0.9, vz: 0.1, life: 3, t: 3, col: [0.72, 0.72, 0.76], size: 0.55, g: 0, a: 0.4, star: false });
      }
    }
  }

  /**
   * rev26: an heir flying off on a Crow Step or Smoke Step: 'crow', 'smoke' or
   * null. Your own heir goes by the flight your screen started at once (see
   * predictBlink) rather than the server's word, which comes a little later.
   */
  flightOf(v, now) {
    let on = !!(v.flags & F.FORM);
    const f = this.selfFlight;
    if (v.id === this.selfId && f && now - f.at < f.dur + 1500) on = now - f.at < f.dur;
    return on ? (v.extra === 'hunter' ? 'smoke' : 'crow') : null;
  }

  /** Characters, monsters, caches and traps. In the shadow pass, only the bodies. */
  drawEntities(m, now, shadowPass = false) {
    const R = this.r, H = this.world.heightAt, T = this.time;
    const wm = mat4();
    const fogged = !!this.delve;
    for (const v of this.views.values()) {
      if (!this.near(v.x, v.z, 60)) continue;
      // below ground, what's in the unexplored dark stays there
      if (fogged && v.id !== this.selfId && this.hiddenByFog(v.x, v.z)) continue;
      const body = v.kind === 'p' || v.kind === 'm' ? bodyOf(v.kind, v.extra) : null;
      const y = body ? standY(this.world, v.x, v.z, body.tall) : H(v.x, v.z);
      // off screen: skip (the shadow pass keeps anything whose shadow may show)
      if (!shadowPass && v.kind !== 'j' && !this.inView(v.x, y + 1, v.z, v.kind === 'm' ? cullRadius('m', v.extra) : 2)) continue;
      const flash = now - v.hitT < 110 ? FLASH : null;
      const goneA = presence(v, now);
      if (v.kind === 'p') {
        // rev26: flying as crows or smoke, the heir's body is not there at all
        const form = this.flightOf(v, now);
        if (!shadowPass && !!form !== !!v.flyWas) { flightEdge(this, v, y, form || v.flyWas, !!form); v.flyWas = form; if (!form) v.flyAt = null; }
        if (form) { if (!shadowPass) drawFlight(this, m, v, y, form); continue; }
        const dead = v.flags & F.DEAD;
        const moving = v.flags & F.MOVING;
        const bob = moving ? Math.abs(Math.sin(v.walk)) * 0.08 : Math.sin(T * 2 + v.id) * 0.02;
        const lean = moving ? 0.12 : 0;
        const dash = v.flags & F.DASH ? 0.35 : 0;
        const sw = Math.max(0, 1 - (now - v.swingT) / 260);
        const wk = M.WEAPON_MESH[v.wk];
        const ranged = wk === 'wand' || wk === 'staff' || wk === 'crossbow';
        const pose = ranged ? null : swingPose((now - v.swingT) / SWING_MS);
        // a walk cycle: legs stride, arms swing against them, the body rolls
        // a little over each step and breathes when still
        const stride = moving && !dead ? Math.sin(v.walk) : 0;
        const roll = dead ? 0 : stride * 0.05;
        const breathe = moving || dead ? 1 : 1 + Math.sin(T * 2.2 + v.id) * 0.012;
        trs(m, v.x, y + bob, v.z, v.rot, HEIR_SCALE, breathe * HEIR_SCALE, HEIR_SCALE, dead ? 1.4 : lean + dash + (pose ? pose[2] : 0), roll);
        const fac = v.extra === 'hunter' ? 'hunter' : 'witch';
        // the House's look (skin, hair, band) on the head and hands; the gear's
        // own look on the rest: the robe's dye, the hat, the boots
        const lk = Math.max(0, Math.min(M.LOOKS_PER_FACTION - 1, this.meta?.[v.id]?.lk | 0));
        const [hk, bk, dye, tk, til] = Array.isArray(v.gl) ? v.gl : ['', '', FACTION_DYE[fac], '', 0];
        const dy = Number.isInteger(dye) && dye >= 0 && dye < DYES.length ? dye : FACTION_DYE[fac];
        const tint = flash || (v.flags & F.VEILED ? [0.35, 0.4, 0.75, 0.6] : v.flags & F.LINGER ? [0.6, 0.7, 1, 0.35] : v.flags & F.OATH ? [1, 0.95, 0.75, 0.4] : v.flags & F.WOUNDED ? [0.7, 0.2, 0.2, 0.15] : null);
        const hunter = fac === 'hunter', hat = hk && HAT_LOOK[hk] ? hk : '', boot = bk && BOOT_LOOK[bk] ? bk : '';
        // the sun only needs the outline of them
        if (shadowPass) R.draw(this.meshes['sh_' + fac + (hat && HAT_LOOK[hat].shape === 'hood' ? '_hood' : '')], m);
        else R.draw(this.heirMesh('body', fac, dy, lk, hat), m, tint);
        // the cape trails behind a run, lifts on a dash and stirs when still
        const flow = dead ? 0 : dash ? 0.75 : moving ? 0.34 + Math.sin(v.walk * 2) * 0.07 : Math.sin(T * 1.7 + v.id) * 0.025;
        attach(wm, m, 0, 1.17, -0.13, 0, 1, (hunter ? 0.17 : 0.36) + flow, -stride * 0.05);
        R.draw(this.heirMesh('cape', fac, dy, lk), wm, tint);
        if (!dead) {
          const lm = this.heirMesh('leg', fac, FACTION_DYE[fac], 0, boot), am = this.heirMesh('arm', fac, dy, lk);
          if (!shadowPass && hunter) {
            for (const sd of [-1, 1]) { attach(wm, m, sd * 0.115, 0.5, 0, sd * 0.12, 1, -sd * stride * 0.6); R.draw(lm, wm, tint); }
          } else if (!shadowPass) {
            for (const sd of [-1, 1]) { attach(wm, m, sd * 0.12, 0, -sd * stride * 0.19, sd * 0.15, 1); R.draw(lm, wm, tint); }
          }
          const ax = hunter ? 0.27 : 0.245, bow = wk === 'crossbow';
          // the weapon arm follows the swing or holds still to aim; the other
          // swings free, or comes across to steady a crossbow
          const reach = pose ? -0.35 - pose[0] * 0.5 : bow ? -0.95 - sw * 0.2 : ranged && wk ? -0.75 - sw * 0.5 : 0;
          if (bow) attach(wm, m, -ax, 1.12, 0.03, 0.62, 1, -1.15 - sw * 0.15, 0); else attach(wm, m, -ax, 1.12, 0.03, 0, 1, stride * 0.5 - 0.08, -0.2);
          if (!shadowPass) R.draw(am, wm, tint);
          attach(wm, m, ax, 1.12, 0.03, bow ? -0.25 : 0, 1, wk ? reach : -stride * 0.5 - 0.08, bow ? 0.08 : 0.2);
          R.draw(am, wm, tint);
          HAND.set(transform4(wm, 0, -0.45, 0.05));
          // a trinket shows as a flicker at the chest now and then (about every
          // ten seconds, each heir on their own beat): its colour says what it
          // does, its brightness its item level, its number of glints its tier
          if (!shadowPass && tk && !(v.flags & F.VEILED)) this.trinketGlint(v, y + bob, tk, til);
        }
        if (!shadowPass && (v.flags & F.BROOM) && Math.random() < 0.7) this.burst(v.x - Math.sin(v.rot) * 0.5, y + 0.4, v.z - Math.cos(v.rot) * 0.5, 1, [0.75, 0.55, 1], 1, 0.5, 0.2, -1, true);
        if (!shadowPass && (v.flags & F.VEILED) && Math.random() < 0.25) this.burst(v.x, y + 1, v.z, 1, [0.75, 0.8, 1], 0.6, 0.7, 0.4, -1);
        if (!shadowPass && (v.flags & F.AIMING) && Math.random() < 0.5) this.burst(v.x + Math.sin(v.rot) * 0.9, y + 1.2, v.z + Math.cos(v.rot) * 0.9, 1, [1, 0.85, 0.45], 0.3, 0.3, 0.05, 0, true);
        if (!shadowPass && (v.flags & F.GATHER) && Math.random() < 0.35) this.burst(v.x + Math.sin(v.rot) * 0.7, y + 0.5, v.z + Math.cos(v.rot) * 0.7, 1, [1, 0.95, 0.6], 1.5, 0.6, 0.3, -1, true);
        if (wk && !dead) {
          // held in the hand the arm has just put somewhere
          if (wk === 'crossbow') attach(wm, m, 0, 0, 0, 0, 1, -0.04 - sw * 0.3, 0);
          else if (wk === 'staff') attach(wm, m, 0, 0, 0, 0, 1, 0.12 + sw * 0.7, -0.06);
          else if (ranged) attach(wm, m, 0, 0, 0, 0, 1, 1.0 - sw * 0.6, -0.1);
          else attach(wm, m, 0, 0, 0, 0, 1, pose[0] + 0.25, pose[1]);
          wm[12] = HAND[0]; wm[13] = HAND[1]; wm[14] = HAND[2];
          R.draw(this.meshes['w_' + v.wk], wm, flash);
          // a short bright trail off the blade tip through the slash
          if (!shadowPass && pose && pose[3] > 0 && this.near(v.x, v.z, 30)) {
            const tip = transform4(wm, 0, wk === 'saber' ? 0.85 : 0.5, 0);
            this.particles.push({ x: tip[0], y: tip[1], z: tip[2], vx: 0, vy: 0, vz: 0, life: 0.16, t: 0.16, col: v.extra === 'hunter' ? [0.95, 0.97, 1] : [0.85, 0.6, 1], size: 0.32 * pose[3], g: 0 });
          }
        }
      } else if (v.kind === 'm') {
        const boss = v.extra === 'gorb_mother';
        const moving = v.flags & F.MOVING;
        const wind = v.flags & F.WINDUP;
        const squash = wind ? 1 + Math.sin(T * 30) * 0.06 : moving ? 1 + Math.sin(v.walk * 1.4) * 0.06 : 1 + Math.sin(T * 2.4 + v.id) * 0.03;
        const s = goneA * scaleOf(v.extra);
        trs(m, v.x, y - (1 - goneA) * 0.6, v.z, v.rot, s, s * (2 - squash), s, wind ? -0.15 : 0, moving && !wind ? Math.sin(v.walk * 0.7) * 0.09 : 0);
        const elite = scaleOf(v.extra) > 1;
        const ally = v.flags & F.ALLY;
        const spirit = v.extra === 'spirit_wolf' || v.extra === 'illusion_w' || v.extra === 'illusion_h' || v.extra === 'revenant_w' || v.extra === 'revenant_h';
        const tint = flash || (spirit ? [0.55, 0.85, 1, 0.42 + 0.08 * Math.sin(T * 6 + v.id)] : ally ? [0.4, 1, 0.75, 0.22] : v.flags & F.BEGUILED ? [1, 0.6, 1, 0.3] : v.flags & F.ENRAGED ? [1, 0.2, 0.15, 0.25] : v.flags & F.ROOTED ? [0.3, 0.8, 0.3, 0.3] : v.flags & F.ASLEEP ? [0.45, 0.5, 0.85, 0.3] : elite && !ally ? [0.9, 0.55, 0.15, 0.16] : null);
        R.draw(this.meshes[modelOf(v.extra)] || this.meshes.gorb, m, tint);
        if (!shadowPass && v.flags & (F.ASLEEP | F.AFRAID)) artSigns(this, v, y, bodyOf('m', v.extra).top);
        if (!shadowPass && spirit && Math.random() < 0.2) this.burst(v.x, y + 0.6, v.z, 1, [0.6, 0.85, 1], 0.6, 0.7, 0.4, -1, true);
        if (!shadowPass && elite && Math.random() < 0.15) this.burst(v.x, y + 1.6 * scaleOf(v.extra), v.z, 1, [1, 0.6, 0.2], 1, 1, 1, -1);
        if (!shadowPass && boss && Math.random() < 0.2) this.burst(v.x, y + 4, v.z, 1, [0.5, 0.9, 0.3], 1, 1.4, 2.5, -1);
      } else if (v.kind === 'c') {
        // v.hp is the pile's kind: 0 a fallen heir's cache, 1 a kill's loot, 2 gear someone dropped;
        // v.flags is 1 while you may take it (someone else's kill loot sits dull until it is free)
        const kind = v.hp | 0, mine = v.flags & 1;
        const sc = kind === 1 ? 0.6 : kind === 2 ? 0.75 : 1;
        const col = kind === 2 ? [0.7, 0.85, 1] : [1, 0.85, 0.3];
        trs(m, v.x, y + Math.sin(T * 3 + v.id) * 0.05 * sc, v.z, T * 0.5 + v.id, sc);
        R.draw(this.meshes.cache, m, mine ? null : [0.2, 0.2, 0.25, 0.45]);
        if (!shadowPass && mine && Math.random() < 0.12 * sc) this.burst(v.x, y + 0.7 * sc, v.z, 1, col, 1, 0.9, 0.3, -2, true);
        if (!shadowPass && mine) this.glints.push(v.x, y + 0.6 + 0.7 * sc + Math.sin(T * 2 + v.id) * 0.1, v.z, col[0], col[1], col[2], 0.9 * sc, -(0.9 + 0.3 * Math.sin(T * 5 + v.id)));
      } else if (v.kind === 't') {
        trs(m, v.x, y + 0.03, v.z, 0, 1);
        R.draw(this.meshes.trap, m);
      } else if (v.kind === 'z') artGround(this, m, v);
    }
  }

  drawTransparent(m, now, dt) {
    const R = this.r, H = this.world.heightAt, T = this.time;
    R.transparent(false);
    // ground that works on whoever stands in it: burning cinders, a bubbling
    // cauldron, scattered caltrops
    for (const v of this.views.values()) {
      if (v.kind !== 'z' || !this.near(v.x, v.z, 50)) continue;
      const r = v.hp || 3, G = ZONE_LOOK[v.extra] || ZONE_LOOK.cinders;
      trs(m, v.x, H(v.x, v.z) + 0.1, v.z, 0, r);
      R.draw(this.meshes.disc, m, G.disc, (G.dark || 0.2) + 0.08 * Math.sin(T * 9 + v.id), 0);
      trs(m, v.x, H(v.x, v.z) + 0.12, v.z, T * 0.7, r);
      R.draw(this.meshes.ring, m, G.ring, 0.6, 0);
      artGroundGlow(this, m, v);
      if (Math.random() < G.rate) {
        const a = Math.random() * 6.28, d = Math.random() * r, h = H(v.x, v.z);
        // cinders fall; a cauldron's bubbles rise; caltrops glint where they lie
        if (G.up) this.particles.push({ x: v.x + Math.cos(a) * d, y: h + 0.2, z: v.z + Math.sin(a) * d, vx: 0, vy: 1.6, vz: 0, life: 0.9, t: 0.9, col: G.p, size: 0.3, g: -0.5 });
        else if (G.still) this.particles.push({ x: v.x + Math.cos(a) * d, y: h + 0.15, z: v.z + Math.sin(a) * d, vx: 0, vy: 0, vz: 0, life: 0.5, t: 0.5, col: G.p, size: 0.28, g: 0, star: true });
        else this.particles.push({ x: v.x + Math.cos(a) * d, y: h + 3 + Math.random(), z: v.z + Math.sin(a) * d, vx: 0, vy: -5, vz: 0, life: 0.6, t: 0.6, col: G.p, size: 0.32, g: 3 });
      }
    }
    // blob shadows
    for (const v of this.views.values()) {
      if (!this.near(v.x, v.z, 40) || v.kind === 'j' || v.kind === 'z') continue;
      const s = v.kind === 'm' ? bodyOf('m', v.extra).foot : 0.5;
      trs(m, v.x, H(v.x, v.z) + 0.04, v.z, 0, s);
      R.draw(this.meshes.shadow, m, null, this.shadows ? 0.12 : 0.28, 0);
    }
    // target ring and party rings
    for (const v of this.views.values()) {
      if (v.kind !== 'p' && v.kind !== 'm') continue;
      const tg = v.flags & F.TARGETED, pt = v.flags & F.PARTY;
      if (!tg && !pt && v.id !== this.selfId) continue;
      const s = bodyOf(v.kind, v.extra).ring * (tg ? 1 + Math.sin(T * 6) * 0.06 : 1);
      trs(m, v.x, H(v.x, v.z) + 0.06, v.z, T, s);
      const col = tg ? [1, 0.3, 0.25, 1] : v.id === this.selfId ? [1, 1, 1, 1] : [0.4, 1, 0.6, 1];
      R.draw(this.meshes.ring, m, col, tg ? 0.9 : 0.35, 0);
    }
    // marked / cursed foes: a sigil ring that hovers over them
    for (const v of this.views.values()) {
      if (!(v.flags & F.MARKED) || v.gone || !this.near(v.x, v.z, 40)) continue;
      const B = bodyOf(v.kind, v.extra), sc = B.scale;
      const top = v.kind === 'm' ? B.top + 0.3 * sc : 2.6;
      trs(m, v.x, H(v.x, v.z) + top, v.z, T * 2.2, 0.38 * sc);
      R.draw(this.meshes.ring, m, [1, 0.35, 0.25, 1], 0.85, 0);
      trs(m, v.x, H(v.x, v.z) + 0.08, v.z, -T * 1.4, 0.95 * sc);
      R.draw(this.meshes.ring, m, [1, 0.3, 0.2, 1], 0.45, 0);
    }
    // gatherable nodes: a soft pulse on the ground in their colour
    for (const n of this.nearNodes()) {
      if (!this.near(n.x, n.z, 30) || this.nodesDown.has(n.id)) continue;
      if (!this.inView(n.x, H(n.x, n.z), n.z, 1.5)) continue;
      const c = NODE_GLINT[n.k] || [1, 1, 1];
      const ph = (this.time * 0.6 + n.id * 0.37) % 1;
      trs(m, n.x, H(n.x, n.z) + 0.05, n.z, 0, 0.7 + ph * 0.7);
      R.draw(this.meshes.ring, m, [c[0], c[1], c[2], 1], 0.5 * (1 - ph), 0);
    }
    // shrine capture rings
    this.world.shrines.forEach((s, i) => {
      if (!this.near(s.x, s.z, 50)) return;
      const st = this.objState?.sh?.[i];
      const owner = st?.[1];
      const col = owner ? FAC_COL[owner] : FAC_COL.none;
      trs(m, s.x, H(s.x, s.z) + 0.3, s.z, -T * 0.3, 6);
      R.draw(this.meshes.ring, m, [col[0], col[1], col[2], 1], 0.35 + 0.15 * Math.sin(T * 2), 0);
    });
    // move marker
    if (this.moveMarker && now - this.moveMarker.t < 700) {
      const a = 1 - (now - this.moveMarker.t) / 700;
      trs(m, this.moveMarker.x, H(this.moveMarker.x, this.moveMarker.z) + 0.07, this.moveMarker.z, 0, 0.3 + 0.5 * (1 - a));
      R.draw(this.meshes.ring, m, [1, 1, 1, 1], a, 0);
    }
    // timed effects
    this.fx = this.fx.filter((f) => T - f.t0 < f.life);
    for (const f of this.fx) {
      if (T < f.t0) continue;
      const a = (T - f.t0) / f.life;
      if (drawArtFx(this, m, f, a)) continue;
      if (f.k === 'ring') {
        trs(m, f.x, H(f.x, f.z) + 0.15, f.z, 0, f.r * (0.4 + 0.6 * a));
        R.draw(this.meshes.ring, m, [f.col[0], f.col[1], f.col[2], 1], 1 - a, 0);
        trs(m, f.x, H(f.x, f.z) + 0.1, f.z, 0, f.r * a);
        R.draw(this.meshes.disc, m, [f.col[0], f.col[1], f.col[2], 1], (1 - a) * 0.25, 0);
      } else if (f.k === 'pillar') {
        const k2 = Math.sin(Math.min(1, a) * Math.PI);
        trs(m, f.x, H(f.x, f.z) + 0.1 + (1 + a * 4) * 0.45, f.z, T * 2, f.r * (1 - a * 0.5), 1 + a * 4, f.r * (1 - a * 0.5));
        R.draw(this.meshes.orb, m, [f.col[0], f.col[1], f.col[2], 1], 0.22 * k2, 0);
      } else if (f.k === 'rocks' || f.k === 'rubble') {
        // rev23: falling stone. The ring says where, the stones' own shadow darkens
        // as they come, grit runs ahead of them, and they lie there a while after
        const y = H(f.x, f.z), down = f.k === 'rubble';
        if (!down) {
          trs(m, f.x, y + 0.12, f.z, 0, f.r);
          R.draw(this.meshes.disc, m, [0.08, 0.06, 0.06, 1], 0.12 + 0.38 * a, 0);
          trs(m, f.x, y + 0.15, f.z, 0, f.r);
          R.draw(this.meshes.ring, m, [1, 0.25, 0.1, 1], 0.65 + 0.3 * Math.sin(T * 18), 0);
          if (Math.random() < 0.8) { const q = Math.random() * 6.283, d = Math.random() * f.r; this.particles.push({ x: f.x + Math.cos(q) * d, y: y + 5 + Math.random() * 3, z: f.z + Math.sin(q) * d, vx: 0, vy: -3, vz: 0, life: 0.9, t: 0.9, col: [0.66, 0.6, 0.53], size: 0.3, g: 6, star: false }); }
        }
        for (let i = 0; i < 7; i++) {
          const q = i * 2.4 + f.x, d = Math.sqrt(i / 7) * f.r * 0.85, s = 0.38 + ((i * 3) % 4) * 0.13;
          const px = f.x + Math.cos(q) * d, pz = f.z + Math.sin(q) * d;
          // each drops in the last part of the warning, one after another
          const fall = down ? 0 : Math.max(0, 1 - Math.max(0, a - 0.35 - (i % 3) * 0.08) / (0.65 - (i % 3) * 0.08));
          if (!down && fall >= 1) continue;
          const sink = down ? Math.max(0, a - 0.75) * 4 * s * 1.6 : 0;
          trs(m, px, H(px, pz) + s * 0.4 - sink + (1 - (1 - fall) * (1 - fall)) * 15, pz, down ? i : T * 5 + i, s, s, s, down ? 0 : T * 6 + i);
          R.draw(this.meshes.boulder, m);
        }
      } else if (f.k === 'tele') {
        trs(m, f.x, H(f.x, f.z) + 0.12, f.z, 0, f.r);
        R.draw(this.meshes.disc, m, [1, 0.15, 0.1, 1], 0.18 + 0.12 * Math.sin(T * 20), 0);
        trs(m, f.x, H(f.x, f.z) + 0.14, f.z, 0, f.r * a);
        R.draw(this.meshes.disc, m, [1, 0.25, 0.1, 1], 0.35, 0);
        trs(m, f.x, H(f.x, f.z) + 0.15, f.z, 0, f.r);
        R.draw(this.meshes.ring, m, [1, 0.2, 0.1, 1], 0.8, 0);
      } else if (f.k === 'bubble') {
        const v = this.views.get(f.id);
        if (!v) continue;
        if (!(v.flags & F.SHIELD) && T - f.t0 > 0.3) { f.life = 0; continue; }
        trs(m, v.x, H(v.x, v.z) + 0.9, v.z, T, 0.95, 1.15, 0.95);
        R.draw(this.meshes.orb, m, [f.col[0], f.col[1], f.col[2], 1], 0.18, 0);
      }
    }
    // projectiles (additive glow). A plain weapon shot is its small shape and
    // a streak; an ability's shot keeps its sparks.
    R.transparent(true);
    for (const v of this.views.values()) {
      if (v.kind !== 'j') continue;
      const col = PROJ_COL[v.extra] || [1, 1, 1];
      const y = H(v.x, v.z) + 1.0;
      const look = SHOT_LOOK[v.extra];
      if (look) { this.drawShot(m, v, y, col, look); continue; }
      if (v.extra === 'silver') {
        trs(m, v.x, y, v.z, Math.atan2(v.tx - v.fx, v.tz - v.fz), 1.2);
        R.draw(this.meshes.bolt, m, [col[0], col[1], col[2], 0.5], 1, 0);
      } else {
        trs(m, v.x, y, v.z, this.time * 4, v.extra === 'doom' ? 0.42 + 0.06 * Math.sin(this.time * 20) : 0.22);
        R.draw(this.meshes.orb, m, [col[0], col[1], col[2], 1], 0.9, 0);
        if (v.extra === 'doom') { trs(m, v.x, y, v.z, 0, 0.62); R.draw(this.meshes.orb, m, [0.25, 0.05, 0.2, 1], 0.5, 0); }
      }
      if (Math.random() < 0.7) this.particles.push({ x: v.x, y, z: v.z, vx: 0, vy: 0.3, vz: 0, life: 0.35, t: 0.35, col, size: 0.35, g: 0 });
    }
    // melee blows: a quick slash arc in front of the heir, no sparks
    for (const v of this.views.values()) {
      if (v.kind !== 'p') continue;
      const age = now - v.swingT;
      if (age < 0 || age > SLASH_MS || !this.near(v.x, v.z, 40)) continue;
      const a = age / SLASH_MS, fac = v.extra === 'hunter' ? 'hunter' : 'witch';
      const sy = standY(this.world, v.x, v.z, bodyOf('p', v.extra).tall);
      // the arc sweeps a little across as it fades, tipped like a diagonal cut
      trs(m, v.x, sy + 1.0 - a * 0.25, v.z, v.rot + 0.45 - a * 0.9, 1.05 + a * 0.15, 1, 1.05 + a * 0.15, 0, fac === 'hunter' ? -0.4 : 0.4);
      R.draw(this.meshes['arc_' + fac], m, null, (1 - a) * 0.9, 0);
    }
    R.opaque();
    void dt;
  }

  /**
   * A plain weapon shot: a streak from where it has been to where it is,
   * then its shape on the tip (a glowing ball, or the bolt).
   */
  drawShot(m, v, y, col, look) {
    const R = this.r;
    if (v.ox == null) { v.ox = v.fx; v.oz = v.fz; }
    let dx = v.tx - v.fx, dz = v.tz - v.fz, d = Math.hypot(dx, dz);
    // first frames: aim along where it came from
    if (d < 1e-3) { dx = v.x - v.ox; dz = v.z - v.oz; d = Math.hypot(dx, dz); }
    const ry = d > 1e-3 ? Math.atan2(dx, dz) : 0;
    const len = Math.min(look.len, Math.hypot(v.x - v.ox, v.z - v.oz));
    if (d > 1e-3 && len > 0.05) {
      const ux = dx / d, uz = dz / d, half = len / 2;
      const mx = v.x - ux * half, mz = v.z - uz * half;
      const tc = look.tc;
      trs(m, mx, y, mz, ry, look.w, look.w, half);
      R.draw(this.meshes.orb, m, [tc[0], tc[1], tc[2], 1], 0.35, 0);
      trs(m, mx + ux * half * 0.3, y, mz + uz * half * 0.3, ry, look.w * 0.4, look.w * 0.4, half * 0.7);
      R.draw(this.meshes.orb, m, [Math.min(1, tc[0] + 0.4), Math.min(1, tc[1] + 0.4), Math.min(1, tc[2] + 0.4), 1], 0.55, 0);
    }
    if (look.head) {
      const [core, halo] = look.head;
      const pulse = 1 + 0.12 * Math.sin(this.time * 18 + v.id);
      trs(m, v.x, y, v.z, 0, halo * pulse);
      R.draw(this.meshes.orb, m, [col[0], col[1], col[2], 1], 0.4, 0);
      trs(m, v.x, y, v.z, 0, core);
      R.draw(this.meshes.orb, m, [Math.min(1, col[0] + 0.45), Math.min(1, col[1] + 0.45), Math.min(1, col[2] + 0.45), 1], 1, 0);
    } else {
      trs(m, v.x, y, v.z, ry, 0.85);
      R.draw(this.meshes.bolt, m, [col[0], col[1], col[2], 0.5], 1, 0);
    }
  }

  drawParticles(dt) {
    let n = 0;
    const out = this.pt;
    const ps = this.particles;
    let w = 0;
    for (let i = 0; i < ps.length; i++) {
      const p = ps[i];
      p.t -= dt;
      if (p.t <= 0 || n >= 2040) continue;
      p.vy -= p.g * dt;
      p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt;
      p.vx *= 0.96; p.vz *= 0.96;
      let a = p.t / p.life;
      // motes fade in and out and twinkle; everything else just fades
      if (p.a != null) a = Math.min(1, (1 - a) * 4, a * 3) * p.a * (0.6 + 0.4 * Math.sin(this.time * 4 + p.tw));
      const o = n * 8;
      out[o] = p.x; out[o + 1] = p.y; out[o + 2] = p.z;
      out[o + 3] = p.col[0]; out[o + 4] = p.col[1]; out[o + 5] = p.col[2]; out[o + 6] = a;
      const sz = p.size * (0.6 + a * 0.6);
      out[o + 7] = p.star ? -sz * 1.6 : sz;
      n++;
      ps[w++] = p;
    }
    ps.length = w;
    const gl = this.glints;
    for (let i = 0; i + 8 <= gl.length && n < 2048; i += 8, n++) for (let j = 0; j < 8; j++) out[n * 8 + j] = gl[i + j];
    this.r.points(out, n, this.h * this.dpr * 1.6);
    this.r.opaque();
  }
}
