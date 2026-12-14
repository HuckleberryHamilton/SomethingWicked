// @ts-check
// Stats, targeting, autobattle, damage, abilities, projectiles and traps.
import { DT, SIGHT_RANGE } from '../constants.js';
import { gearStats, ITEMS } from '../data/items.js';
import { ABILITY_BY_KEY, AFFINITIES, DODGE, baseStats, MOVE_SPEED, MELEE_RANGE, RANGED_RANGE, effectiveLoadout, cleanLoadout, abilityPool, apCost, AP_MAX } from '../data/progression.js';
import { MONSTERS } from '../data/monsters.js';
import { isWarded } from '../zones.js';
import { own } from './guard.js';
import * as fury from './fury.js';

const dist = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);

/** The three abilities in an heir's arc right now. */
export function loadoutOf(p) {
  return effectiveLoadout(p.faction, p.house.loadout, p.level, p.affinity || null);
}

/**
 * Put an ability in a slot of the House loadout. If it already sits in another
 * slot the two trade places (and their cooldowns with them). Away from home
 * or camp, a newly slotted ability starts on full cooldown, so swapping is a
 * choice and not a way to dodge cooldowns.
 */
export function setLoadout(sim, p, slot, key) {
  const ab = own(ABILITY_BY_KEY, key);
  if (!(slot >= 0 && slot < 3) || !ab || !abilityPool(p.faction, p.affinity).includes(ab)) return { ok: false, msg: 'Not an ability your kind knows' };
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
    // a cooldown belongs to the ability, so it leaves the slot with it
    p.spare[cur[slot]] = p.cds[slot];
    delete p.spare[key];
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
  // gear's quieter gifts: a little life back from each blow, thorns, a lighter step
  let leech = 0, thorns = 0, swift = 0;
  const w = p.equip.weapon;
  if (w) {
    const s = gearStats(w);
    power += s.pow;
    crit += s.crit; leech += s.leech; thorns += s.thorns; swift += s.swift;
    kind = ITEMS[w.k].kind;
    if (kind === 'melee') { interval = 0.85; range = MELEE_RANGE; }
  }
  for (const slot of ['armor', 'trinket']) {
    const it = p.equip[slot];
    if (!it) continue;
    const s = gearStats(it);
    armor += s.arm; hp += s.hp; crit += s.crit;
    leech += s.leech; thorns += s.thorns; swift += s.swift;
  }
  hp *= 1 + 0.12 * (b.vigor || 0);
  hp *= 1 + 0.06 * (perks.hardy || 0);
  if (p.affinity === 'templar') hp *= 1.15;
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
  p.speed = MOVE_SPEED * (1 + 0.07 * (b.swift || 0) + Math.min(0.15, swift));
  p.gearLeech = Math.min(0.12, leech);
  p.gearThorns = Math.min(0.35, thorns);
  p.maxAp = AP_MAX + 20 * (b.wellspring || 0);
  p.ap = Math.min(p.maxAp, p.ap ?? p.maxAp);
  p.invDirty = true;
}

/** AP comes back over time, faster out of a fight, and with every blow you land. */
export function tickAp(sim, p) {
  if (p.ap >= p.maxAp) return;
  const calm = sim.time - p.inCombat > 4;
  const rate = (calm ? 9 : 4) * (1 + 0.25 * (p.boons.wellspring || 0));
  p.ap = Math.min(p.maxAp, p.ap + rate * DT);
}

/** Is this creature fighting on some player's side (a summon, an illusion, a charmed beast)? */
export const allied = (m) => m && m.t === 'm' && !!m.ally && m.ally.until > 0;

/** May an allied creature hurt `e`? Wild monsters yes; enemy players and their creatures only where PvP is legal. */
export function allyHostile(sim, m, e) {
  if (!e || e.dead || e === m) return false;
  const A = m.ally;
  if (e.t === 'm') {
    if (e.ally) return e.ally.faction !== A.faction && !m.inst && !isWarded(e.x, e.z) && !isWarded(m.x, m.z);
    return !e.owners || e.owners.has(A.houseId);
  }
  if (e.t === 'p') return e.faction !== A.faction && !e.inst && !m.inst && !isWarded(e.x, e.z) && !isWarded(m.x, m.z);
  return false;
}

/** Stop a foe fighting for a moment (siren magic). */
export function beguile(sim, e, secs) {
  if (!e || e.dead || e.boss || (e.t !== 'm' && e.t !== 'p')) return;
  if (e.t === 'm') { e.atkCd = Math.max(e.atkCd, secs); e.wind = 0; e.beguiled = sim.time + secs; }
  else if (e.t === 'p') {
    if (e.affinity === 'inquisitor') return;
    e.beguileT = Math.max(e.beguileT || 0, secs);
  }
  sim.emit({ e: 'fx', k: 'beguile', id: e.id, x: e.x, z: e.z });
}

/** Is `e` something `p` may hurt? */
export function hostile(sim, p, e) {
  if (!e || e.dead) return false;
  // creatures fighting for a player are foes only to the other side, where PvP is legal
  if (e.t === 'm' && e.ally) return e.ally.faction !== p.faction && sim.canPvp(p, e);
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
      if (e.ally) continue; // never auto-target someone's creature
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

/** How long a shot or spell holds the caster's eyes on whoever it was for. */
const AIM_HOLD = 0.6;

/** Turn to a foe being struck, and keep watching them for a moment. */
function face(sim, p, tgt) {
  p.rot = Math.atan2(tgt.x - p.x, tgt.z - p.z);
  p.aimId = tgt.id ?? null;
  p.aimUntil = sim.time + AIM_HOLD;
}

/**
 * Who a player should be looking at, whichever way they walk: whoever they
 * just cast at, else their target while it is within reach. Null when neither.
 */
export function facing(sim, p) {
  if (p.aimUntil > sim.time && p.aimId != null) {
    const a = sim.getEnt(p.aimId);
    if (a && !a.dead && hostile(sim, p, a)) return a;
  }
  const t = p.target != null ? sim.getEnt(p.target) : null;
  return t && hostile(sim, p, t) && dist(p, t) <= p.range + (t.r || 0.5) ? t : null;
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
  if (p.target == null || p.atkCd > 0 || p.dashT > 0 || p.recallT > 0 || p.gatherT > 0 || p.beguileT > 0) return;
  const tgt = sim.getEnt(p.target);
  if (!tgt || !hostile(sim, p, tgt)) return;
  if (dist(p, tgt) > p.range + (tgt.r || 0.5)) return;
  p.atkCd = p.atkInterval / (p.empowerUntil > sim.time ? 1 + (p.empowerHaste || 0) : 1);
  p.atkCd /= fury.hasteMul(sim, p);
  p.ap = Math.min(p.maxAp, p.ap + 2.5);
  face(sim, p, tgt);
  p.inCombat = sim.time;
  const base = p.power * (p.kind === 'melee' ? 1.15 : 1) * sim.rng.range(0.9, 1.1);
  if (p.kind === 'melee') {
    const o = outgoing(sim, p, tgt, base);
    sim.emit({ e: 'swing', id: p.id, x: p.x, z: p.z });
    damage(sim, p, tgt, o.amt, { melee: true, crit: o.crit });
  } else {
    fire(sim, p, tgt, base, p.faction === 'witch' ? 'hex' : 'bolt');
  }
  fury.echo(sim, p, tgt, base);
}

/** Apply attacker-side modifiers and crits. */
export function outgoing(sim, p, tgt, amt, isAbility = false) {
  const b = p.boons;
  if (b.last_stand && p.hp / p.maxHp < 0.3) amt *= 1 + 0.35 * b.last_stand;
  if (b.silversmith && (tgt.t === 'p' || tgt.family === 'undead')) amt *= 1 + 0.15 * b.silversmith;
  const g = p.house.perks.grudge;
  if (g && tgt.t === 'p' && p.house.grudge && tgt.houseId === p.house.grudge) amt *= 1 + 0.1 * g;
  if (isAbility) amt *= 1 + 0.06 * (p.house.perks.affinity || 0);
  if (isAbility && p.affinity === 'warlock') amt *= 1.12;
  if (p.affinity === 'inquisitor' && tgt.t === 'm' && MONSTERS[tgt.type]?.decoy) amt *= 2;
  if (p.empowerUntil > sim.time) amt *= 1 + (p.empowerDmg || 0);
  amt *= fury.outMul(sim, p, tgt);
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
  sim.projs.add(pr);
  return pr;
}

export function tickProjectiles(sim) {
  for (const pr of sim.projs) {
    if (!sim.ents.has(pr.id)) { sim.projs.delete(pr); continue; }
    pr.ttl -= DT;
    const tgt = sim.getEnt(pr.tgtId);
    if (pr.ttl <= 0 || !tgt || tgt.dead) { sim.ents.delete(pr.id); sim.projs.delete(pr); continue; }
    const dx = tgt.x - pr.x, dz = tgt.z - pr.z, d = Math.hypot(dx, dz);
    const step = pr.spd * DT;
    if (d <= step + (tgt.r || 0.5) * 0.6) {
      sim.ents.delete(pr.id);
      sim.projs.delete(pr);
      const owner = pr.owner;
      if (pr.fromPlayer) {
        if (!hostile(sim, owner, tgt)) continue;
        if (pr.aoe) {
          // a doombolt bursts where it lands
          for (const e of foesIn(sim, owner, tgt.x, tgt.z, pr.aoe)) {
            const o = outgoing(sim, owner, e, pr.raw, true);
            damage(sim, owner, e, o.amt, { crit: o.crit });
          }
          sim.emit({ e: 'fx', k: 'doom', x: tgt.x, z: tgt.z, r: pr.aoe });
          continue;
        }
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
    sim.emit({ e: 'hit', id: 'b' + tgt.idx, amt: Math.round(amt), crit: !!o.crit, x: tgt.x, z: tgt.z, by: src.id });
    if (tgt.hp <= 0) sim.breach(tgt, src);
    return amt;
  }
  if (tgt.t === 'p') {
    if (tgt.iframes > 0 && !o.dot) { sim.emit({ e: 'miss', id: tgt.id, x: tgt.x, z: tgt.z }); return 0; }
    if (src && src.t === 'p' && !sim.canPvp(src, tgt)) return 0;
  }
  if (src && src.t === 'm') {
    // creatures on a player's side fight wild ones (and the other side's);
    // wild monsters never hurt each other
    if (src.ally) { if (!allyHostile(sim, src, tgt)) return 0; }
    else if (tgt.t === 'm' && !tgt.ally) return 0;
  }
  if (src && src.t === 'p' && tgt.t === 'm' && tgt.ally && !hostile(sim, src, tgt)) return 0;
  // a creature's deeds are credited to whoever called it
  const owner = src && src.ally ? sim.ents.get(src.ally.ownerId) : null;

  // marked / cursed foes take more from everyone
  if (tgt.markUntil > t && tgt.markAmp) amt *= 1 + tgt.markAmp;
  if (!o.raw) {
    const lvl = src?.level ?? 1;
    amt *= 1 - tgt.armor / (tgt.armor + 40 + 8 * lvl);
  }
  if (tgt.t === 'p') {
    amt *= 1 - 0.08 * (tgt.boons.stonehide || 0);
    if (tgt.affinity === 'templar') amt *= 0.9;
    if (tgt.linger > 0) amt *= 0.5;
    amt *= fury.takenMul(sim, tgt);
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
    const cred = owner && owner.t === 'p' && !owner.dead ? owner : src;
    if (tgt.t === 'p' && cred.t === 'p') {
      tgt.aggressors[cred.id] = t;
      const prev = tgt.dmgLog[cred.id];
      tgt.dmgLog[cred.id] = { amt: (prev && t - prev.t < 20 ? prev.amt : 0) + amt + absorbed, t };
    }
    if (tgt.t === 'm') {
      tgt.threat[cred.id] = (tgt.threat[cred.id] || 0) + amt;
      if (tgt.target == null && (src.t === 'p' || src.ally)) tgt.target = src.id;
    }
    // siren: whoever strikes her may forget to strike again
    if (tgt.t === 'p' && tgt.affinity === 'siren' && !o.dot && !o.thorns && sim.rng.chance(0.12)) beguile(sim, src, 1.2);
    if (src.t === 'p') {
      const lch = 0.04 * (src.boons.leech || 0) + (o.thorns ? 0 : src.gearLeech || 0);
      if (lch > 0) heal(sim, src, (amt + absorbed) * lch);
      if (src.boons.blight && !o.dot) addDot(tgt, (amt + absorbed) * 0.25 * src.boons.blight, 3, src);
    }
    const thr = tgt.t === 'p' ? 0.15 * (tgt.boons.thorns || 0) + (tgt.gearThorns || 0) : 0;
    if (o.melee && thr > 0 && !o.thorns) {
      damage(sim, tgt, src, (amt + absorbed) * thr, { thorns: true, raw: true });
    }
    if (o.drain && src.t === 'm') src.hp = Math.min(src.maxHp, src.hp + amt * o.drain);
  }

  // hits on a player carry where the blow came from, so the HUD can point at it
  const from = tgt.t === 'p' && src && src !== tgt && !o.dot && src.x != null ? { sx: Math.round(src.x * 10) / 10, sz: Math.round(src.z * 10) / 10 } : null;
  // and the heir who landed it (a creature's blow counts for whoever called it),
  // so that heir's XP ribbon can flap; k marks the blow that killed
  const byP = owner && owner.t === 'p' ? owner : src && src.t === 'p' ? src : null;
  /** @type {any} */
  const ev = { e: 'hit', id: tgt.id, amt: Math.round(amt + absorbed), crit: !!o.crit, dot: !!o.dot, x: tgt.x, z: tgt.z, pl: tgt.t === 'p', ...from };
  if (byP && byP !== tgt) ev.by = byP.id;
  sim.emit(ev);
  // Wrath and Zeal fill from blows landed and taken
  fury.onBlow(sim, src, byP, tgt, amt + absorbed, o);
  if (tgt.hp <= 0) {
    sim.kill(tgt, owner && !owner.dead ? owner : src);
    if (tgt.dead) ev.k = 1;
    fury.afterKill(tgt);
  }
  return amt;
}

/** Foes in a circle that `p` may legally hurt. */
function foesIn(sim, p, x, z, r) {
  const out = sim.near(x, z, r + 1).filter((e) => e !== p && hostile(sim, p, e) && Math.hypot(e.x - x, e.z - z) <= r + (e.r || 0.5));
  for (const b of sim.bastions) if (hostile(sim, p, b) && Math.hypot(b.x - x, b.z - z) <= r + b.r) out.push(b);
  return out;
}

/** The abilities an heir knows but has not slotted: the quick button and its radial. */
export function spareAbilities(p) {
  const slotted = loadoutOf(p);
  return abilityPool(p.faction, p.affinity).filter((a) => (a.lvl || 1) <= p.level && !slotted.includes(a));
}

/** Cast an ability by name: its slot if it has one, else straight from the radial. */
export function castKey(sim, p, key) {
  const slot = loadoutOf(p).findIndex((a) => a.key === key);
  if (slot >= 0) { cast(sim, p, slot); return; }
  const ab = spareAbilities(p).find((a) => a.key === key);
  if (ab) cast(sim, p, -1, ab);
}

/**
 * @param {any} sim @param {any} p
 * @param {number} idx loadout slot, or -1 with `spare` for an unslotted ability
 * @param {any} [spare]
 */
export function cast(sim, p, idx, spare) {
  if (p.dead || p.recallT > 0) return;
  const ab = spare || loadoutOf(p)[idx];
  if (!ab || (spare ? p.spare[ab.key] : p.cds[idx]) > 0) return;
  if (p.beguileT > 0) { sim.toast(p, 'Beguiled! You cannot gather your will', 'warn'); return; }
  const cost = apCost(ab);
  if ((p.ap ?? 0) < cost) { if (sim.time - (p.apWarn || -9) > 1.5) { p.apWarn = sim.time; sim.toast(p, `Not enough AP for ${ab.name}`, 'warn'); } return; }
  const b = p.boons;
  const cdMul = 1 / (1 + 0.12 * (b.focus || 0));
  const aff = (1 + 0.06 * (p.house.perks.affinity || 0)) * (AFFINITIES[p.affinity]?.role === 'support' && (ab.kind === 'heal' || ab.kind === 'shield' || ab.kind === 'mend') ? 1.25 : 1);
  const wide = p.affinity === 'warlock' ? 1.15 : 1;
  const longer = AFFINITIES[p.affinity]?.role === 'wild' ? 1.3 : 1;
  /** the target an aimed ability goes for: yours, or the nearest foe in range */
  const aim = (range) => {
    let tgt = p.target != null ? sim.getEnt(p.target) : null;
    if (!tgt || !hostile(sim, p, tgt) || dist(p, tgt) > range + (tgt.r || 0)) tgt = foesIn(sim, p, p.x, p.z, range).sort((a, c) => dist(p, a) - dist(p, c))[0];
    return tgt || null;
  };
  let ok = false;
  switch (ab.kind) {
    case 'aoe_target': {
      void aim;
      let tgt = p.target != null ? sim.getEnt(p.target) : null;
      if (!tgt || !hostile(sim, p, tgt) || dist(p, tgt) > ab.range + (tgt.r || 0)) {
        tgt = foesIn(sim, p, p.x, p.z, ab.range).sort((a, c) => dist(p, a) - dist(p, c))[0];
      }
      if (!tgt) { sim.toast(p, 'No target in range', 'warn'); return; }
      const r = ab.r * (1 + 0.3 * (b.hexweaver || 0)) * wide;
      for (const e of foesIn(sim, p, tgt.x, tgt.z, r)) {
        const o = outgoing(sim, p, e, p.power * ab.mult, true);
        damage(sim, p, e, o.amt, { crit: o.crit });
      }
      sim.emit({ e: 'fx', k: 'hexfire', x: tgt.x, z: tgt.z, r });
      face(sim, p, tgt);
      ok = true;
      break;
    }
    case 'aoe_self': {
      const r = ab.r * (1 + 0.3 * (b.hexweaver || 0)) * wide;
      for (const e of foesIn(sim, p, p.x, p.z, r)) {
        const o = outgoing(sim, p, e, p.power * ab.mult * (ab.key === 'judgement' ? 1 + 0.25 * (b.crusader || 0) : 1), true);
        damage(sim, p, e, o.amt, { crit: o.crit });
        if (e.t !== 'b') e.rootT = Math.max(e.rootT || 0, ab.root);
      }
      sim.emit({ e: 'fx', k: ab.fx || 'bramble', x: p.x, z: p.z, r });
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
      face(sim, p, picks[0]);
      ok = true;
      break;
    }
    case 'trap': {
      const mine = [...sim.traps].filter((e) => e.owner === p && sim.ents.has(e.id));
      if (mine.length >= 2) { sim.ents.delete(mine[0].id); sim.traps.delete(mine[0]); }
      const tr = { id: sim.id(), t: 'trap', x: p.x, z: p.z, owner: p, faction: p.faction, ttl: ab.ttl, arm: 0.6, mult: ab.mult * (1 + 0.4 * (b.trapper || 0)), root: ab.root + (b.trapper ? 1 : 0) };
      sim.ents.set(tr.id, tr);
      sim.traps.add(tr);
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
      face(sim, p, tgt);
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
      face(sim, p, tgt);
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
    // ── affinity abilities ──
    case 'mend': {
      const k = aff * (1 + 0.3 * (b.sanguine || b.grace || 0));
      for (const m of sim.partyMembers(p)) {
        if (m.dead || dist(m, p) > ab.r) continue;
        heal(sim, m, m.maxHp * ab.frac * k);
        m.hot = { rate: (m.maxHp * ab.hot * k) / ab.dur, t: ab.dur };
        if (ab.cleanse) { m.dots = []; m.rootT = 0; m.beguileT = 0; }
        sim.emit({ e: 'fx', k: ab.fx || 'mend', id: m.id, x: m.x, z: m.z });
      }
      ok = true;
      break;
    }
    case 'buff': {
      const dur = ab.dur + 4 * (b.devotion || b.zeal || 0);
      for (const m of sim.partyMembers(p)) {
        if (m.dead || dist(m, p) > ab.r) continue;
        m.empowerUntil = sim.time + dur; m.empowerDmg = ab.dmg; m.empowerHaste = ab.haste;
        sim.emit({ e: 'fx', k: ab.fx || 'covenant', id: m.id, x: m.x, z: m.z });
      }
      ok = true;
      break;
    }
    case 'taunt': {
      for (const e of sim.near(p.x, p.z, ab.r)) {
        if (e.t !== 'm' || e.dead || e.boss || e.ally || !hostile(sim, p, e) || dist(e, p) > ab.r) continue;
        e.target = p.id; e.leash = false;
        e.threat[p.id] = (e.threat[p.id] || 0) + p.power;
      }
      p.shield = Math.max(p.shield, p.maxHp * ab.frac * (1 + 0.4 * (b.bulwark || 0)) * aff);
      p.shieldT = ab.dur;
      sim.emit({ e: 'fx', k: 'shield', id: p.id, x: p.x, z: p.z });
      sim.emit({ e: 'fx', k: 'challenge', x: p.x, z: p.z, r: ab.r });
      ok = true;
      break;
    }
    case 'bind': {
      const tgt = aim(ab.range);
      if (!tgt) { sim.toast(p, 'No target in range', 'warn'); return; }
      const r = ab.r;
      for (const e of foesIn(sim, p, tgt.x, tgt.z, r)) {
        const o = outgoing(sim, p, e, p.power * ab.mult, true);
        damage(sim, p, e, o.amt, { crit: o.crit });
        if (e.t !== 'b') e.rootT = Math.max(e.rootT || 0, ab.root + (b.chains || 0));
      }
      sim.emit({ e: 'fx', k: 'writ', x: tgt.x, z: tgt.z, r });
      face(sim, p, tgt);
      ok = true;
      break;
    }
    case 'reveal': {
      const foes = foesIn(sim, p, p.x, p.z, ab.r).filter((e) => e.t !== 'b');
      if (!foes.length) { sim.toast(p, 'No foe to reveal', 'warn'); return; }
      const dur = ab.dur + 3 * (b.truesight || 0);
      for (const e of foes) {
        if (e.t === 'm' && MONSTERS[e.type]?.decoy) { damage(sim, p, e, e.hp + (e.shield || 0), { raw: true }); continue; }
        const prior = e.markUntil > sim.time ? e.markAmp || 0 : 0;
        e.markUntil = sim.time + dur;
        e.markAmp = Math.max(prior, ab.amp * aff);
      }
      sim.emit({ e: 'fx', k: 'reveal', x: p.x, z: p.z, r: ab.r });
      ok = true;
      break;
    }
    case 'bomb': {
      const tgt = aim(ab.range);
      if (!tgt) { sim.toast(p, 'No target in range', 'warn'); return; }
      fire(sim, p, tgt, p.power * ab.mult, 'doom', { ability: true, spd: 12, aoe: ab.r * wide * (1 + 0.3 * (b.hellfire || 0)) });
      face(sim, p, tgt);
      ok = true;
      break;
    }
    case 'zone': {
      const tgt = aim(ab.range);
      if (!tgt) { sim.toast(p, 'No target in range', 'warn'); return; }
      const z = { id: sim.id(), t: 'zone', k: 'cinders', x: tgt.x, z: tgt.z, r: ab.r * wide, owner: p, until: sim.time + ab.dur + 2 * (b.pyre || 0), next: sim.time + 0.3, mult: ab.mult, inst: p.inst || null };
      sim.ents.set(z.id, z);
      sim.zones.add(z);
      face(sim, p, tgt);
      ok = true;
      break;
    }
    case 'decoy': {
      const n = ab.n + (b.echo || 0);
      const made = [];
      for (let i = 0; i < n; i++) {
        const a = p.rot + (i - (n - 1) / 2) * 1.4 + Math.PI / 2;
        const d = summon(sim, p, p.faction === 'witch' ? 'illusion_w' : 'illusion_h', p.x + Math.cos(a) * 2, p.z + Math.sin(a) * 2, ab.dur);
        d.maxHp = d.hp = Math.round(p.maxHp * ab.hp);
        made.push(d);
      }
      // foes who had eyes on you look at your reflections instead
      for (const e of sim.near(p.x, p.z, ab.r)) {
        if (e.t !== 'm' || e.dead || e.ally || e.boss) continue;
        if (e.target === p.id || dist(e, p) < 6) e.target = made[e.id % made.length].id;
      }
      sim.emit({ e: 'fx', k: 'mirror', id: p.id, x: p.x, z: p.z });
      ok = true;
      break;
    }
    case 'charm': {
      const tgt = aim(ab.range);
      if (!tgt) { sim.toast(p, 'No target in range', 'warn'); return; }
      const dur = ab.dur + 3 * (b.thrall || 0);
      if (tgt.t === 'p') beguile(sim, tgt, 1.5);
      else if (tgt.t === 'm' && !tgt.boss && !tgt.keeper) {
        const secs = tgt.elite ? dur / 2 : dur;
        tgt.ally = { ownerId: p.id, houseId: p.houseId, faction: p.faction, until: sim.time + secs, charm: true };
        tgt.faction = p.faction;
        tgt.target = null; tgt.threat = {}; tgt.leash = false;
        sim.emit({ e: 'fx', k: 'charm', id: tgt.id, x: tgt.x, z: tgt.z });
      } else { sim.toast(p, 'It will not listen', 'warn'); return; }
      face(sim, p, tgt);
      ok = true;
      break;
    }
    case 'summon': {
      const n = ab.n + (ab.pet === 'spirit_wolf' ? b.packleader || 0 : ab.pet === 'hound' ? b.kennelmaster || 0 : 0);
      for (let i = 0; i < n; i++) {
        const a = p.rot + Math.PI + (i - (n - 1) / 2) * 0.9;
        const m = summon(sim, p, ab.pet, p.x + Math.sin(a) * 1.8, p.z + Math.cos(a) * 1.8, ab.dur * longer);
        if (ab.taunt) for (const e of sim.near(m.x, m.z, ab.taunt)) if (e.t === 'm' && !e.ally && !e.boss && !e.dead && (!e.owners || e.owners.has(p.houseId))) e.target = m.id;
      }
      sim.emit({ e: 'fx', k: ab.pet === 'bear' ? 'bear' : 'pack', id: p.id, x: p.x, z: p.z });
      ok = true;
      break;
    }
  }
  if (ok) {
    p.ap -= cost;
    if (spare) p.spare[ab.key] = ab.cd * cdMul;
    else p.cds[idx] = ab.cd * cdMul;
    p.inCombat = sim.time;
    sim.emit({ e: 'cast', id: p.id, k: ab.key, x: p.x, z: p.z });
  }
}

export function tickTraps(sim) {
  for (const tr of sim.traps) {
    if (!sim.ents.has(tr.id)) { sim.traps.delete(tr); continue; }
    tr.ttl -= DT;
    tr.arm -= DT;
    if (tr.ttl <= 0 || tr.owner.dead) { sim.ents.delete(tr.id); sim.traps.delete(tr); continue; }
    if (tr.arm > 0) continue;
    for (const e of sim.near(tr.x, tr.z, 1.5)) {
      if (!hostile(sim, tr.owner, e)) continue;
      const o = outgoing(sim, tr.owner, e, tr.owner.power * tr.mult, true);
      damage(sim, tr.owner, e, o.amt, { crit: o.crit });
      e.rootT = Math.max(e.rootT || 0, tr.root);
      sim.emit({ e: 'fx', k: 'trap', x: tr.x, z: tr.z });
      sim.ents.delete(tr.id);
      sim.traps.delete(tr);
      break;
    }
  }
}

/** @param {any} sim @param {any} p @param {number[]|null} [dir] world direction (a flick); else the stick's */
export function dodge(sim, p, dir = null) {
  if (p.dead || p.dodgeCd > 0 || p.rootT > 0) return;
  let dx = dir ? dir[0] : p.input.mx, dz = dir ? dir[1] : p.input.mz;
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


/**
 * Call a creature to a player's side: it follows them, fights what they
 * fight, and fades when its time is up.
 */
export function summon(sim, p, type, x, z, dur) {
  const m = sim.spawnMonster({ type, x, z, lvl: p.level, n: 1 }, p.level, { spread: 0 });
  const d = MONSTERS[type];
  m.ally = { ownerId: p.id, houseId: p.houseId, faction: p.faction, until: sim.time + dur, charm: false };
  m.faction = p.faction;
  m.summoned = true;
  m.inst = p.inst || null;
  m.r = d.r;
  const ursine = 1 + 0.3 * (p.boons.ursine || p.boons.fangs || 0);
  if (type === 'spirit_wolf' || type === 'hound') { m.maxHp = m.hp = Math.round(p.maxHp * 0.35); m.dmg = p.power * 0.42 * ursine; }
  else if (type === 'bear' || type === 'mastiff') { m.maxHp = m.hp = Math.round(p.maxHp * 0.95); m.dmg = p.power * 0.75 * ursine; m.armor = p.armor * 1.5; }
  m.home = { x: m.x, z: m.z };
  return m;
}

/** Burning ground (Rain of Cinders): hurts foes standing in it twice a second. */
export function tickZones(sim) {
  if (!sim.zones.size) return;
  const t = sim.time;
  for (const z of [...sim.zones]) {
    const owner = z.owner;
    if (t >= z.until || !owner || owner.dead) { sim.zones.delete(z); sim.ents.delete(z.id); continue; }
    if (t < z.next) continue;
    z.next = t + 0.5;
    for (const e of foesIn(sim, owner, z.x, z.z, z.r)) {
      const o = outgoing(sim, owner, e, owner.power * z.mult, true);
      damage(sim, owner, e, o.amt, { crit: o.crit, dot: true });
    }
  }
}
