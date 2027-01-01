// @ts-check
// rev10: what stands on the two mountain passes (the PASS half). b1's map gives
// the trail, the side ledges and the becks (shared/shape.js); this fills them:
// the fire stops, the beacon and the cairn, the keeper's seat, the frozen
// climbers, rockfall lanes, gust places with their lee stones, ice, the
// creatures and nodes of each stretch, the discovery places, and the props
// that draw them all. Its own random stream (seed ^ 0x9a55), and everything
// goes after the old valley's lists (world.*Core counts mark where they end),
// so nothing in the valley moves.
import { RNG } from './rng.js';
import { PASSES, passAt } from './shape.js';
import { levelAtXZ } from './zones.js';
import { coreOf } from './scenery.js';

/** Who sits on each pass's Tor, and its seat's name. */
export const KEEPERS = { crown_w: { type: 'cailleach', seat: "Gammer's Seat" }, crown_h: { type: 'grey_man', seat: "Gaffer's Pike" } };

/** Places with names a heir can find (one list for both passes; the pass's own name goes in front where it needs one). */
const PLACE_NAMES = {
  foot: '{p} Bothy',
  cairnfield: 'the Weeping Scree of {p}',
  bend2: 'the Lee Stones of {p}',
  icefall: '{p} Icefall',
  shieling: '{p} Shieling',
  eyrie: '{p} Eyrie',
  lookout: '{p} Lookout',
};

/** Fire stops at the named points of the climb. */
const FIRE_STOPS = [
  { at: 'foot', name: 'the Bothy fire', warm: 6 },
  { at: 'bend1', name: 'Scree Hearth', warm: 6 },
  { at: 'bend2', name: 'Lee Fire', warm: 7 },
  { at: 'summit', name: 'Summit Fire', warm: 8 },
  { at: 'lookout', name: 'Lookout Fire', warm: 7 },
];

/** Gusts hit where the gorge opens out. */
const GUST_AT = ['bend2', 'summit', 'lookout', 'tor', 'eyrie'];

const r1 = (v) => Math.round(v * 10) / 10;

/**
 * A walkable point near (x, z), at most `off` metres out in direction a (it
 * steps back toward the centre until it is on the trail or a landing).
 */
function onFoot(x, z, a, off) {
  for (let k = off; k >= 0; k -= 0.5) {
    const px = x + Math.cos(a) * k, pz = z + Math.sin(a) * k;
    const at = passAt(px, pz);
    if (at && at.d <= -0.6) return { x: r1(px), z: r1(pz) };
  }
  return { x: r1(x), z: r1(z) };
}

/** The direction down the trail from a place: toward the start of the segment that ends there. */
function downhill(P, x, z) {
  let best = null, bd = Infinity;
  for (const g of P.segs) {
    const d = Math.hypot(g.bx - x, g.bz - z);
    if (d < bd) { bd = d; best = g; }
  }
  if (!best) return { dx: 0, dz: 0 };
  const vx = best.ax - best.bx, vz = best.az - best.bz, l = Math.hypot(vx, vz) || 1;
  return { dx: vx / l, dz: vz / l };
}

/**
 * Dress both passes. Appends to world.nodes, world.spawns, world.landmarks
 * and world.props, and sets world.passKit[passId] with everything the pass
 * sim needs (shared/sim/pass.js).
 * @param {any} world @param {number} seed
 */
export function dressPasses(world, seed) {
  const rng = new RNG((seed ^ 0x9a55) >>> 0);
  world.nodesCore ??= world.nodes.length;
  world.spawnsCore ??= world.spawns.length;
  world.landmarksCore ??= world.landmarks.length;
  const nodes = world.nodes, spawns = world.spawns, props = world.props, landmarks = world.landmarks;
  /** @type {Record<string, any>} */
  const kits = {};
  // the old valley's giant trees reach the pass foot: keep their trunks clear
  const giants = props.filter((p) => p.g && PASSES.some((P) => p.x > P.box.x0 - 20 && p.x < P.box.x1 + 20 && p.z > P.box.z0 - 20 && p.z < P.box.z1 + 20)).map((p) => [p.x, p.z, coreOf(p, p.g)]);
  const clearOf = (x, z, need) => giants.every(([gx, gz, c]) => Math.hypot(gx - x, gz - z) - need >= c + 0.1) && !world.pushOut?.(x, z, 0.6);
  /** The nearest walkable, clear point to (x, z), within 10 m. */
  const settle = (x, z, need) => {
    const ok = (px, pz) => { const at = passAt(px, pz); return !!at && at.d <= -0.6 && clearOf(px, pz, need); };
    if (ok(x, z)) return { x, z };
    for (let r = 1; r <= 16; r++) for (let i = 0; i < 12; i++) { const a = (i / 12) * 6.283, px = x + Math.cos(a) * r, pz = z + Math.sin(a) * r; if (ok(px, pz)) return { x: px, z: pz }; }
    return { x, z };
  };
  const addNode = (k, x, z) => { const q = settle(x, z, 2.2); nodes.push({ id: nodes.length, k, x: r1(q.x), z: r1(q.z), pass: true }); };
  const addSpawn = (type, x, z, lvl, n, o = {}) => { const q = settle(x, z, 4); spawns.push({ id: spawns.length, type, x: r1(q.x), z: r1(q.z), lvl: Math.max(1, Math.min(25, Math.round(lvl))), n, pass: true, ...o }); };
  const lvlAt = (x, z, add = 0) => levelAtXZ(x, z) + add + rng.range(-0.6, 0.6);
  const prop = (k, x, z, s = 1, r = rng.range(0, 6.28)) => props.push({ k, x: r1(x), z: r1(z), s: Math.round(s * 100) / 100, r: Math.round(r * 100) / 100 });

  for (const P of PASSES) {
    // the foot sits among the haven's giant trees: the Bothy stands a little way up the trail
    const N = { ...P.named };
    const spots = (world.passSpots || []).filter((s) => s.pass === P.id);
    const main = spots.filter((s) => !s.ledge);
    const up = main.find((s) => s.s >= 18);
    if (up) N.foot = { ...N.foot, x: up.x, z: up.z };
    const onLedge = (name) => spots.filter((s) => s.ledge === name);
    const kit = { id: P.id, name: P.name, faction: P.faction, fires: [], places: {}, bothies: [], lanes: [], gusts: [], ice: [], climbers: [], keeper: KEEPERS[P.id] };
    kits[P.id] = kit;
    const place = (key, x, z, a, off) => { const p = onFoot(x, z, a, off); kit.places[key] = p; return p; };

    // rev23: a bothy is solid, and shelters whoever stands by it (shared/sim/pass.js).
    // It stands off to the side, clear of `off` (a fire, the gate) and of the trail's middle.
    const bothy = (x, z, r, off) => {
      let best = null, bs = -Infinity;
      for (let d = 3; d <= r + 8; d += 1) for (let i = 0; i < 16; i++) {
        const a = (i / 16) * 6.283, px = x + Math.cos(a) * d, pz = z + Math.sin(a) * d, at = passAt(px, pz);
        if (!at || at.d > -2.4 || !clearOf(px, pz, 2.4)) continue;
        const gap = Math.min(...off.map((o) => Math.hypot(o.x - px, o.z - pz)));
        if (gap < 5) continue;
        const score = -Math.abs(gap - 6) - Math.abs(at.d + 3) * 0.7;
        if (score > bs) { bs = score; best = { x: r1(px), z: r1(pz) }; }
      }
      if (!best) return;
      const o = off[0];
      // the door looks at the fire
      prop('bothy', best.x, best.z, 1, Math.atan2(o.x - best.x, o.z - best.z));
      world.addSolid?.({ x: best.x, z: best.z, r: 2, k: 'bothy', s: 1, rot: 0, drawn: true });
      kit.bothies.push(best);
    };

    // ── fire stops, the beacon and the cairn ─────────────────────────
    for (const F of FIRE_STOPS) {
      const at = N[F.at];
      const p0 = onFoot(at.x, at.z, rng.range(0, 6.28), at.r * 0.45), p = settle(p0.x, p0.z, 1.5);
      kit.fires.push({ x: p.x, z: p.z, kind: 'stop', name: F.name, warm: F.warm, at: F.at });
      prop('brazier', p.x, p.z, 1);
    }
    const sum = N.summit, sf = kit.fires.find((f) => f.at === 'summit');
    const away = Math.atan2(sum.z - sf.z, sum.x - sf.x);
    const beacon = place('beacon', sum.x, sum.z, away, sum.r * 0.6);
    prop('beaconpyre', beacon.x, beacon.z, 1.2, 0);
    const cairn = place('cairn', sum.x, sum.z, away + 2.2, sum.r * 0.55);
    prop('cairn', cairn.x, cairn.z, 1.7);

    // ── the keeper's seat on the Tor ────────────────────────────────
    const tor = N.tor;
    const seat = place('seat', tor.x, tor.z, 0, 0);
    addSpawn(kit.keeper.type, seat.x, seat.z, 18, 1, { keeper: true, respawn: 600 });
    const stone = onFoot(tor.x, tor.z, rng.range(0, 6.28), tor.r * 0.55);
    prop('menhir', stone.x, stone.z, 1.8);

    // ── the Shieling: Ned's fold ────────────────────────────────────
    const sh = N.shieling;
    place('gate', sh.x, sh.z, rng.range(0, 6.28), sh.r * 0.4);
    bothy(sh.x, sh.z, sh.r, [kit.places.gate]);
    for (let i = 0; i < 4; i++) { const a = i * 1.57 + 0.4; prop('fence', sh.x + Math.cos(a) * sh.r * 0.6, sh.z + Math.sin(a) * sh.r * 0.6, 1, a + 1.57); }
    addSpawn('crag_goat', sh.x, sh.z, 7, 2);
    bothy(N.foot.x, N.foot.z, N.foot.r, [kit.fires.find((f) => f.at === 'foot')]);

    // ── frozen climbers, the nest ───────────────────────────────────
    const cf = N.cairnfield, ic = N.icefall, ey = N.eyrie;
    const ned = place('ned', cf.x, cf.z, rng.range(0, 6.28), cf.r * 0.4);
    const moll = place('moll', ic.x, ic.z, rng.range(0, 6.28), ic.r * 0.4);
    const high = main.filter((s) => s.climb > 0.55 && s.climb < 0.85);
    const st = high.length ? high[rng.int(0, high.length - 1)] : { x: N.bend2.x, z: N.bend2.z };
    const stranger = onFoot(st.x, st.z, 0, 0);
    kit.climbers = [{ id: 0, who: 0, ...ned }, { id: 1, who: 1, ...moll }, { id: 2, who: 2, ...stranger }];
    for (const c of kit.climbers) prop('climber', c.x, c.z, 1);
    place('nest', ey.x, ey.z, rng.range(0, 6.28), ey.r * 0.5);
    prop('nest', kit.places.nest.x, kit.places.nest.z, 1);
    for (let i = 0; i < 6; i++) prop('cairn', cf.x + rng.range(-cf.r, cf.r) * 0.7, cf.z + rng.range(-cf.r, cf.r) * 0.7, rng.range(0.7, 1.2));

    // ── rockfall lanes: one on the Foot's climb, one across the Cairnfield's mouth ──
    const low = main.filter((s) => s.climb > 0.04 && s.climb < 0.12);
    if (low.length) { const s = low[Math.floor(low.length / 2)]; kit.lanes.push({ x: s.x, z: s.z, r: 3.2 }); }
    const mouth = main.filter((s) => Math.hypot(s.x - N.bend1.x, s.z - N.bend1.z) < 24 && kit.lanes.every((L) => Math.hypot(L.x - s.x, L.z - s.z) > 18)).sort((a, b) => Math.hypot(a.x - cf.x, a.z - cf.z) - Math.hypot(b.x - cf.x, b.z - cf.z))[0];
    if (mouth) kit.lanes.push({ x: mouth.x, z: mouth.z, r: 3.2 });
    for (const L of kit.lanes) {
      for (let i = 0; i < 4; i++) prop('rock', L.x + rng.range(-5, 5), L.z + rng.range(-5, 5), rng.range(0.5, 0.9));
      // rev23: what has come down before, and a warning on each side of it
      for (let i = 0; i < 9; i++) { const a = i * 2.4, q = Math.sqrt((i + 0.5) / 9) * (L.r + 1.2); prop('scree', L.x + Math.cos(a) * q, L.z + Math.sin(a) * q, rng.range(0.8, 1.3)); }
      const d = downhill(P, L.x, L.z);
      for (const sgn of [-1, 1]) { const w = onFoot(L.x + d.dx * sgn * (L.r + 4), L.z + d.dz * sgn * (L.r + 4), Math.atan2(d.dx, -d.dz), 3); prop('rocksign', w.x, w.z, 1, P.faction === 'witch' ? 0.52 + Math.PI : 0.52); }
    }

    // ── gust places, rags on stakes, and a lee stone or two ─────────
    for (const k of GUST_AT) {
      const at = N[k];
      const { dx, dz } = downhill(P, at.x, at.z);
      const lee = [];
      for (let i = 0; i < 2; i++) {
        const p = onFoot(at.x, at.z, rng.range(0, 6.28), at.r * 0.75);
        lee.push([p.x, p.z]);
        prop('leestone', p.x, p.z, 1);
      }
      kit.gusts.push({ at: k, x: at.x, z: at.z, r: at.r + 2, dx: r1(dx * 100) / 100, dz: r1(dz * 100) / 100, lee });
      const rs = onFoot(at.x, at.z, rng.range(0, 6.28), at.r * 0.9);
      prop('ragstake', rs.x, rs.z, 1);
    }

    // ── ice: the Icefall's floor, and the hunters' frozen pool ──────
    kit.ice.push({ x: ic.x, z: ic.z, r: ic.r + 1 });
    const B = P.beck;
    kit.tarn = { x: B.tarn.x, z: B.tarn.z, r: B.tarn.r, frozen: B.feature === 'frozen pool' };
    if (kit.tarn.frozen) kit.ice.push({ x: B.tarn.x, z: B.tarn.z, r: B.tarn.r });
    // the beck, drawn: water down its course, the footbridge, the fall or the frozen pool
    for (let i = 1; i < B.course.length; i++) {
      const a = B.course[i - 1], c = B.course[i];
      const len = Math.hypot(c.x - a.x, c.z - a.z);
      for (let t = 0; t < len; t += 4) {
        const f = (t + 2) / len, x = a.x + (c.x - a.x) * Math.min(1, f), z = a.z + (c.z - a.z) * Math.min(1, f);
        props.push({ k: 'beckwater', x: r1(x), z: r1(z), s: Math.round(B.w * 100) / 100, r: Math.round(Math.atan2(c.x - a.x, c.z - a.z) * 100) / 100 });
      }
    }
    props.push({ k: kit.tarn.frozen ? 'tarnice' : 'tarnwater', x: B.tarn.x, z: B.tarn.z, s: B.tarn.r, r: 0 });
    if (B.bridge) {
      const g = B.bridge;
      props.push({ k: 'footbridge', x: g.x, z: g.z, s: Math.round(g.len * 100) / 100, r: Math.round(Math.atan2(g.dx, g.dz) * 100) / 100 });
      if (B.feature === 'waterfall') { const up = B.course[0]; props.push({ k: 'waterfall', x: r1(g.x + (up.x - g.x) * 0.25), z: r1(g.z + (up.z - g.z) * 0.25), s: 1, r: 0 }); }
    }
    // two herbs on the walkable ground nearest the tarn
    const bank = [...main].sort((a, b) => Math.hypot(a.x - B.tarn.x, a.z - B.tarn.z) - Math.hypot(b.x - B.tarn.x, b.z - B.tarn.z)).slice(0, 2);
    for (const s of bank) { const p = onFoot(s.x, s.z, Math.atan2(B.tarn.z - s.z, B.tarn.x - s.x), 3); addNode('herb', p.x, p.z); }

    // ── creatures by stretch, and on the ledges ─────────────────────
    const stretch = (lo, hi) => main.filter((s) => s.climb >= lo && s.climb < hi);
    const pickSpots = (list, n) => { const a = [...list], out = []; while (a.length && out.length < n) out.push(a.splice(rng.int(0, a.length - 1), 1)[0]); return out; };
    for (const s of pickSpots(stretch(0, 0.2), 4)) addSpawn(rng.chance(0.6) ? 'ashwolf' : 'carrion_crow', s.x, s.z, lvlAt(s.x, s.z), rng.int(1, 2));
    for (const s of pickSpots(stretch(0.2, 0.45), 5)) addSpawn(rng.chance(0.55) ? 'crag_goat' : 'frostling', s.x, s.z, lvlAt(s.x, s.z), rng.int(2, 3));
    for (const s of pickSpots(stretch(0.45, 0.7), 6)) { const t = rng.chance(0.5) ? 'frost_wolf' : rng.chance(0.6) ? 'frostling' : 'crag_goat'; addSpawn(t, s.x, s.z, lvlAt(s.x, s.z), t === 'frost_wolf' ? rng.int(3, 4) : 2); }
    for (const s of pickSpots(stretch(0.7, 1.01).filter((x) => !x.spur), 4)) addSpawn(rng.chance(0.5) ? 'frost_wolf' : 'frostling', s.x, s.z, lvlAt(s.x, s.z), rng.int(2, 3));
    const spur = main.filter((s) => s.s > 0 && passAt(s.x, s.z)?.spur);
    for (const s of pickSpots(spur, 2)) addSpawn('frost_wolf', s.x, s.z, lvlAt(s.x, s.z), rng.int(2, 3));
    addSpawn('cairn_troll', cf.x, cf.z, 12, 1);
    addSpawn('frostling', ic.x, ic.z, lvlAt(ic.x, ic.z, 1), 3);
    const torAdds = onFoot(tor.x, tor.z, rng.range(0, 6.28), tor.r * 0.5);
    addSpawn('frostling', torAdds.x, torAdds.z, 16, 2);
    addSpawn('frost_wolf', ey.x, ey.z, lvlAt(ey.x, ey.z, 1), 3);
    const den = onFoot(ey.x, ey.z, rng.range(0, 6.28), ey.r * 0.5);
    addSpawn('frost_wolf', den.x, den.z, 16, 1, { named: 'Old Greymuzzle', hpMul: 1.4, once: false });
    kit.places.den = den;

    // ── nodes: wood and stone low down, frostwort above the snow, sky-iron on the Tor ──
    const nodeAt = (s, k) => { const p = onFoot(s.x, s.z, rng.range(0, 6.28), 2.6); addNode(k, p.x, p.z); };
    for (const s of pickSpots(stretch(0, 0.2), 6)) nodeAt(s, 'timber');
    for (const s of pickSpots(stretch(0, 0.2), 4)) nodeAt(s, 'stone');
    for (const s of pickSpots(stretch(0.2, 0.45), 6)) nodeAt(s, 'stone');
    for (const s of pickSpots(stretch(0.2, 0.45), 2)) nodeAt(s, 'ore');
    for (const s of pickSpots(stretch(0.45, 0.7), 3)) nodeAt(s, 'herb');
    for (const s of pickSpots(stretch(0.45, 0.7), 6)) nodeAt(s, 'frostwort');
    for (const s of pickSpots(stretch(0.7, 1.01), 4)) nodeAt(s, 'frostwort');
    for (const s of pickSpots(spur, 2)) nodeAt(s, 'frostwort');
    for (const s of pickSpots(onLedge('cairnfield'), 3)) nodeAt(s, 'ore');
    for (const s of pickSpots(onLedge('icefall'), 4)) nodeAt(s, 'frostwort');
    for (let i = 0; i < 3; i++) { const p = onFoot(tor.x, tor.z, rng.range(0, 6.28), tor.r * 0.7); addNode('skyiron', p.x, p.z); }
    for (const s of pickSpots(onLedge('shieling'), 2)) nodeAt(s, 'timber');
    for (const s of pickSpots(onLedge('shieling'), 2)) nodeAt(s, 'stone');

    // ── places to find ──────────────────────────────────────────────
    const short = P.name.replace(' Pass', '');
    const found = [
      ...Object.entries(PLACE_NAMES).map(([k, n]) => ({ at: N[k], name: n.replace('{p}', short), k: 'menhir' })),
      { at: N.tor, name: kit.keeper.seat, k: 'menhir' },
      { at: B.tarn, name: B.feature === 'waterfall' ? "the Hag's Fall" : 'the Gallow Pool', k: 'crystal' },
    ];
    for (const f of found) { const q = settle(f.at.x, f.at.z, 3); landmarks.push({ id: landmarks.length, x: r1(q.x), z: r1(q.z), name: f.name.charAt(0).toUpperCase() + f.name.slice(1), k: f.k, pass: P.id }); }
  }
  world.passKit = kits;
}
