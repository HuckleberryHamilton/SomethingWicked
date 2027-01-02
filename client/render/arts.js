// @ts-check
// rev18: what the wider library looks like when it goes off. The rules live in
// shared/sim/arts.js; here is only what is seen: the flash of a cast
// (artFx), what it leaves on the ground (artGround, artGroundGlow) and the
// signs over a sleeper or a frightened thing (artSigns).
import { trs, mat4 } from './mat.js';
import { hex } from './geo.js';
import { F } from '../../shared/protocol.js';

const VIOLET = hex('#a77dff'), GREEN = hex('#a6d64a'), GOLD = hex('#ffd36a'), EMBER = hex('#ff8a3c'), BLOOD = hex('#d02a3c'),
  WHITE = [1, 1, 1], STEEL = hex('#d5deee'), SMOKE = [0.62, 0.58, 0.55], INK = [0.16, 0.12, 0.2], LEECH = hex('#7dffb0'), ROSE = hex('#ff9ac8'), RED = hex('#ff5548');

/** The ground effects that have a thing standing in them: kind → its mesh. */
const TAU = Math.PI * 2;
/** Zone looks the scene's own table (ZONE_LOOK) reads for the ordinary disc and ring. */
export const ART_ZONES = {
  witching: { disc: [0.24, 0.12, 0.42, 1], ring: [0.72, 0.52, 1, 1], p: [0.72, 0.52, 1], rate: 0.35, up: true },
  keg: { disc: [1, 0.3, 0.12, 1], ring: [1, 0.45, 0.2, 1], p: [1, 0.75, 0.35], rate: 0 },
  hellmouth: { disc: [0.1, 0.02, 0.12, 1], ring: [1, 0.35, 0.25, 1], p: [1, 0.4, 0.2], rate: 0.7, up: true, dark: 0.75 },
  standard: { disc: [1, 0.85, 0.5, 1], ring: [1, 0.85, 0.5, 1], p: [1, 0.9, 0.6], rate: 0.25, up: true },
  ordeal: { disc: [1, 0.4, 0.12, 1], ring: [1, 0.55, 0.2, 1], p: [1, 0.6, 0.25], rate: 0.5, up: true },
};

/**
 * Show one of the new events. Returns false when it is not one of ours.
 * @param {any} s the Scene @param {any} ev @param {number} y ground height at the event
 */
export function artFx(s, ev, y) {
  const T = s.time, x = ev.x, z = ev.z;
  const ring = (r, life, col, delay = 0) => s.fx.push({ k: 'ring', x, z, r, t0: T + delay, life, col });
  const pillar = (r, life, col) => s.fx.push({ k: 'pillar', x, z, r, t0: T, life, col });
  /** motes thrown out along a circle, each turning the same way */
  const wheel = (n, r, col, turn, out, life, star = false, h = 0.6) => {
    for (let i = 0; i < n && s.particles.length < 1800; i++) {
      const a = (i / n) * TAU, c = Math.cos(a), k = Math.sin(a);
      s.particles.push({ x: x + c * r, y: y + h + Math.random() * 0.5, z: z + k * r, vx: c * out - k * turn, vy: 0.6, vz: k * out + c * turn, life, t: life, col, size: 0.3 + Math.random() * 0.25, g: 0, star });
    }
  };
  /** a streak that rises: notes, souls, sparks going up */
  const rise = (n, r, col, life, star = true, speed = 1.4) => {
    for (let i = 0; i < n && s.particles.length < 1800; i++) {
      const a = Math.random() * TAU, d = Math.random() * r;
      s.particles.push({ x: x + Math.cos(a) * d, y: y + 0.2 + Math.random() * 0.8, z: z + Math.sin(a) * d, vx: 0, vy: speed * (0.6 + Math.random() * 0.8), vz: 0, life, t: life, col, size: 0.3 + Math.random() * 0.25, g: 0, star });
    }
  };
  switch (ev.k) {
    // ── witches ──
    case 'widdershins': ring(ev.r, 0.45, VIOLET); wheel(40, 0.7, [0.7, 0.55, 1], -9, 7, 0.6); wheel(20, 1.4, [0.85, 0.95, 0.6], -7, 5, 0.7, true); break;
    case 'crows': {
      // a flight of them from one to the next, and feathers where they strike
      // (real birds: particles only ever add light, so crows made of dark ones
      // could not be seen). Each leg sets off as the one before it lands.
      s.fx.push({ k: 'flock', x, z, x2: ev.x2, z2: ev.z2, t0: T + (ev.n || 0) * FLOCK_LEG, life: 0.42, struck: false });
      break;
    }
    case 'evileye': ring(ev.r, 0.7, GREEN); s.fx.push({ k: 'eye', x, z, id: ev.id, t0: T, life: 0.9, col: GREEN }); wheel(24, 1, [0.65, 0.84, 0.29], 0, 8, 0.6, true, 1.4); break;
    case 'poppet': s.burst(x, y + 1.8, z, 14, [0.8, 0.7, 0.5], 2, 0.8, 0.3, 2); s.burst(x, y + 1.6, z, 6, ROSE, 3, 0.5, 0.2, 0, true); break;
    case 'poppetpop': ring(1.5, 0.45, ROSE); s.burst(x, y + 1.2, z, 22, [0.85, 0.75, 0.55], 6, 0.7, 0.4); s.burst(x, y + 1.2, z, 14, BLOOD, 5, 0.6, 0.3, 4); break;
    case 'witching': ring(ev.r, 0.9, VIOLET); wheel(24, ev.r * 0.9, [0.8, 0.65, 1], -3, -2, 0.9, true, 0.2); break;
    case 'leechcraft': pillar(0.7, 0.9, LEECH); s.burst(x, y + 1, z, 18, [0.5, 1, 0.7], 3, 0.8, 0.5, -2); s.burst(x, y + 0.9, z, 8, BLOOD, 2.5, 0.6, 0.4); break;
    case 'hellburst':
      ring(ev.r, 0.5, EMBER); pillar(1.4, 0.8, RED);
      s.burst(x, y + 0.6, z, 60, [1, 0.4, 0.15], 11, 0.9, ev.r * 0.6); s.burst(x, y + 0.8, z, 30, INK, 6, 1.1, ev.r * 0.5, -1);
      s.shake = Math.max(s.shake, 0.4); break;
    case 'sineater': ring(ev.r, 0.8, VIOLET); wheel(36, ev.r, [0.35, 0.2, 0.5], 1.5, -7, 0.7); pillar(0.9, 0.9, VIOLET); break;
    case 'absolved': pillar(0.9, 0.8, WHITE); s.burst(x, y + 1.4, z, 20, [0.9, 0.85, 1], 3, 0.9, 0.4, -3, true); break;
    case 'lullaby': ring(ev.r, 1.3, ROSE); ring(ev.r * 0.6, 1.0, [0.6, 0.85, 1], 0.15); wheel(26, 1, [1, 0.75, 0.95], 2.5, 5, 1.3, true, 1.3); break;
    // ── hunters ──
    case 'blunderbuss': {
      // a mouthful of shot and smoke, all of it going one way
      for (let i = 0; i < 46 && s.particles.length < 1800; i++) {
        const a = Math.atan2(ev.dx, ev.dz) + (Math.random() - 0.5) * 1.05, sp = 9 + Math.random() * 16, hot = i % 2;
        const life = hot ? 0.28 + Math.random() * 0.12 : 0.6 + Math.random() * 0.5;
        const v = hot ? sp : sp * 0.35;
        s.particles.push({ x: x + ev.dx * 0.8, y: y + 1.05, z: z + ev.dz * 0.8, vx: Math.sin(a) * v, vy: (Math.random() - 0.3) * 1.6, vz: Math.cos(a) * v, life, t: life, col: hot ? [1, 0.75, 0.35] : SMOKE, size: hot ? 0.35 : 0.7, g: hot ? 2 : -0.8, star: !!hot && i % 4 === 1 });
      }
      s.shake = Math.max(s.shake, 0.18); break;
    }
    case 'kegburst':
      ring(ev.r, 0.45, EMBER); pillar(1.3, 0.5, GOLD);
      s.burst(x, y + 0.7, z, 50, [1, 0.6, 0.2], 12, 0.7, 0.8); s.burst(x, y + 0.7, z, 26, SMOKE, 6, 1.4, 1.4, -1.5); s.burst(x, y + 0.9, z, 12, [0.6, 0.42, 0.26], 9, 0.9, 0.5, 12);
      s.shake = Math.max(s.shake, 0.4); break;
    case 'coldiron': ring(1.6, 0.5, STEEL); wheel(18, 0.8, [0.85, 0.9, 1], 0, -0.6, 0.6, true, 0.8); s.burst(x, y + 1, z, 10, STEEL, 3, 0.5, 0.4, 3); break;
    case 'parry': s.burst(x, y + 1.2, z, 12, [1, 0.95, 0.8], 7, 0.3, 0.25, 3, true); s.burst(x, y + 1.2, z, 6, EMBER, 5, 0.4, 0.2); break;
    case 'quickdraw': ring(1.4, 0.35, GOLD); wheel(16, 0.6, GOLD, 5, 2, 0.45, true, 0.9); break;
    case 'bell': ring(ev.r, 0.9, GOLD); ring(ev.r * 0.7, 0.9, WHITE, 0.18); ring(ev.r * 0.4, 0.9, GOLD, 0.36); rise(18, ev.r * 0.5, [1, 0.92, 0.6], 1.2); break;
    case 'bloodletting':
      ring(ev.r, 0.4, BLOOD); s.fx.push({ k: 'sweep', x, z, r: ev.r, t0: T, life: 0.32, col: [1, 0.35, 0.3] });
      wheel(30, 1.2, BLOOD, 8, 6, 0.55, false, 0.9); s.shake = Math.max(s.shake, 0.15); break;
    case 'standard': ring(ev.r, 0.8, GOLD); s.burst(x, y + 0.2, z, 20, [0.6, 0.5, 0.38], 4, 0.6, 0.4, 5); s.burst(x, y + 2.6, z, 14, GOLD, 4, 0.9, 0.5, -1, true); s.shake = Math.max(s.shake, 0.15); break;
    case 'ordeal': ring(ev.r, 0.7, EMBER); wheel(36, ev.r, [1, 0.55, 0.2], 0, -0.4, 0.8, false, 0.3); break;
    // ── what answers when it is called ──
    case 'white_hart': pillar(1.3, 1.2, WHITE); ring(2.4, 0.8, [0.9, 1, 0.85]); s.burst(x, y + 0.6, z, 34, [0.95, 1, 0.9], 3.5, 1.3, 1.1, -2, true); break;
    case 'peregrine': s.lineFx(x - 3, z - 3, x, z, y + 2.4, [0.85, 0.9, 1], 14); s.burst(x, y + 2, z, 12, [0.7, 0.75, 0.85], 3, 0.7, 0.4, 1); break;
    case 'spring_gun': ring(1.2, 0.5, STEEL); s.burst(x, y + 0.3, z, 14, [0.6, 0.45, 0.3], 3, 0.5, 0.4); s.burst(x, y + 1, z, 5, GOLD, 3, 0.4, 0.2, 2, true); break;
    default: return false;
  }
  return true;
}

/** How long after one leg of a Murder of Crows the next sets off (s). */
const FLOCK_LEG = 0.2;

/**
 * rev26: Crow Step and Smoke Step. For the whole flight the heir's body is
 * gone: a witch bursts into crows that fly to the landing and gather back into
 * her; a hunter goes up in smoke that rolls there and breaks open with them
 * inside. `on` is the moment the heir goes; false is the moment they stand again.
 * @param {any} s @param {any} v @param {number} y @param {'crow'|'smoke'} kind @param {boolean} on
 */
export function flightEdge(s, v, y, kind, on) {
  if (kind === 'crow') {
    s.fx.push({ k: on ? 'crowburst' : 'crowform', x: v.x, z: v.z, ry: v.flyRy ?? v.rot, t0: s.time, life: on ? 0.55 : 0.32 });
    s.burst(v.x, y + 1, v.z, on ? 16 : 10, [0.5, 0.3, 0.85], on ? 3.5 : 2.5, 0.5, 0.5, -1);
    s.burst(v.x, y + 1, v.z, 6, [0.1, 0.07, 0.14], 2.5, 0.7, 0.3, 2);
  } else {
    // a thick grey puff, with a few sparks of powder in it
    for (let i = 0; i < (on ? 26 : 20); i++) {
      const a = Math.random() * TAU, r = Math.random() * 0.6, sp = 1.2 + Math.random() * (on ? 2.2 : 1.6);
      s.particles.push({ x: v.x + Math.cos(a) * r, y: y + 0.3 + Math.random() * 1.3, z: v.z + Math.sin(a) * r, vx: Math.cos(a) * sp, vy: 0.4 + Math.random() * 0.8, vz: Math.sin(a) * sp, life: 0.9, t: 0.9, col: [0.7, 0.68, 0.66], size: 0.8 + Math.random() * 0.5, g: -0.3, a: 0.55, star: false });
    }
    s.burst(v.x, y + 1, v.z, 5, [1, 0.75, 0.4], 3, 0.25, 0.3, 0, true);
  }
}

/**
 * The heir in flight, drawn in the body's place: a tight flock of crows, or a
 * rolling knot of smoke. @param {any} s @param {Float32Array} m @param {any} v @param {number} y @param {'crow'|'smoke'} kind
 */
export function drawFlight(s, m, v, y, kind) {
  // which way it is going, from where it was last frame
  if (v.flyAt) { const dx = v.x - v.flyAt[0], dz = v.z - v.flyAt[1]; if (dx * dx + dz * dz > 1e-4) v.flyRy = Math.atan2(dx, dz); }
  v.flyAt = [v.x, v.z];
  const ry = v.flyRy ?? v.rot, fx = Math.sin(ry), fz = Math.cos(ry);
  if (kind === 'crow') {
    for (let i = 0; i < 11; i++) {
      // strung out along the way it flies, weaving
      const along = (i / 10 - 0.5) * 1.3, q = s.time * 9 + i * 2.3, side = Math.sin(q) * (0.25 + (i % 3) * 0.12);
      const x = v.x + fx * along + fz * side, z = v.z + fz * along - fx * side;
      crow(s, m, x, y + 0.6 + (i % 4) * 0.28 + Math.cos(q) * 0.12, z, ry + Math.sin(q) * 0.3, 0.46, s.time * 34 + i * 1.7, 1);
    }
    if (Math.random() < 0.6) s.burst(v.x, y + 1, v.z, 1, [0.5, 0.3, 0.85], 0.6, 0.35, 0.6, 1);
  } else {
    for (let i = 0; i < 4; i++) {
      s.particles.push({ x: v.x + (Math.random() - 0.5) * 0.7, y: y + 0.4 + Math.random() * 1.1, z: v.z + (Math.random() - 0.5) * 0.7, vx: -fx * 0.6 + (Math.random() - 0.5), vy: 0.3 + Math.random() * 0.4, vz: -fz * 0.6 + (Math.random() - 0.5), life: 0.7, t: 0.7, col: [0.62, 0.6, 0.58], size: 0.75 + Math.random() * 0.4, g: -0.2, a: 0.6, star: false });
    }
    if (Math.random() < 0.3) s.burst(v.x, y + 1, v.z, 1, [1, 0.7, 0.35], 1, 0.2, 0.4, 0, true);
  }
}

/** One crow on the wing; `beat` is where its wings are. */
function crow(s, m, x, y, z, ry, size, beat, alpha) {
  const up = Math.sin(beat);
  trs(m, x, y, z, ry, size * (1 - 0.18 * Math.abs(up)), size * (1 + 0.5 * up), size, 0.1, up * 0.25);
  s.r.draw(s.meshes.carrion_crow, m, CROW_TINT, alpha);
}
/** a little violet in the black, so they read against dark ground */
const CROW_TINT = [0.36, 0.24, 0.6, 0.3];

const WM = mat4();
/** The solid things an ability leaves standing. @param {any} s @param {Float32Array} m */
export function artGround(s, m, v) {
  const y = s.world.heightAt(v.x, v.z), T = s.time, M = s.meshes;
  if (v.extra === 'keg') {
    // it shudders harder the longer the fuse has burned
    v.setAt ??= T;
    const k = Math.min(1, (T - v.setAt) / 1.1), q = 1 + Math.sin(T * 38) * 0.05 * k;
    trs(m, v.x, y, v.z, 0.4, q, 2 - q, q);
    s.r.draw(M.keg, m, k > 0.75 ? [1, 0.6, 0.3, 0.35] : null);
    if (Math.random() < 0.8) s.burst(v.x, y + 0.9, v.z, 1, [1, 0.85, 0.45], 2.2, 0.3, 0.05, 2, true);
  } else if (v.extra === 'standard') {
    v.setAt ??= T;
    // planted, it turns its face to whoever is looking
    trs(m, v.x, y - Math.max(0, 1 - (T - v.setAt) * 5) * 1.2, v.z, s.yaw + Math.PI - 0.35, 1);
    s.r.draw(M.banner, m);
  } else if (v.extra === 'ordeal') {
    const r = v.hp || 3, n = Math.round(r * 3.2);
    trs(m, v.x, y, v.z, 0, 1);
    for (let i = 0; i < n; i++) {
      const a = (i / n) * TAU, x = v.x + Math.sin(a) * r, z = v.z + Math.cos(a) * r;
      trs(WM, x, s.world.heightAt(x, z), z, a + Math.PI, 0.8);
      s.r.draw(M.brand, WM);
    }
  } else if (v.extra === 'hellmouth') {
    trs(m, v.x, y, v.z, 0, v.hp || 3, 3, v.hp || 3);
    s.r.draw(M.maw, m);
  }
}

/** The see-through part: a clock on the ground whose hand runs backwards. */
export function artGroundGlow(s, m, v) {
  if (v.extra !== 'witching') return;
  const y = s.world.heightAt(v.x, v.z) + 0.16, r = v.hp || 3, T = s.time;
  trs(m, v.x, y, v.z, 0, r); s.r.draw(s.meshes.clock, m, null, 0.8, 0);
  trs(m, v.x, y + 0.02, v.z, T * 2.4, r); s.r.draw(s.meshes.hand, m, null, 0.95, 0);
  trs(m, v.x, y + 0.02, v.z, T * 0.2, r * 0.6); s.r.draw(s.meshes.hand, m, null, 0.95, 0);
}

/** Timed shapes of ours in the scene's fx list. Returns false when the kind is not ours. */
export function drawArtFx(s, m, f, a) {
  if (f.k === 'flock') {
    const dx = f.x2 - f.x, dz = f.z2 - f.z, d = Math.hypot(dx, dz) || 1, ry = Math.atan2(dx, dz);
    const y0 = s.world.heightAt(f.x, f.z), y2 = s.world.heightAt(f.x2, f.z2);
    for (let i = 0; i < 6; i++) {
      // strung out in a loose flock, closing in on the foe, then up and away past it
      const t = a * 1.55 - i * 0.07;
      if (t < 0) continue;
      const o = ((i * 0.618) % 1 - 0.5) * 2.2 * (1 - 0.6 * Math.min(1, t)), past = Math.max(0, t - 1);
      const x = f.x + dx * t - (dz / d) * o, z = f.z + dz * t + (dx / d) * o;
      const y = y0 + (y2 - y0) * Math.min(1, t) + 0.5 + Math.sin(Math.min(1, t) * Math.PI) * 0.8 + past * 3 + (i % 3) * 0.2;
      crow(s, m, x, y, z, ry, 0.5, s.time * 30 + i * 2, 1 - past * 1.6);
      if (Math.random() < 0.3) s.burst(x, y + 0.7, z, 1, [0.5, 0.3, 0.85], 0.6, 0.35, 0.1, 1);
    }
    if (!f.struck && a > 0.6) {
      f.struck = true;
      s.burst(f.x2, y2 + 1.2, f.z2, 14, [0.5, 0.3, 0.85], 5, 0.6, 0.4, 2);
      s.burst(f.x2, y2 + 1.2, f.z2, 6, [0.7, 0.5, 1], 4, 0.4, 0.3, 0, true);
    }
    return true;
  }
  if (f.k === 'crowburst') {
    // the heir flies apart: crows burst out and up from where it stood, and thin away
    const y = s.world.heightAt(f.x, f.z);
    for (let i = 0; i < 9; i++) {
      const q = f.ry + (i / 9) * TAU, r = 0.3 + a * (1.4 + (i % 3) * 0.5);
      crow(s, m, f.x + Math.sin(q) * r, y + 0.8 + (i % 4) * 0.3 + a * 1.6, f.z + Math.cos(q) * r, q, 0.44, s.time * 32 + i * 1.7, Math.min(1, (1 - a) * 2));
    }
    return true;
  }
  if (f.k === 'crowform') {
    // and gathers again: crows spiral in from all round and close up into the heir
    const x = f.x, z = f.z, y = s.world.heightAt(x, z);
    const e = a * a;
    for (let i = 0; i < 11; i++) {
      const q = f.ry + (i / 11) * TAU + a * 2.5, r = (1 - e) * (1.5 + (i % 3) * 0.35);
      crow(s, m, x + Math.sin(q) * r, y + 1 + ((i % 4) * 0.3 - 0.45) * (1 - e), z + Math.cos(q) * r, q + Math.PI / 2, 0.44 * (1 - 0.5 * e), s.time * 34 + i * 1.7, 1 - e * 0.8);
    }
    return true;
  }
  if (f.k === 'eye') {
    // it opens over the caster, looks, and shuts
    const v = s.views.get(f.id), x = v ? v.x : f.x, z = v ? v.z : f.z, y = s.world.heightAt(x, z) + 2.9, o = Math.sin(Math.min(1, a * 1.15) * Math.PI);
    trs(m, x, y, z, 0, 0.75, 0.42 * o, 0.3); s.r.draw(s.meshes.orb, m, [0.95, 0.97, 0.85, 1], 0.85 * o, 0);
    trs(m, x, y, z + 0.18, 0, 0.3, 0.32 * o, 0.2); s.r.draw(s.meshes.orb, m, [f.col[0], f.col[1], f.col[2], 1], o, 0);
    trs(m, x, y, z + 0.32, 0, 0.1, 0.28 * o, 0.1); s.r.draw(s.meshes.orb, m, [0.04, 0.02, 0.06, 1], o, 0);
    return true;
  }
  if (f.k === 'sweep') {
    // a blade's path all the way round
    const y = s.world.heightAt(f.x, f.z) + 1;
    for (let i = 0; i < 2; i++) { trs(m, f.x, y, f.z, -a * 7 + i * Math.PI, f.r * (0.6 + 0.4 * a), 1, f.r * (0.6 + 0.4 * a)); s.r.draw(s.meshes.arc_hunter, m, [f.col[0], f.col[1], f.col[2], 0.7], (1 - a) * 0.9, 0); }
    return true;
  }
  return false;
}

/** Over a sleeper, a slow breath of motes; over a frightened thing, sparks that jump. */
export function artSigns(s, v, y, top) {
  if (v.flags & F.ASLEEP && Math.random() < 0.07) {
    s.particles.push({ x: v.x + 0.2, y: y + top, z: v.z, vx: 0.5, vy: 0.8, vz: -0.2, life: 1.5, t: 1.5, col: [0.8, 0.88, 1], size: 0.45, g: 0, star: true });
  }
  if (v.flags & F.AFRAID && Math.random() < 0.22) s.burst(v.x, y + top, v.z, 1, [0.75, 0.95, 0.35], 2.5, 0.4, 0.3, 3, true);
}
