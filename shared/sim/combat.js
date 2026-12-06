// @ts-check
// Stats, targeting, autobattle, damage, abilities, projectiles and traps.
import { DT, SIGHT_RANGE } from '../constants.js';
import { gearStats, ITEMS } from '../data/items.js';
import { ABILITIES, ABILITY_BY_KEY, DODGE, baseStats, MOVE_SPEED, MELEE_RANGE, RANGED_RANGE, effectiveLoadout, cleanLoadout } from '../data/progression.js';

const dist = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);

/** The three abilities in an heir's arc right now. */
export function loadoutOf(p) {
  return effectiveLoadout(p.faction, p.house.loadout, p.level);
}

/**
 * Put an ability in a slot of the House loadout. If it already sits in another
 * slot the two trade places (and their cooldowns with them). Away from home
 * or camp, a newly slotted ability starts on full cooldown, so swapping is a
 * choice and not a way to dodge cooldowns.
 */
export function setLoadout(sim, p, slot, key) {
  const ab = ABILITY_BY_KEY[key];
  if (!(slot >= 0 && slot < 3) || !ab || !ABILITIES[p.faction].includes(ab)) return { ok: false, msg: 'Not an ability your kind knows' };
  if ((ab.lvl || 1) > p.level) return { ok: false, msg: `${ab.name} comes at level ${ab.lvl}` };
  const cur = loadoutOf(p).map((a) => a.key);
  if (cur[slot] === key) return { ok: true };
  const other = cur.indexOf(key);
  const next = cur.slice();
  if (other >= 0) {
    next[other] = cur[slot];
    next[slot] = key;
    const c = p.cds[slot]; p.cds[slot] = p.cds[other]; p.cds[other] = c;
  } else {
    next[slot] = key;
    const safe = p.rel === 0 || p.atCamp;
    p.cds[slot] = safe ? 0 : ab.cd / (1 + 0.12 * (p.boons.focus || 0));
  }
  p.house.loadout = cleanLoadout(p.faction, next);
  p.invDirty = true;
  return { ok: true, msg: `${ab.name} readied${other < 0 && p.cds[slot] > 0 ? ' (it needs a moment to attune)' : ''}` };
}

/** Recompute derived player stats from level, gear, boons, perks. */
export function recalc(sim, p) {
  const b = p.boons, perks = p.house.perks;
  const base = baseStats(p.level);
  let hp = base.hp, power = base.power, armor = base.armor, crit = 0.05;
  let kind = 'ranged', interval = 1.1, range = RANGED_RANGE;
  const w = p.equip.weapon;
  if (w) {
    const s = gearStats(w);
    power += s.pow;
    kind = ITEMS[w.k].kind;
    if (kind === 'melee') { interval = 0.85; range = MELEE_RANGE; }
  }
  for (const slot of ['armor', 'trinket']) {
    const it = p.equip[slot];
    if (!it) continue;
    const s = gearStats(it);
    armor += s.arm; hp += s.hp; crit += s.crit;
  }
  hp *= 1 + 0.12 * (b.vigor || 0);
  hp *= 1 + 0.06 * (perks.hardy || 0);
  if (p.wounded > 0) hp *= 0.8;
  power *= 1 + 0.1 * (b.fury || 0);
  crit += 0.06 * (b.keen || 0) + 0.03 * (perks.keen_eye || 0);
  if (kind === 'ranged') range += 1.5 * (b.marksman || 0);
  const ratio = p.maxHp > 1 ? p.hp / p.maxHp : 1;
  p.maxHp = Math.round(hp);
  p.hp = Math.max(1, Math.min(p.maxHp, ratio * p.maxHp));
  p.power = power;
  p.armor = armor;
  p.crit = Math.min(0.6, crit);
  p.kind = kind;
  p.range = range;
  p.atkInterval = interval / (1 + 0.12 * (b.haste || 0));
  p.speed = MOVE_SPEED * (1 + 0.07 * (b.swift || 0));
  p.invDirty = true;
}

/** Is `e` something `p` may hurt? */
export function hostile(sim, p, e) {
  if (!e || e.dead) return false;
  // lair monsters belong to the party that roused the lair
  if (e.t === 'm') return !e.owners || e.owners.has(p.houseId);
  if (e.t === 'p') return e.faction !== p.faction && sim.canPvp(p, e);
  if (e.t === 'b') return e.faction !== p.faction && e.vuln === p.faction && e.hp > 0;
  return false;
}

/**
 * Pick what to fight. Monsters engage on sight. Players are only engaged
 * automatically if they attacked you (or you are a bot set to hunt them).
 * A tap on an enemy makes it a manual target and overrides all of this.
 */
function pickTarget(sim, p) {
  const t = sim.time;
  let best = null, bestScore = Infinity;
  for (const e of sim.near(p.x, p.z, SIGHT_RANGE)) {
    if (e === p || e.dead) continue;
    let score;
    if (e.t === 'm') {
      if (e.owners && !e.owners.has(p.houseId)) continue;
      score = dist(p, e) - (e.target === p.id ? 3 : 0);
    } else if (e.t === 'p') {
      if (!hostile(sim, p, e)) continue;
      const provoked = p.aggressors[e.id] && t - p.aggressors[e.id] < 10;
      if (!provoked && !(p.bot && p.brain?.hunt)) continue;
      score = dist(p, e) - 4;
    } else continue;
    if (score < bestScore) { bestScore = score; best = e; }
  }
  for (const b of sim.bastions) {
    if (!hostile(sim, p, b)) continue;
    const d = dist(p, b) - b.r;
    if (d < SIGHT_RANGE && d + 2 < bestScore) { bestScore = d + 2; best = b; }
  }
  return best;
}

/** Decide target and approach. Runs before movement. */
export function autobattle(sim, p) {
  let tgt = p.target != null ? sim.getEnt(p.target) : null;
  const maxD = p.manual ? 18 : SIGHT_RANGE * 1.5;
  if (tgt && (!hostile(sim, p, tgt) || dist(p, tgt) - (tgt.r || 0) > maxD)) {
    p.target = null; p.manual = false; tgt = null;
  }
  const auto = p.autoOn && !p.idle;
  if (!tgt && auto) {
    tgt = pickTarget(sim, p);
    p.target = tgt ? tgt.id : null;
  }
  p.approach = null;
  if (!tgt) return;
  const reach = p.range + (tgt.r || 0.5);
  const d = dist(p, tgt);
  const thumbRecent = sim.time - p.manualT < 0.35;
  if (d > reach - 0.15 && !thumbRecent && !p.moveTo && (auto || p.manual)) {
    p.approach = { x: tgt.x, z: tgt.z, stop: reach - 0.35 };
  }
}

/** Swing or fire if the target is in reach. Works while kiting. */
export function autoAttack(sim, p) {
  if (p.target == null || p.atkCd > 0 || p.dashT > 0 || p.recallT > 0 || p.gatherT > 0) return;
  const tgt = sim.getEnt(p.target);
  if (!tgt || !hostile(sim, p, tgt)) return;
  if (dist(p, tgt) > p.range + (tgt.r || 0.5)) return;
  p.atkCd = p.atkInterval;
  p.rot = Math.atan2(tgt.x - p.x, tgt.z - p.z);
  p.inCombat = sim.time;
  const base = p.power * (p.kind === 'melee' ? 1.15 : 1) * sim.rng.range(0.9, 1.1);
  if (p.kind === 'melee') {
    const o = outgoing(sim, p, tgt, base);
    sim.emit({ e: 'swing', id: p.id, x: p.x, z: p.z });
    damage(sim, p, tgt, o.amt, { melee: true, crit: o.crit });
  } else {
    fire(sim, p, tgt, base, p.faction === 'witch' ? 'hex' : 'bolt');
  }
}

/** Apply attacker-side modifiers and crits. */
export function outgoing(sim, p, tgt, amt, isAbility = false) {
  const b = p.boons;
  if (b.last_stand && p.hp / p.maxHp < 0.3) amt *= 1 + 0.35 * b.last_stand;
  if (b.silversmith && (tgt.t === 'p' || tgt.family === 'undead')) amt *= 1 + 0.15 * b.silversmith;
  const g = p.house.perks.grudge;
  if (g && tgt.t === 'p' && p.house.grudge && tgt.houseId === p.house.grudge) amt *= 1 + 0.1 * g;
  if (isAbility) amt *= 1 + 0.06 * (p.house.perks.affinity || 0);
  const crit = sim.rng.chance(p.crit);
  if (crit) amt *= 1.75;
  return { amt, crit };
}

/** Spawn a homing projectile. owner may be a player, monster or bastion. */
export function fire(sim, owner, tgt, amt, kind, extra = {}) {
  const pr = {
    id: sim.id(), t: 'proj', kind,
    x: owner.x, z: owner.z, y: 1,
    owner, tgtId: tgt.id, spd: kind === 'bastion' ? 22 : 17, ttl: 1.6,
    raw: amt, fromPlayer: owner.t === 'p',
    ...extra,
  };
  sim.ents.set(pr.id, pr);
  return pr;
}

export function tickProjectiles(sim) {
  for (const pr of sim.ents.values()) {
    if (pr.t !== 'proj') continue;
    pr.ttl -= DT;
    const tgt = sim.getEnt(pr.tgtId);
    if (pr.ttl <= 0 || !tgt || tgt.dead) { sim.ents.delete(pr.id); continue; }
    const dx = tgt.x - pr.x, dz = tgt.z - pr.z, d = Math.hypot(dx, dz);
    const step = pr.spd * DT;
    if (d <= step + (tgt.r || 0.5) * 0.6) {
      sim.ents.delete(pr.id);
      const owner = pr.owner;
      if (pr.fromPlayer) {
        if (!hostile(sim, owner, tgt)) continue;
        const o = outgoing(sim, owner, tgt, pr.raw, !!pr.ability);
        const done = damage(sim, owner, tgt, o.amt, { crit: o.crit });
        if (pr.leech && done > 0) heal(sim, owner, done * pr.leech);
        if (pr.kind === 'stake') sim.emit({ e: 'fx', k: 'stake', x: tgt.x, z: tgt.z });
      } else {
        damage(sim, owner, tgt, pr.raw, { drain: pr.drain });
      }
      continue;
    }
    pr.x += (dx / d) * step;
    pr.z += (dz / d) * step;
  }
}

export function heal(sim, p, amt) {
  if (p.dead || amt <= 0) return;
  const before = p.hp;
  p.hp = Math.min(p.maxHp, p.hp + amt);
  const got = Math.round(p.hp - before);
  if (got >= 3) sim.emit({ e: 'heal', id: p.id, amt: got, x: p.x, z: p.z });
}

export function tickHot(sim, p) {
  if (!p.hot) return;
  heal(sim, p, p.hot.rate * DT);
  p.hot.t -= DT;
  if (p.hot.t <= 0) p.hot = null;
}

export function addDot(tgt, total, dur, src) {
  tgt.dots ||= [];
  tgt.dots.push({ rate: total / dur, t: dur, src });
}

export function tickDots(sim, e) {
  if (!e.dots || !e.dots.length) return;
  for (const d of e.dots) {
    d.t -= DT;
    if (sim.tickN % 10 === 0) damage(sim, d.src, e, d.rate * 0.5, { dot: true, raw: true });
  }
  e.dots = e.dots.filter((d) => d.t > 0);
}

/**
 * The one damage function. Handles legality, i-frames, armor, shields,
 * credit for kills and valor, leech, thorns and blight.
 */
export function damage(sim, src, tgt, amt, o = {}) {
  if (!tgt || tgt.dead || !(amt > 0)) return 0;
  const t = sim.time;
  if (tgt.t === 'b') {
    if (!src || src.t !== 'p' || !hostile(sim, src, tgt)) return 0;
    tgt.hp -= amt;
    tgt.contrib[src.id] = (tgt.contrib[src.id] || 0) + amt;
    sim.emit({ e: 'hit', id: 'b' + tgt.idx, amt: Math.round(amt), crit: !!o.crit, x: tgt.x, z: tgt.z });
    if (tgt.hp <= 0) sim.breach(tgt, src);
    return amt;
  }
  if (tgt.t === 'p') {
    if (tgt.iframes > 0 && !o.dot) { sim.emit({ e: 'miss', id: tgt.id, x: tgt.x, z: tgt.z }); return 0; }
    if (src && src.t === 'p' && !sim.canPvp(src, tgt)) return 0;
  }
  if (tgt.t === 'm' && src && src.t === 'm') return 0;

  // marked / cursed foes take more from everyone
  if (tgt.markUntil > t && tgt.markAmp) amt *= 1 + tgt.markAmp;
  if (!o.raw) {
    const lvl = src?.level ?? 1;
    amt *= 1 - tgt.armor / (tgt.armor + 40 + 8 * lvl);
  }
  if (tgt.t === 'p') {
    amt *= 1 - 0.08 * (tgt.boons.stonehide || 0);
    if (tgt.linger > 0) amt *= 0.5;
  }
  amt = Math.max(1, amt);
  let absorbed = 0;
  if (tgt.shield > 0) {
    absorbed = Math.min(tgt.shield, amt);
    tgt.shield -= absorbed;
    amt -= absorbed;
  }
  tgt.hp -= amt;
  tgt.lastHit = t;
  if (tgt.t === 'p') {
    if (tgt.recallT > 0) { tgt.recallT = 0; sim.toast(tgt, 'Recall interrupted', 'warn'); }
    tgt.gatherT = 0;
  }

  if (src && !src.dead) {
    src.inCombat = t;
    if (tgt.t === 'p' && src.t === 'p') {
      tgt.aggressors[src.id] = t;
      const prev = tgt.dmgLog[src.id];
      tgt.dmgLog[src.id] = { amt: (prev && t - prev.t < 20 ? prev.amt : 0) + amt + absorbed, t };
    }
    if (tgt.t === 'm') {
      tgt.threat[src.id] = (tgt.threat[src.id] || 0) + amt;
      if (tgt.target == null && src.t === 'p') tgt.target = src.id;
    }
    if (src.t === 'p') {
      if (src.boons.leech) heal(sim, src, (amt + absorbed) * 0.04 * src.boons.leech);
      if (src.boons.blight && !o.dot) addDot(tgt, (amt + absorbed) * 0.25 * src.boons.blight, 3, src);
    }
    if (o.melee && tgt.t === 'p' && tgt.boons.thorns && !o.thorns) {
      damage(sim, tgt, src, (amt + absorbed) * 0.15 * tgt.boons.thorns, { thorns: true, raw: true });
    }
    if (o.drain && src.t === 'm') src.hp = Math.min(src.maxHp, src.hp + amt * o.drain);
  }

  sim.emit({ e: 'hit', id: tgt.id, amt: Math.round(amt + absorbed), crit: !!o.crit, dot: !!o.dot, x: tgt.x, z: tgt.z, pl: tgt.t === 'p' });
  if (tgt.hp <= 0) sim.kill(tgt, src);
  return amt;
}

/** Foes in a circle that `p` may legally hurt. */
function foesIn(sim, p, x, z, r) {
  const out = sim.near(x, z, r + 1).filter((e) => e !== p && hostile(sim, p, e) && Math.hypot(e.x - x, e.z - z) <= r + (e.r || 0.5));
  for (const b of sim.bastions) if (hostile(sim, p, b) && Math.hypot(b.x - x, b.z - z) <= r + b.r) out.push(b);
  return out;
}

export function cast(sim, p, idx) {
  if (p.dead || p.recallT > 0) return;
  const ab = loadoutOf(p)[idx];
  if (!ab || p.cds[idx] > 0) return;
  const b = p.boons;
  const cdMul = 1 / (1 + 0.12 * (b.focus || 0));
  const aff = 1 + 0.06 * (p.house.perks.affinity || 0);
  let ok = false;
  switch (ab.kind) {
    case 'aoe_target': {
      let tgt = p.target != null ? sim.getEnt(p.target) : null;
      if (!tgt || !hostile(sim, p, tgt) || dist(p, tgt) > ab.range + (tgt.r || 0)) {
        tgt = foesIn(sim, p, p.x, p.z, ab.range).sort((a, c) => dist(p, a) - dist(p, c))[0];
      }
      if (!tgt) { sim.toast(p, 'No target in range', 'warn'); return; }
      const r = ab.r * (1 + 0.3 * (b.hexweaver || 0));
      for (const e of foesIn(sim, p, tgt.x, tgt.z, r)) {
        const o = outgoing(sim, p, e, p.power * ab.mult, true);
        damage(sim, p, e, o.amt, { crit: o.crit });
      }
      sim.emit({ e: 'fx', k: 'hexfire', x: tgt.x, z: tgt.z, r });
      p.rot = Math.atan2(tgt.x - p.x, tgt.z - p.z);
      ok = true;
      break;
    }
    case 'aoe_self': {
      const r = ab.r * (1 + 0.3 * (b.hexweaver || 0));
      for (const e of foesIn(sim, p, p.x, p.z, r)) {
        const o = outgoing(sim, p, e, p.power * ab.mult, true);
        damage(sim, p, e, o.amt, { crit: o.crit });
        if (e.t !== 'b') e.rootT = Math.max(e.rootT || 0, ab.root);
      }
      sim.emit({ e: 'fx', k: 'bramble', x: p.x, z: p.z, r });
      ok = true;
      break;
    }
    case 'shield': {
      for (const m of sim.partyMembers(p)) {
        if (m.dead || dist(m, p) > ab.r) continue;
        m.shield = Math.max(m.shield, m.maxHp * ab.frac * (1 + 0.4 * (b.moonward || 0)) * aff);
        m.shieldT = ab.dur;
        sim.emit({ e: 'fx', k: 'shield', id: m.id, x: m.x, z: m.z });
      }
      ok = true;
      break;
    }
    case 'multishot': {
      const foes = foesIn(sim, p, p.x, p.z, ab.range).sort((a, c) => dist(p, a) - dist(p, c));
      const cur = p.target != null ? sim.getEnt(p.target) : null;
      if (cur && foes.includes(cur)) { foes.splice(foes.indexOf(cur), 1); foes.unshift(cur); }
      const picks = foes.slice(0, ab.n);
      if (!picks.length) { sim.toast(p, 'No target in range', 'warn'); return; }
      for (const e of picks) fire(sim, p, e, p.power * ab.mult, 'silver', { ability: true });
      p.rot = Math.atan2(picks[0].x - p.x, picks[0].z - p.z);
      ok = true;
      break;
    }
    case 'trap': {
      const mine = [...sim.ents.values()].filter((e) => e.t === 'trap' && e.owner === p);
      if (mine.length >= 2) sim.ents.delete(mine[0].id);
      const tr = { id: sim.id(), t: 'trap', x: p.x, z: p.z, owner: p, faction: p.faction, ttl: ab.ttl, arm: 0.6, mult: ab.mult * (1 + 0.4 * (b.trapper || 0)), root: ab.root + (b.trapper ? 1 : 0) };
      sim.ents.set(tr.id, tr);
      ok = true;
      break;
    }
    case 'drain':
    case 'snipe': {
      let tgt = p.target != null ? sim.getEnt(p.target) : null;
      if (!tgt || !hostile(sim, p, tgt) || dist(p, tgt) > ab.range + (tgt.r || 0)) {
        tgt = foesIn(sim, p, p.x, p.z, ab.range).sort((a, c) => dist(p, a) - dist(p, c))[0];
      }
      if (!tgt) { sim.toast(p, 'No target in range', 'warn'); return; }
      if (ab.kind === 'drain') fire(sim, p, tgt, p.power * ab.mult, 'leech', { ability: true, leech: ab.leech * aff });
      else fire(sim, p, tgt, p.power * ab.mult, 'stake', { ability: true, spd: 26 });
      p.rot = Math.atan2(tgt.x - p.x, tgt.z - p.z);
      ok = true;
      break;
    }
    case 'blink': {
      if (p.rootT > 0) { sim.toast(p, 'You are rooted', 'warn'); return; }
      let dx = p.input.mx, dz = p.input.mz;
      let m = Math.hypot(dx, dz);
      const tgt = p.target != null ? sim.getEnt(p.target) : null;
      if (ab.back) {
        // away from the fight, unless the thumb says otherwise
        if (m < 0.15) { if (tgt) { dx = p.x - tgt.x; dz = p.z - tgt.z; } else { dx = -Math.sin(p.rot); dz = -Math.cos(p.rot); } }
      } else if (m < 0.15) { dx = Math.sin(p.rot); dz = Math.cos(p.rot); }
      m = Math.hypot(dx, dz) || 1;
      if (ab.root) {
        for (const e of foesIn(sim, p, p.x, p.z, ab.r)) if (e.t !== 'b') e.rootT = Math.max(e.rootT || 0, ab.root);
      }
      sim.emit({ e: 'fx', k: 'blink', id: p.id, x: p.x, z: p.z, r: ab.root ? ab.r : 0, col: ab.back ? 'smoke' : 'crow' });
      const dur = 0.16;
      p.dashVx = (dx / m) * (ab.dist / dur);
      p.dashVz = (dz / m) * (ab.dist / dur);
      p.dashT = dur;
      p.iframes = Math.max(p.iframes, ab.iframes);
      p.recallT = 0; p.travelTo = null;
      p.moveTo = null;
      ok = true;
      break;
    }
    case 'mark': {
      let tgt = p.target != null ? sim.getEnt(p.target) : null;
      if (!tgt || !hostile(sim, p, tgt) || dist(p, tgt) > ab.range + (tgt.r || 0)) {
        tgt = foesIn(sim, p, p.x, p.z, ab.range).sort((a, c) => dist(p, a) - dist(p, c))[0];
      }
      if (!tgt) { sim.toast(p, 'No target in range', 'warn'); return; }
      for (const e of foesIn(sim, p, tgt.x, tgt.z, ab.r)) {
        if (e.t === 'b') continue;
        const prior = e.markUntil > sim.time ? e.markAmp || 0 : 0;
        e.markUntil = sim.time + ab.dur;
        e.markAmp = Math.max(prior, ab.amp * aff);
        if (ab.rot) addDot(e, p.power * ab.rot * aff, ab.dur, p);
      }
      sim.emit({ e: 'fx', k: 'mark', x: tgt.x, z: tgt.z, r: ab.r, col: ab.col });
      p.rot = Math.atan2(tgt.x - p.x, tgt.z - p.z);
      ok = true;
      break;
    }
    case 'heal': {
      for (const m of sim.partyMembers(p)) {
        if (m.dead || dist(m, p) > ab.r) continue;
        m.hot = { rate: (m.maxHp * ab.frac * aff) / ab.dur, t: ab.dur };
        sim.emit({ e: 'fx', k: 'tonic', id: m.id, x: m.x, z: m.z });
      }
      ok = true;
      break;
    }
  }
  if (ok) {
    p.cds[idx] = ab.cd * cdMul;
    p.inCombat = sim.time;
    sim.emit({ e: 'cast', id: p.id, k: ab.key, x: p.x, z: p.z });
  }
}

export function tickTraps(sim) {
  for (const tr of sim.ents.values()) {
    if (tr.t !== 'trap') continue;
    tr.ttl -= DT;
    tr.arm -= DT;
    if (tr.ttl <= 0 || tr.owner.dead) { sim.ents.delete(tr.id); continue; }
    if (tr.arm > 0) continue;
    for (const e of sim.near(tr.x, tr.z, 1.5)) {
      if (!hostile(sim, tr.owner, e)) continue;
      const o = outgoing(sim, tr.owner, e, tr.owner.power * tr.mult, true);
      damage(sim, tr.owner, e, o.amt, { crit: o.crit });
      e.rootT = Math.max(e.rootT || 0, tr.root);
      sim.emit({ e: 'fx', k: 'trap', x: tr.x, z: tr.z });
      sim.ents.delete(tr.id);
      break;
    }
  }
}

export function dodge(sim, p) {
  if (p.dead || p.dodgeCd > 0 || p.rootT > 0) return;
  let dx = p.input.mx, dz = p.input.mz;
  let m = Math.hypot(dx, dz);
  if (m < 0.15) {
    const tgt = p.target != null ? sim.getEnt(p.target) : null;
    if (tgt) { dx = p.x - tgt.x; dz = p.z - tgt.z; }
    else { dx = -Math.sin(p.rot); dz = -Math.cos(p.rot); }
    m = Math.hypot(dx, dz) || 1;
  }
  const v = DODGE.dist / DODGE.dur;
  p.dashVx = (dx / m) * v;
  p.dashVz = (dz / m) * v;
  p.dashT = DODGE.dur;
  p.iframes = DODGE.iframes;
  p.dodgeCd = DODGE.cd;
  p.recallT = 0;
  p.moveTo = null;
  sim.emit({ e: 'fx', k: 'dodge', id: p.id, x: p.x, z: p.z });
}
