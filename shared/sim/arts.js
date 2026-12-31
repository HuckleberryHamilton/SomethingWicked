// @ts-check
// rev18: the wider library. Five new abilities a side (levels 5, 6, 9, 11 and
// 20) and one special for each calling (level 16). combat.js hands cast() any
// kind it does not know to castArt(); the pieces that act over time or answer
// a blow (a poppet, a Sin-Eater's debt, sleep, Cold Iron) are here too, so
// each ability can be read in one place.
import { DT } from '../constants.js';
import { MONSTERS } from '../data/monsters.js';
import { hostile, outgoing, damage, heal, beguile, foesIn, addBleed, slow, face, summon } from './combat.js';

const dist = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
/** The great ones: a boss, or a keeper in its own hall. They are not thrown about, sung to or scared. */
const great = (e) => e.t === 'b' || !!e.boss || !!e.keeper;

/**
 * Move something a little way in small steps, so walls and wards still hold
 * it. Positive `m` is away from (x, z), negative toward it.
 */
export function shift(sim, e, x, z, m) {
  if (!e || e.dead || great(e) || MONSTERS[e.type]?.still) return;
  let left = Math.abs(m) * (e.elite ? 0.5 : 1);
  while (left > 0.01) {
    const s = Math.min(0.4, left);
    left -= s;
    const dx = e.x - x, dz = e.z - z, d = Math.hypot(dx, dz);
    if (m < 0 && d < 0.5) return;
    const ux = d > 0.01 ? dx / d : 1, uz = d > 0.01 ? dz / d : 0;
    const ox = e.x, oz = e.z, k = m > 0 ? s : -Math.min(s, d);
    e.x += ux * k; e.z += uz * k;
    if (e.t === 'p') sim.clampPlayer(e, ox, oz); else sim.unblock(e, ox, oz);
    if (Math.abs(e.x - ox) + Math.abs(e.z - oz) < 0.02) return;
  }
}

/** Something to settle later: a poppet's stitches, a Sin-Eater's debt. */
const later = (sim, o) => (sim.pending ||= []).push(o);

/** One ground effect of a kind for each heir: a new one takes the old one's place. */
function zone(sim, p, k, x, z, r, secs, extra) {
  for (const old of [...sim.zones]) if (old.owner === p && old.k === k) { sim.zones.delete(old); sim.ents.delete(old.id); }
  const zn = { id: sim.id(), t: 'zone', k, x, z, r, owner: p, until: sim.time + secs, next: sim.time + 0.2, mult: 0, inst: p.inst || null, ...extra };
  sim.ents.set(zn.id, zn);
  sim.zones.add(zn);
  return zn;
}

const strike = (sim, p, e, mult) => {
  const o = outgoing(sim, p, e, p.power * mult, true);
  return damage(sim, p, e, o.amt, { crit: o.crit });
};

/**
 * Cast one of the kinds below. Returns true when it went off (and should
 * cost its AP and cooldown), false when there was nothing to use it on.
 * @param {any} sim @param {any} p @param {any} ab
 * @param {{ aim: (range:number)=>any, aff: number, wide: number, longer: number }} o
 */
export function castArt(sim, p, ab, { aim, aff, wide, longer }) {
  const t = sim.time;
  const none = (msg = 'No target in range') => { sim.toast(p, msg, 'warn'); return false; };
  switch (ab.kind) {
    // ── witches ──
    case 'shove': {
      // Widdershins: foes round you are flung back, and come on again slowly
      const r = ab.r * wide;
      for (const e of foesIn(sim, p, p.x, p.z, r)) {
        strike(sim, p, e, ab.mult);
        if (e.dead) continue;
        shift(sim, e, p.x, p.z, ab.push);
        slow(sim, e, ab.slow, ab.slowT);
      }
      sim.emit({ e: 'fx', k: 'widdershins', id: p.id, x: p.x, z: p.z, r });
      return true;
    }
    case 'chain': {
      // Murder of Crows: from foe to foe, a little weaker each time
      let at = aim(ab.range);
      if (!at) return none();
      face(sim, p, at);
      const hit = new Set();
      let fx = p, k = 1;
      for (let i = 0; i < ab.n && at; i++) {
        hit.add(at);
        sim.emit({ e: 'fx', k: 'crows', x: fx.x, z: fx.z, x2: at.x, z2: at.z, n: i });
        const from = { x: at.x, z: at.z };
        strike(sim, p, at, ab.mult * k);
        k *= ab.fall;
        fx = from;
        at = foesIn(sim, p, from.x, from.z, ab.hop * wide).filter((e) => !hit.has(e)).sort((a, b) => dist(from, a) - dist(from, b))[0];
      }
      return true;
    }
    case 'fear': {
      const r = ab.r * wide;
      const foes = foesIn(sim, p, p.x, p.z, r).filter((e) => !great(e));
      if (!foes.length) return none('No foe close enough to see it');
      for (const e of foes) {
        if (e.t === 'p') { beguile(sim, e, 1.2); slow(sim, e, 0.6, ab.dur); continue; }
        e.fearUntil = t + ab.dur * (e.elite ? 0.5 : 1);
        e.fearX = p.x; e.fearZ = p.z;
        e.wind = 0; e.rootT = 0;
      }
      sim.emit({ e: 'fx', k: 'evileye', id: p.id, x: p.x, z: p.z, r });
      return true;
    }
    case 'poppet': {
      const tgt = aim(ab.range);
      if (!tgt || tgt.t === 'b') return none();
      tgt.poppet = { by: p.id, until: t + ab.dur, sum: 0 };
      later(sim, { k: 'poppet', at: t + ab.dur, p, tgt, doll: tgt.poppet, share: ab.share * aff, cap: ab.cap, x: tgt.x, z: tgt.z });
      sim.emit({ e: 'fx', k: 'poppet', id: tgt.id, x: tgt.x, z: tgt.z });
      face(sim, p, tgt);
      return true;
    }
    case 'witching': {
      const tgt = aim(ab.range);
      if (!tgt) return none();
      zone(sim, p, 'witching', tgt.x, tgt.z, ab.r * wide, ab.dur, { mult: ab.mult, slow: ab.slow });
      sim.emit({ e: 'fx', k: 'witching', x: tgt.x, z: tgt.z, r: ab.r * wide });
      face(sim, p, tgt);
      return true;
    }
    // ── hunters ──
    case 'cone': {
      // Blunderbuss: everything in front of you, hardest up close
      const tgt = aim(ab.len);
      if (tgt) face(sim, p, tgt);
      const dx = Math.sin(p.rot), dz = Math.cos(p.rot), c = Math.cos(ab.half);
      for (const e of foesIn(sim, p, p.x, p.z, ab.len)) {
        const vx = e.x - p.x, vz = e.z - p.z, d = Math.hypot(vx, vz);
        // something right on top of you is in the way of the barrel whichever way it stands
        if (d > 1.4 && (vx * dx + vz * dz) / d < c) continue;
        const near = Math.max(0, Math.min(1, (d - 2.5) / (ab.len - 2.5)));
        strike(sim, p, e, ab.mult * (1 - 0.5 * near));
        if (!e.dead) shift(sim, e, p.x, p.z, ab.push * (1 - 0.5 * near));
      }
      sim.emit({ e: 'fx', k: 'blunderbuss', x: p.x, z: p.z, dx, dz, r: ab.len });
      return true;
    }
    case 'keg': {
      const tgt = aim(ab.range);
      if (!tgt) return none();
      zone(sim, p, 'keg', tgt.x, tgt.z, ab.r, ab.fuse, { boom: ab.mult });
      face(sim, p, tgt);
      return true;
    }
    case 'parry':
      p.ironUntil = t + ab.dur;
      p.ironN = ab.n; p.ironDr = ab.dr; p.ironStun = ab.stun;
      sim.emit({ e: 'fx', k: 'coldiron', id: p.id, x: p.x, z: p.z });
      return true;
    case 'quickdraw':
      p.quickUntil = t + ab.dur;
      p.quickK = ab.haste; p.quickAp = ab.apGain;
      p.atkCd = Math.min(p.atkCd, 0.1);
      sim.emit({ e: 'fx', k: 'quickdraw', id: p.id, x: p.x, z: p.z });
      return true;
    // ── the callings' specials, level 16 ──
    case 'leechcraft':
      for (const m of sim.partyMembers(p)) {
        if (m.dead || dist(m, p) > ab.r) continue;
        m.drinkUntil = t + ab.dur; m.drinkK = ab.leech * aff;
        sim.emit({ e: 'fx', k: 'leechcraft', id: m.id, x: m.x, z: m.z });
      }
      return true;
    case 'bell': {
      for (const m of sim.partyMembers(p)) {
        if (m.dead || dist(m, p) > ab.r) continue;
        m.shield = Math.max(m.shield, m.maxHp * ab.frac * aff);
        m.shieldT = ab.dur;
        m.dots = []; m.rootT = 0; m.beguileT = 0; m.slowUntil = 0;
        m.blessUntil = t + ab.dur;
        sim.emit({ e: 'fx', k: 'purify', id: m.id, x: m.x, z: m.z });
      }
      for (const e of foesIn(sim, p, p.x, p.z, ab.r)) if (e.t === 'm' && MONSTERS[e.type]?.family === 'undead') strike(sim, p, e, ab.mult);
      sim.emit({ e: 'fx', k: 'bell', id: p.id, x: p.x, z: p.z, r: ab.r });
      return true;
    }
    case 'hellmouth': {
      const tgt = aim(ab.range);
      if (!tgt) return none();
      zone(sim, p, 'hellmouth', tgt.x, tgt.z, ab.r * wide, ab.pull, { boom: ab.mult });
      face(sim, p, tgt);
      return true;
    }
    case 'bloodletting': {
      const foes = foesIn(sim, p, p.x, p.z, ab.r).filter((e) => e.t !== 'b');
      if (!foes.length) return none('No foe close enough');
      let drunk = 0;
      for (const e of foes) {
        const mine = (e.dots || []).filter((d) => d.src === p);
        const cut = e.bleedBy === p.id && e.bleedUntil > t;
        if (!cut) { strike(sim, p, e, ab.mult * 0.5); addBleed(sim, e, p.power * ab.bleed, 5, p); continue; }
        // what was still to bleed comes out at once, and the cut on top
        const rest = mine.reduce((n, d) => n + d.rate * Math.max(0, d.t), 0);
        e.dots = e.dots.filter((d) => d.src !== p);
        e.bleedUntil = 0;
        const o = outgoing(sim, p, e, p.power * ab.mult, true);
        damage(sim, p, e, o.amt, { crit: o.crit });
        if (rest > 0 && !e.dead) damage(sim, p, e, rest, { raw: true, dot: true });
        drunk++;
      }
      if (drunk) heal(sim, p, p.maxHp * ab.mend * Math.min(5, drunk));
      sim.emit({ e: 'fx', k: 'bloodletting', x: p.x, z: p.z, r: ab.r });
      return true;
    }
    case 'sineater':
      p.sinUntil = t + ab.dur; p.sinR = ab.r; p.sinK = ab.share; p.sinSum = 0;
      later(sim, { k: 'sins', at: t + ab.dur, p, back: ab.back * aff, cap: ab.cap });
      sim.emit({ e: 'fx', k: 'sineater', id: p.id, x: p.x, z: p.z, r: ab.r });
      return true;
    case 'standard':
      zone(sim, p, 'standard', p.x, p.z, ab.r, ab.dur, { dr: ab.dr, dmg: ab.dmg });
      sim.emit({ e: 'fx', k: 'standard', x: p.x, z: p.z, r: ab.r });
      return true;
    case 'lullaby': {
      const foes = foesIn(sim, p, p.x, p.z, ab.r).filter((e) => !great(e) && !MONSTERS[e.type]?.still);
      if (!foes.length) return none('No one close enough to hear it');
      for (const e of foes) {
        if (e.t === 'p') { beguile(sim, e, 1.8); continue; }
        e.sleepUntil = t + ab.dur * (e.elite ? 0.5 : 1);
        e.sleepK = ab.wake;
        e.wind = 0; e.fearUntil = 0;
      }
      sim.emit({ e: 'fx', k: 'lullaby', id: p.id, x: p.x, z: p.z, r: ab.r });
      return true;
    }
    case 'ordeal': {
      const tgt = aim(ab.range);
      if (!tgt) return none();
      zone(sim, p, 'ordeal', tgt.x, tgt.z, ab.r, ab.dur, { mult: ab.mult, ring: true });
      sim.emit({ e: 'fx', k: 'ordeal', x: tgt.x, z: tgt.z, r: ab.r });
      face(sim, p, tgt);
      return true;
    }
    case 'conjure': {
      // the White Hart, the Peregrine and the Spring Gun: one at a time each
      for (const m of [...sim.monsters]) if (m.type === ab.pet && m.ally?.ownerId === p.id && !m.dead) m.ally.until = 0.001;
      const tgt = aim(ab.range || 9);
      const a = ab.pet === 'spring_gun' ? p.rot : p.rot + 2.4;
      const m = summon(sim, p, ab.pet, p.x + Math.sin(a) * 1.3, p.z + Math.cos(a) * 1.3, ab.dur * longer);
      m.rot = p.rot;
      if (tgt && tgt.t !== 'b') m.target = tgt.id;
      sim.emit({ e: 'fx', k: ab.pet, id: m.id, x: m.x, z: m.z });
      return true;
    }
  }
  return false;
}

// ── things that act over time ───────────────────────────────────────

/** Every tick: what was promised falls due, and the ground that pulls or holds does so smoothly. */
export function tickArts(sim) {
  const t = sim.time;
  if (sim.pending?.length) {
    const due = [];
    sim.pending = sim.pending.filter((o) => {
      // a doll whose foe has fallen goes off early
      if (t >= o.at || (o.k === 'poppet' && (o.tgt.dead || !sim.ents.has(o.tgt.id)))) { due.push(o); return false; }
      if (o.k === 'poppet') { o.x = o.tgt.x; o.z = o.tgt.z; }
      return true;
    });
    for (const o of due) settle(sim, o);
  }
  for (const z of sim.zones) {
    if (z.k !== 'hellmouth' && !z.ring) continue;
    const owner = z.owner;
    if (!owner || owner.dead || t >= z.until) continue;
    for (const e of foesIn(sim, owner, z.x, z.z, z.r + (z.ring ? 1.2 : 0))) {
      if (great(e)) continue;
      if (z.k === 'hellmouth') { if (dist(e, z) > 0.7) shift(sim, e, z.x, z.z, -4.5 * DT); }
      // an heir can break out of the ring, slowly; a creature cannot
      else if (e.t === 'p') slow(sim, e, 0.5, 0.4);
      else {
        const d = dist(e, z), lim = z.r - (e.r || 0.5) * 0.5;
        if (d <= z.r) (z.held ||= new Set()).add(e.id);
        if (d > lim && z.held?.has(e.id)) shift(sim, e, z.x, z.z, -(d - lim) * (e.elite ? 2 : 1));
      }
    }
  }
}

function settle(sim, o) {
  const p = o.p;
  if (!p || p.dead) return;
  if (o.k === 'sins') {
    p.sinUntil = 0;
    const back = Math.min(p.maxHp * o.cap, (p.sinSum || 0) * o.back);
    p.sinSum = 0;
    if (back > 0) heal(sim, p, back);
    sim.emit({ e: 'fx', k: 'absolved', id: p.id, x: p.x, z: p.z });
    return;
  }
  const { tgt, doll } = o;
  // a newer doll on the same foe has taken this one's place
  if (!tgt.dead && tgt.poppet !== doll) return;
  if (tgt.poppet === doll) tgt.poppet = null;
  const amt = Math.min(p.power * o.cap, doll.sum * o.share);
  let at = tgt;
  if (tgt.dead) at = foesIn(sim, p, o.x, o.z, 7).filter((e) => e.t !== 'b').sort((a, b) => dist(o, a) - dist(o, b))[0];
  sim.emit({ e: 'fx', k: 'poppetpop', x: at ? at.x : o.x, z: at ? at.z : o.z });
  if (at && amt > 0 && hostile(sim, p, at)) damage(sim, p, at, amt, { raw: true, doll: true });
}

/** Twice a second, on whoever a zone reaches (called from tickZones for each foe in it). */
export function zoneFoe(sim, z, e) {
  // the Witching Hour: the clock runs slow, for blows as well as steps
  if (z.k === 'witching' && e.t === 'm' && !great(e)) e.atkCd += 0.22;
}
/** Twice a second, for the zone itself (kin who stand by a standard). */
export function zoneKin(sim, z) {
  if (z.k !== 'standard') return;
  for (const m of sim.near(z.x, z.z, z.r + 1)) {
    if (m.t !== 'p' || m.dead || m.faction !== z.owner.faction || (m.inst || null) !== (z.inst || null) || dist(m, z) > z.r) continue;
    m.standUntil = sim.time + 0.75; m.standDr = z.dr; m.standDmg = z.dmg;
  }
}
/** A zone's time is up: a keg or a hellmouth goes off. */
export function zoneEnd(sim, z) {
  if (!z.boom || !z.owner || z.owner.dead) return;
  for (const e of foesIn(sim, z.owner, z.x, z.z, z.r)) strike(sim, z.owner, e, z.boom);
  sim.emit({ e: 'fx', k: z.k === 'keg' ? 'kegburst' : 'hellburst', x: z.x, z: z.z, r: z.r });
}

// ── answers to a blow (called from damage()) ─────────────────────────

/** How much of a blow gets through to `tgt`, before shields. */
export function takenArt(sim, src, tgt, amt, o) {
  const t = sim.time;
  if (tgt.sleepUntil > t && !o.dot) {
    // woken rudely
    amt *= 1 + (tgt.sleepK || 0);
    tgt.sleepUntil = 0;
    tgt.atkCd = Math.max(tgt.atkCd || 0, 0.4);
  }
  if (tgt.t !== 'p') return amt;
  if (tgt.standUntil > t) amt *= 1 - (tgt.standDr || 0);
  if (tgt.ironUntil > t && tgt.ironN > 0 && src && src !== tgt && !o.dot && !o.thorns && !o.shared) {
    tgt.ironN--;
    if (tgt.ironN <= 0) tgt.ironUntil = 0;
    amt *= 1 - tgt.ironDr;
    if (src.t !== 'b') beguile(sim, src, tgt.ironStun);
    sim.emit({ e: 'fx', k: 'parry', id: tgt.id, x: tgt.x, z: tgt.z });
  }
  // a Sin-Eater close by takes part of it on themselves
  if (tgt.partyId && !o.shared && !o.thorns && !(tgt.sinUntil > t)) {
    for (const m of sim.partyMembers(tgt)) {
      if (m === tgt || m.dead || !(m.sinUntil > t) || dist(m, tgt) > m.sinR || (m.inst || null) !== (tgt.inst || null)) continue;
      const part = amt * m.sinK;
      amt -= part;
      damage(sim, src, m, part, { raw: true, dot: o.dot, shared: true });
      break;
    }
  }
  return amt;
}

/** After the health is gone: who keeps count of it. */
export function afterBlow(sim, src, byP, tgt, dealt, o) {
  const t = sim.time;
  if (tgt.t === 'p' && tgt.sinUntil > t) tgt.sinSum = (tgt.sinSum || 0) + dealt;
  if (tgt.poppet && tgt.poppet.until > t && byP && byP.id === tgt.poppet.by && !o.doll) tgt.poppet.sum += dealt;
  if (src && src.t === 'p' && src.drinkUntil > t && !o.thorns && !o.dot) heal(sim, src, dealt * (src.drinkK || 0));
}

/** An heir's timers that hold for every tick (from the player tick). */
export function tickHeir(sim, p) {
  // Bell, Book and Candle: nothing takes hold
  if (p.blessUntil > sim.time) { p.rootT = 0; p.beguileT = 0; p.slowUntil = 0; }
}

/** Everything of this file's that a death ends. */
export function clearArts(p) {
  p.ironUntil = 0; p.quickUntil = 0; p.drinkUntil = 0; p.blessUntil = 0; p.sinUntil = 0; p.sinSum = 0; p.standUntil = 0; p.poppet = null;
}

/** A creature that is asleep or running scared: true when it has had its turn. */
export function dazed(sim, m, d, moveToward) {
  const t = sim.time;
  if (m.sleepUntil > t) { m.moving = false; m.wind = 0; return true; }
  if (m.fearUntil > t) {
    const dx = m.x - m.fearX, dz = m.z - m.fearZ, k = Math.hypot(dx, dz) || 1;
    m.wind = 0;
    moveToward(sim, m, m.x + (dx / k) * 6, m.z + (dz / k) * 6, d.speed * 1.1);
    return true;
  }
  return false;
}

/** What a summoned helper does besides fight: the White Hart's blessing. Twice a second. */
export function petAura(sim, m, d, owner) {
  if (!d.aura || sim.time < (m.auraAt || 0)) return;
  m.auraAt = sim.time + 0.5;
  for (const e of sim.near(m.x, m.z, d.aura.r + 1)) {
    if (e.dead || dist(e, m) > d.aura.r) continue;
    if (e.t === 'p' && e.faction === owner.faction && (e.inst || null) === (m.inst || null) && (e === owner || (e.partyId && e.partyId === owner.partyId))) heal(sim, e, e.maxHp * d.aura.mend);
    else if (e.t === 'm' && e.ally?.ownerId === owner.id && e !== m) { e.hartUntil = sim.time + 0.8; e.hp = Math.min(e.maxHp, e.hp + e.maxHp * d.aura.mend * 2); }
  }
}

/** This heir's own timers for the snapshot: only those that are running, so a quiet heir costs nothing. */
export function artsView(sim, p) {
  /** @type {Record<string, number>} */
  const o = {};
  const left = (k, until) => { const s = Math.round(((until || 0) - sim.time) * 10) / 10; if (s > 0) o[k] = s; };
  left('ir', p.ironUntil); if (o.ir) o.irn = p.ironN;
  left('qk', p.quickUntil); left('lc', p.drinkUntil); left('bk', p.blessUntil); left('se', p.sinUntil);
  if (p.standUntil > sim.time) o.st = 1;
  return o;
}
