// @ts-check
// Stats, targeting, autobattle, damage, abilities, projectiles and traps.
import { DT, SIGHT_RANGE } from '../constants.js';
import { gearStats, ITEMS } from '../data/items.js';
import { ABILITY_BY_KEY, AFFINITIES, DODGE, blinkDur, baseStats, MOVE_SPEED, MELEE_RANGE, RANGED_RANGE, effectiveLoadout, cleanLoadout, abilityPool, apCost, AP_MAX, knows, xpToNext } from '../data/progression.js';
import { MONSTERS } from '../data/monsters.js';
import { isWarded } from '../zones.js';
import { own } from './guard.js';
import { harvest, autoLoot } from './economy.js';
import * as fury from './fury.js';
import * as specials from './specials.js';
import * as arts from './arts.js';
import { omenIs, OMEN_K } from './omens.js';

const dist = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);

/** The three abilities in an heir's arc right now. */
export function loadoutOf(p) {
  return effectiveLoadout(p.faction, p.house.loadout, p.level, p.affinity || null, p.house.relics || []);
}

/** Does this heir know the ability yet (its level, or a relic page the House found)? */
export const heirKnows = (p, ab) => knows(ab, p.level, p.house.relics || []);

/** Is `e` a player hidden under the Moonlit Veil? */
export const veiled = (sim, e) => !!e && e.t === 'p' && e.veilUntil > sim.time;

/** Movement factor from slowing ground (cauldrons, caltrops). */
export const slowK = (sim, e) => (e.slowUntil > sim.time ? e.slowK || 1 : 1);

/** Slow a foe for a moment (it keeps the strongest slow it is under). */
export function slow(sim, e, k, secs) {
  if (!e || e.t === 'b' || e.boss) return;
  if (!(e.slowUntil > sim.time) || k < (e.slowK || 1)) e.slowK = k;
  e.slowUntil = Math.max(e.slowUntil || 0, sim.time + secs);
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
  if (!heirKnows(p, ab)) return { ok: false, msg: `${ab.name} comes at level ${ab.lvl}${ab.relic ? ', or sooner if your House finds its page in a delve' : ''}` };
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

/** How far gear alone can push move speed, AP regen and the dodge cooldown. */
export const SWIFT_CAP = 0.2, WIT_CAP = 0.35, NIMBLE_CAP = 0.35, WARM_CAP = 0.6;

/** Recompute derived player stats from level, gear, boons, perks. */
export function recalc(sim, p) {
  const b = p.boons, perks = p.house.perks;
  const base = baseStats(p.level);
  let hp = base.hp, power = base.power, armor = base.armor, crit = 0.05;
  let kind = 'ranged', interval = 1.1, range = RANGED_RANGE;
  // gear's quieter gifts: a little life back from each blow, thorns, a lighter step
  let leech = 0, thorns = 0, swift = 0, wit = 0, nimble = 0, warm = 0, grip = 0, dark = 0;
  const w = p.equip.weapon;
  if (w) {
    const s = gearStats(w, p.level);
    power += s.pow;
    crit += s.crit; leech += s.leech; thorns += s.thorns; swift += s.swift;
    kind = ITEMS[w.k].kind;
    if (kind === 'melee') { interval = 0.85; range = MELEE_RANGE; }
  }
  // a save from before hats and boots has no such keys: missing reads as empty
  for (const slot of ['armor', 'trinket', 'hat', 'boots']) {
    const it = p.equip[slot];
    if (!it) continue;
    const s = gearStats(it, p.level);
    armor += s.arm; hp += s.hp; crit += s.crit;
    leech += s.leech; thorns += s.thorns; swift += s.swift;
    wit += s.wit; nimble += s.nimble;
    warm += s.warm; grip += s.grip; dark += s.dark;
  }
  hp *= 1 + 0.12 * (b.vigor || 0);
  hp *= 1 + 0.06 * (perks.hardy || 0);
  if (p.affinity === 'templar') hp *= 1.15;
  else if (p.affinity === 'hexguard') hp *= 1.1;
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
  p.speed = MOVE_SPEED * (1 + 0.07 * (b.swift || 0) + Math.min(SWIFT_CAP, swift));
  // a hat's wit: AP comes back faster; boots' nimbleness: the dodge is ready sooner
  p.apRegen = 1 + Math.min(WIT_CAP, wit);
  p.dodgeMax = DODGE.cd * (1 - Math.min(NIMBLE_CAP, nimble));
  p.gearLeech = Math.min(0.12, leech);
  p.gearThorns = Math.min(0.35, thorns);
  // rev10: warmth slows the cold on a pass, grip holds on ice, dark is metres of sight below
  p.gearWarm = Math.min(WARM_CAP, warm);
  p.gearGrip = grip > 0;
  p.gearDark = dark;
  p.maxAp = AP_MAX + 20 * (b.wellspring || 0);
  p.ap = Math.min(p.maxAp, p.ap ?? p.maxAp);
  p.invDirty = true;
}

/** AP comes back over time, faster out of a fight, and with every blow you land. */
export function tickAp(sim, p) {
  if (p.ap >= p.maxAp) return;
  const calm = sim.time - p.inCombat > 4;
  const rate = (calm ? 9 : 4) * (1 + 0.25 * (p.boons.wellspring || 0)) * (p.apRegen || 1);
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
      if (!hostile(sim, p, e) || veiled(sim, e)) continue;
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
export function face(sim, p, tgt) {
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
  if (tgt && (!hostile(sim, p, tgt) || dist(p, tgt) - (tgt.r || 0) > maxD || veiled(sim, tgt))) {
    p.target = null; p.manual = false; tgt = null;
  }
  // under the veil, or deep in a Deadeye aim, nothing is picked for you: a tap
  // on a foe is how you strike out of the veil
  const hush = (veiled(sim, p) || p.aimShot) && !p.manual;
  if (hush && tgt) { p.target = null; tgt = null; }
  const auto = p.autoOn && !p.idle && !hush;
  if (!tgt && auto) {
    tgt = pickTarget(sim, p);
    p.target = tgt ? tgt.id : null;
  }
  p.approach = null;
  // nothing to fight: autobattle walks over to pick up your own kill loot,
  // and Gather to any loot you may take (rev27), idle or not
  if (!tgt) { if ((auto || (p.gatherOn && !hush)) && !p.bot) autoLoot(sim, p); else p.lootAim = null; return; }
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
  if (p.broomUntil > sim.time || p.aimShot) return;
  const tgt = sim.getEnt(p.target);
  if (!tgt || !hostile(sim, p, tgt)) return;
  if (dist(p, tgt) > p.range + (tgt.r || 0.5)) return;
  unveil(sim, p);
  p.atkCd = p.atkInterval / (p.empowerUntil > sim.time ? 1 + (p.empowerHaste || 0) : 1);
  p.atkCd /= fury.hasteMul(sim, p);
  // Quickdraw: faster hands, and AP with every shot
  const quick = p.quickUntil > sim.time;
  if (quick) p.atkCd /= 1 + (p.quickK || 0);
  p.ap = Math.min(p.maxAp, p.ap + 2.5 + (quick ? p.quickAp || 0 : 0));
  face(sim, p, tgt);
  p.inCombat = sim.time;
  const base = p.power * (p.kind === 'melee' ? 1.15 : 1) * sim.rng.range(0.9, 1.1);
  if (p.kind === 'melee') {
    const o = outgoing(sim, p, tgt, base);
    sim.emit({ e: 'swing', id: p.id, x: p.x, z: p.z });
    damage(sim, p, tgt, o.amt, { melee: true, crit: o.crit, basic: true });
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
  // the Slayer presses a foe that bleeds from their blows
  if (p.affinity === 'slayer' && bleedingFrom(sim, tgt, p)) amt *= 1.1;
  if (p.empowerUntil > sim.time) amt *= 1 + (p.empowerDmg || 0);
  // under a Lodge Standard
  if (p.standUntil > sim.time) amt *= 1 + (p.standDmg || 0);
  // the first strike out of the Moonlit Veil
  if (p.ambushUntil > sim.time) { amt *= 2; p.ambushUntil = 0; }
  // Wither: the caster's next ability on it does double
  if (isAbility && tgt.witherBy === p.id && tgt.witherUntil > sim.time) { amt *= 2; tgt.witherUntil = 0; tgt.witherBy = null; }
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
        let raw = pr.raw;
        // Executioner's Shot: twice as hard on a foe that is low, and harder still if it bleeds
        if (pr.exec) {
          const frac = tgt.maxHp ? tgt.hp / tgt.maxHp : 1;
          if (frac < pr.exec) raw *= 2;
          if (bleedingFrom(sim, tgt, owner)) raw *= 1.25;
        }
        const o = outgoing(sim, owner, tgt, raw, !!pr.ability);
        const done = damage(sim, owner, tgt, o.amt, { crit: o.crit, basic: !pr.ability });
        if (pr.bleed && done > 0 && !tgt.dead) addBleed(sim, tgt, pr.bleed, pr.bleedDur, owner);
        if (pr.leech && done > 0) heal(sim, owner, done * pr.leech);
        if (pr.root && !tgt.dead) { tgt.rootT = Math.max(tgt.rootT || 0, pr.root); if (tgt.t === 'p') { tgt.dashT = 0; tgt.recallT = 0; } sim.emit({ e: 'fx', k: 'bolas', x: tgt.x, z: tgt.z }); }
        if (pr.kind === 'stake') sim.emit({ e: 'fx', k: 'stake', x: tgt.x, z: tgt.z });
      } else {
        damage(sim, owner, tgt, pr.raw, { drain: pr.drain, basic: true });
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

/** A bleed: harm over time that also marks the foe as bleeding from `src` (the Slayer's mark). */
export function addBleed(sim, tgt, total, dur, src) {
  if (!tgt || tgt.dead || tgt.t === 'b' || !(total > 0)) return;
  addDot(tgt, total, dur, src);
  markBleed(sim, tgt, src, dur);
}
/** Mark a foe as bleeding from `src` for `secs` (bleeds and caltrops). */
function markBleed(sim, tgt, src, secs) {
  if (!src || tgt.t === 'b') return;
  if (tgt.bleedBy !== src.id || !(tgt.bleedUntil > sim.time)) tgt.bleedBy = src.id;
  if (tgt.bleedBy === src.id) tgt.bleedUntil = Math.max(tgt.bleedUntil || 0, sim.time + secs);
}
/** Is this foe bleeding from `p`'s blows? */
export const bleedingFrom = (sim, tgt, p) => tgt.bleedBy === p.id && tgt.bleedUntil > sim.time;

/**
 * The Hexguard's guard against a blow: 4% less harm for each foe close by that
 * is fighting them (up to five), and 30% less under the Cursed Mantle.
 */
function hexguardTaken(sim, tgt, src, o) {
  let k = 1;
  let n = 0;
  for (const e of sim.near(tgt.x, tgt.z, 6)) {
    if (e.dead || e === tgt || Math.hypot(e.x - tgt.x, e.z - tgt.z) > 6) continue;
    if ((e.t === 'm' && !e.ally && e.target === tgt.id) || (e.t === 'p' && e.faction !== tgt.faction && e.target === tgt.id)) if (++n >= 5) break;
  }
  k *= 1 - 0.04 * n;
  if (tgt.mantleUntil > sim.time) {
    k *= 1 - (tgt.mantleDr || 0);
    // whatever strikes the mantle rots
    if (src && src !== tgt && !src.dead && !o.dot && !o.thorns && src.t !== 'b' && sim.time - (src.mantleRotT || -9) > 0.5) {
      src.mantleRotT = sim.time;
      addDot(src, tgt.power * (tgt.mantleRot || 0), 3, tgt);
    }
  }
  return k;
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
  // rev10: a thing gone under the floor or the water (the caves) can't be struck
  if (tgt.t === 'm' && tgt.under > t) { sim.emit({ e: 'miss', id: tgt.id, x: tgt.x, z: tgt.z }); return 0; }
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
  // rev16 omen, Blood Moon: the valley's monsters bite harder past the havens
  if (src && src.t === 'm' && !src.ally && tgt.t === 'p' && tgt.rel > 0 && omenIs(sim, 'bloodmoon')) amt *= OMEN_K.bloodDmg;
  if (!o.raw) {
    const lvl = src?.level ?? 1;
    amt *= 1 - tgt.armor / (tgt.armor + 40 + 8 * lvl);
  }
  if (tgt.t === 'p') {
    amt *= 1 - 0.08 * (tgt.boons.stonehide || 0);
    if (tgt.affinity === 'templar') amt *= 0.9;
    else if (tgt.affinity === 'hexguard') amt *= hexguardTaken(sim, tgt, src, o);
    if (tgt.linger > 0) amt *= 0.5;
    if (tgt.weakUntil > t && !(tgt.oathUntil > t)) amt *= 1.25;
    amt *= fury.takenMul(sim, tgt);
  }
  // a creature running with the White Hart
  if (src && src.hartUntil > t) amt *= 1.25;
  amt = arts.takenArt(sim, src, tgt, amt, o);
  if (tgt.dead) return 0;
  amt = Math.max(1, amt);
  let absorbed = 0;
  if (tgt.shield > 0) {
    absorbed = Math.min(tgt.shield, amt);
    tgt.shield -= absorbed;
    amt -= absorbed;
  }
  // Revenant's Oath: nothing brings them below 1
  if (tgt.t === 'p' && tgt.oathUntil > t && tgt.hp - amt < 1) amt = Math.max(0, tgt.hp - 1);
  tgt.hp -= amt;
  tgt.lastHit = t;
  // the Hexguard keeps count of what they soak, for Black Reckoning
  if (tgt.t === 'p' && tgt.affinity === 'hexguard' && src && src !== tgt) {
    tgt.soak = (tgt.soak || []).filter((s) => t - s.t < 6);
    tgt.soak.push({ t, a: amt + absorbed });
  }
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
      // the Slayer's critical hits open a bleed
      if (o.crit && !o.dot && src.affinity === 'slayer') addBleed(sim, tgt, (amt + absorbed) * 0.4, 4, src);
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
  // a plain weapon blow (not an ability or a tick): the screen keeps it small
  if (o.basic) ev.b = 1;
  sim.emit(ev);
  arts.afterBlow(sim, src, byP, tgt, amt + absorbed, o);
  // Wrath and Zeal fill from blows landed and taken
  fury.onBlow(sim, src, byP, tgt, amt + absorbed, o);
  // rev10: the cold, noise below ground, monsters' own on-hit effects
  specials.onBlow(sim, src, byP, tgt, amt + absorbed, o);
  if (tgt.hp <= 0) {
    sim.kill(tgt, owner && !owner.dead ? owner : src);
    if (tgt.dead) ev.k = 1;
    fury.afterKill(tgt);
  }
  return amt;
}

/** A tank's call: creatures within r (not the great ones) turn on `p`. Challenge and the Cursed Mantle. */
function drawFoes(sim, p, r) {
  for (const e of sim.near(p.x, p.z, r)) {
    if (e.t !== 'm' || e.dead || e.boss || e.ally || !hostile(sim, p, e) || dist(e, p) > r) continue;
    e.target = p.id; e.leash = false;
    e.threat[p.id] = (e.threat[p.id] || 0) + p.power;
  }
}

/** Foes in a circle that `p` may legally hurt. */
export function foesIn(sim, p, x, z, r) {
  const out = sim.near(x, z, r + 1).filter((e) => e !== p && hostile(sim, p, e) && Math.hypot(e.x - x, e.z - z) <= r + (e.r || 0.5));
  for (const b of sim.bastions) if (hostile(sim, p, b) && Math.hypot(b.x - x, b.z - z) <= r + b.r) out.push(b);
  return out;
}

/** The abilities an heir knows but has not slotted: the quick button and its radial. */
export function spareAbilities(p) {
  const slotted = loadoutOf(p);
  return abilityPool(p.faction, p.affinity).filter((a) => heirKnows(p, a) && !slotted.includes(a));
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
  if (p.broomUntil > sim.time && ab.kind !== 'broom') { sim.toast(p, 'Not while you ride the broom', 'warn'); return; }
  if (p.aimShot) { sim.toast(p, 'You are taking aim', 'warn'); return; }
  const cost = apCost(ab);
  if ((p.ap ?? 0) < cost) { if (sim.time - (p.apWarn || -9) > 1.5) { p.apWarn = sim.time; sim.toast(p, `Not enough AP for ${ab.name}`, 'warn'); } return; }
  const b = p.boons;
  const cdMul = 1 / (1 + 0.12 * (b.focus || 0));
  const aff = (1 + 0.06 * (p.house.perks.affinity || 0)) * (AFFINITIES[p.affinity]?.role === 'support' && (ab.kind === 'heal' || ab.kind === 'shield' || ab.kind === 'mend' || ab.kind === 'leechcraft' || ab.kind === 'bell') ? 1.25 : 1);
  const wide = p.affinity === 'warlock' ? 1.15 : 1;
  const longer = AFFINITIES[p.affinity]?.role === 'wild' ? 1.3 : 1;
  /** the target an aimed ability goes for: yours, or the nearest foe in range */
  const aim = (range) => {
    let tgt = p.target != null ? sim.getEnt(p.target) : null;
    if (!tgt || !hostile(sim, p, tgt) || dist(p, tgt) > range + (tgt.r || 0)) tgt = foesIn(sim, p, p.x, p.z, range).sort((a, c) => dist(p, a) - dist(p, c))[0];
    return tgt || null;
  };
  let ok = false;
  /** a cooldown other than the ability's own (Waystep's first press) */
  let cdOver = -1, apOver = -1;
  if (ab.kind !== 'veil') unveil(sim, p);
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
      const [dx, dz] = blinkDir(ab, p.input.mx, p.input.mz, p.rot, p, p.target != null ? sim.getEnt(p.target) : null);
      if (ab.root) {
        for (const e of foesIn(sim, p, p.x, p.z, ab.r)) if (e.t !== 'b') e.rootT = Math.max(e.rootT || 0, ab.root);
      }
      sim.emit({ e: 'fx', k: 'blink', id: p.id, x: p.x, z: p.z, r: ab.root ? ab.r : 0, col: ab.back ? 'smoke' : 'crow' });
      // rev26: the heir is gone for the flight (a flock of crows, a roll of
      // smoke) and untouchable the whole way, then stands again where it lands
      const dur = blinkDur(ab);
      p.dashVx = dx * (ab.dist / dur);
      p.dashVz = dz * (ab.dist / dur);
      p.dashT = dur;
      p.formUntil = sim.time + dur;
      p.iframes = Math.max(p.iframes, ab.iframes, dur + 0.05);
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
      const dur = ab.dur + 4 * (b.devotion || b.fervor || 0);
      for (const m of sim.partyMembers(p)) {
        if (m.dead || dist(m, p) > ab.r) continue;
        m.empowerUntil = sim.time + dur; m.empowerDmg = ab.dmg; m.empowerHaste = ab.haste;
        sim.emit({ e: 'fx', k: ab.fx || 'covenant', id: m.id, x: m.x, z: m.z });
      }
      ok = true;
      break;
    }
    case 'taunt': {
      drawFoes(sim, p, ab.r);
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
      sim.emit({ e: 'fx', k: ab.pet === 'bear' ? 'bear' : 'pack', id: p.id, x: p.x, z: p.z, col: AFFINITIES[p.affinity]?.color });
      ok = true;
      break;
    }
    case 'mantle': {
      // creatures near turn on you, and the curses close round you
      drawFoes(sim, p, ab.r);
      const sh = b.shroud || 0;
      p.mantleUntil = sim.time + ab.dur + 2 * sh;
      p.mantleDr = Math.min(0.5, ab.dr + 0.1 * sh);
      p.mantleRot = ab.rot * aff;
      sim.emit({ e: 'fx', k: 'mantle', id: p.id, x: p.x, z: p.z, r: ab.r });
      ok = true;
      break;
    }
    case 'reckoning': {
      const soaked = (p.soak || []).filter((s) => sim.time - s.t < ab.within).reduce((n, s) => n + s.a, 0);
      const foes = foesIn(sim, p, p.x, p.z, ab.r);
      if (!foes.length) { sim.toast(p, 'No foe close enough', 'warn'); return; }
      const k = 1 + 0.3 * (b.spite || 0);
      // the soaked part is capped, so a near-death Hexguard is not a bomb
      const hit = (p.power * ab.mult + Math.min(soaked, p.maxHp * 0.6) * ab.take) * k;
      for (const e of foes) {
        const o = outgoing(sim, p, e, hit, true);
        damage(sim, p, e, o.amt, { crit: o.crit });
      }
      heal(sim, p, soaked * ab.mend * k * aff);
      p.soak = [];
      sim.emit({ e: 'fx', k: 'reckoning', x: p.x, z: p.z, r: ab.r });
      ok = true;
      break;
    }
    case 'serrate': {
      const tgt = aim(ab.range);
      if (!tgt) { sim.toast(p, 'No target in range', 'warn'); return; }
      fire(sim, p, tgt, p.power * ab.mult, 'barb', { ability: true, spd: 22, bleed: p.power * ab.bleed * (1 + 0.4 * (b.barbs || 0)), bleedDur: ab.dur });
      face(sim, p, tgt);
      ok = true;
      break;
    }
    case 'execute': {
      const tgt = aim(ab.range);
      if (!tgt) { sim.toast(p, 'No target in range', 'warn'); return; }
      fire(sim, p, tgt, p.power * ab.mult, 'stake', { ability: true, spd: 30, exec: ab.low + 0.1 * (b.headsman || 0) });
      face(sim, p, tgt);
      ok = true;
      break;
    }
    // ── the long road (levels 12-23) and the relics ──
    case 'broom': {
      if (p.rootT > 0) { sim.toast(p, 'You are rooted', 'warn'); return; }
      p.broomUntil = sim.time + ab.dur;
      p.broomK = ab.speed;
      p.recallT = 0; p.travelTo = null; p.gatherT = 0; p.gatherId = null;
      sim.emit({ e: 'fx', k: 'broom', id: p.id, x: p.x, z: p.z });
      ok = true;
      break;
    }
    case 'wither': {
      const tgt = aim(ab.range);
      if (!tgt || tgt.t === 'b') { sim.toast(p, 'No target in range', 'warn'); return; }
      tgt.witherBy = p.id;
      tgt.witherUntil = sim.time + ab.dur;
      sim.emit({ e: 'fx', k: 'mark', x: tgt.x, z: tgt.z, r: 1.4, col: 'curse' });
      face(sim, p, tgt);
      ok = true;
      break;
    }
    case 'cauldron':
    case 'caltrops': {
      const ahead = ab.ahead || 0;
      const x = p.x + Math.sin(p.rot) * ahead, z = p.z + Math.cos(p.rot) * ahead;
      const mine = [...sim.zones].filter((e) => e.owner === p && e.k === ab.kind);
      for (const old of mine) { sim.zones.delete(old); sim.ents.delete(old.id); }
      const zn = { id: sim.id(), t: 'zone', k: ab.kind, x, z, r: ab.r, owner: p, until: sim.time + ab.dur, next: sim.time + 0.2, mult: ab.mult || 0, heal: (ab.frac || 0) * aff, slow: ab.slow, inst: p.inst || null };
      sim.ents.set(zn.id, zn);
      sim.zones.add(zn);
      ok = true;
      break;
    }
    case 'familiar': {
      // the crow flies ahead of you: traps and veiled foes there are shown,
      // and below ground the dark lifts (the client draws that from the fx)
      const x = p.x + Math.sin(p.rot) * ab.ahead, z = p.z + Math.cos(p.rot) * ab.ahead;
      expose(sim, p, x, z, ab.r, ab.dur);
      expose(sim, p, p.x, p.z, ab.r * 0.6, ab.dur);
      sim.emit({ e: 'fx', k: 'familiar', id: p.id, x, z, r: ab.r, fx0: p.x, fz0: p.z });
      ok = true;
      break;
    }
    case 'veil': {
      p.veilUntil = sim.time + ab.dur;
      p.ambushUntil = 0;
      // whoever had eyes on you loses them
      for (const e of sim.near(p.x, p.z, 30)) {
        if (e.t === 'm' && e.target === p.id && !e.ally) { e.target = null; e.threat[p.id] = 0; }
        else if (e.t === 'p' && e.faction !== p.faction && e.target === p.id) { e.target = null; e.manual = false; }
      }
      sim.emit({ e: 'fx', k: 'veil', id: p.id, x: p.x, z: p.z });
      ok = true;
      break;
    }
    case 'raise': {
      const K = p.lastKill;
      if (!K || sim.time - K.t > ab.within || (K.inst || null) !== (p.inst || null) || Math.hypot(K.x - p.x, K.z - p.z) > 24) { sim.toast(p, 'Nothing fallen near to raise', 'warn'); return; }
      p.lastKill = null;
      const m = summon(sim, p, K.type, K.x, K.z, ab.dur * longer);
      m.raised = true;
      m.maxHp = m.hp = Math.round(m.maxHp * 0.8);
      sim.emit({ e: 'fx', k: 'raise', x: K.x, z: K.z });
      ok = true;
      break;
    }
    case 'bloodprice': {
      const price = p.maxHp * ab.frac;
      if (p.hp - price < 1) { sim.toast(p, 'Too weak to pay the price', 'warn'); return; }
      if (p.ap >= p.maxAp - 1) { sim.toast(p, 'Your AP is already full', 'info'); return; }
      p.hp -= price;
      p.ap = p.maxAp;
      sim.emit({ e: 'hit', id: p.id, amt: Math.round(price), crit: false, dot: true, x: p.x, z: p.z, pl: true });
      sim.emit({ e: 'fx', k: 'bloodprice', id: p.id, x: p.x, z: p.z });
      apOver = 0;
      ok = true;
      break;
    }
    case 'bolas': {
      const tgt = aim(ab.range);
      if (!tgt || tgt.t === 'b') { sim.toast(p, 'No target in range', 'warn'); return; }
      fire(sim, p, tgt, p.power * ab.mult, 'bolas', { ability: true, spd: 20, root: ab.root });
      face(sim, p, tgt);
      ok = true;
      break;
    }
    case 'brand': {
      const tgt = aim(ab.range);
      if (!tgt || tgt.t === 'b') { sim.toast(p, 'No target in range', 'warn'); return; }
      tgt.brandBy = p.id;
      tgt.brandUntil = sim.time + ab.dur;
      sim.emit({ e: 'fx', k: 'mark', x: tgt.x, z: tgt.z, r: 1.4, col: 'brand' });
      face(sim, p, tgt);
      ok = true;
      break;
    }
    case 'holywater': {
      const tgt = aim(ab.range);
      const at = tgt || p;
      const r = ab.r * wide;
      for (const m of sim.near(at.x, at.z, r + 1)) {
        if (m.t !== 'p' || m.dead || m.faction !== p.faction || (m.inst || null) !== (p.inst || null) || dist(m, at) > r) continue;
        heal(sim, m, m.maxHp * ab.frac * aff);
      }
      for (const e of foesIn(sim, p, at.x, at.z, r)) {
        const holy = (e.t === 'm' && MONSTERS[e.type]?.family === 'undead') || (e.t === 'p' && e.faction === 'witch') ? 1.6 : 1;
        const o = outgoing(sim, p, e, p.power * ab.mult * holy, true);
        damage(sim, p, e, o.amt, { crit: o.crit });
      }
      sim.emit({ e: 'fx', k: 'holywater', x: at.x, z: at.z, r });
      if (tgt) face(sim, p, tgt);
      ok = true;
      break;
    }
    case 'flare': {
      for (const e of sim.near(p.x, p.z, ab.r + 1)) {
        // the Gorb Mother and the keepers below have seen worse than a flare
        if (e.t === 'm' && !e.ally && !e.dead && !e.boss && !e.keeper && dist(e, p) <= ab.r) { e.blindUntil = sim.time + ab.dur; e.wind = 0; }
      }
      expose(sim, p, p.x, p.z, ab.r, 10);
      sim.emit({ e: 'fx', k: 'flare', x: p.x, z: p.z, r: ab.r });
      ok = true;
      break;
    }
    case 'grapple': {
      const tgt = aim(ab.range);
      if (!tgt || tgt.t === 'b') { sim.toast(p, 'No target in range', 'warn'); return; }
      const big = tgt.t === 'm' && (tgt.boss || tgt.keeper || tgt.elite || (MONSTERS[tgt.type]?.r || 0.5) > 0.9);
      const moving = Math.hypot(p.input.mx, p.input.mz) > 0.15;
      const d = dist(p, tgt);
      face(sim, p, tgt);
      if (moving || big) {
        if (p.rootT > 0) { sim.toast(p, 'You are rooted', 'warn'); return; }
        // fly to it, stopping just short
        const go = Math.max(0, d - (tgt.r || 0.5) - 1.1), dur = 0.22;
        p.dashVx = ((tgt.x - p.x) / (d || 1)) * (go / dur);
        p.dashVz = ((tgt.z - p.z) / (d || 1)) * (go / dur);
        p.dashT = dur;
        p.iframes = Math.max(p.iframes, 0.2);
        p.recallT = 0; p.travelTo = null; p.moveTo = null;
      } else {
        // reel it in, a step at a time so walls still hold it
        const want = (p.r || 0.5) + (tgt.r || 0.5) + 0.6;
        const steps = Math.ceil(Math.max(0, d - want) / 0.4);
        for (let i = 0; i < steps; i++) {
          const ox = tgt.x, oz = tgt.z, dd = dist(p, tgt);
          if (dd <= want) break;
          const k = Math.min(0.4, dd - want) / dd;
          tgt.x += (p.x - tgt.x) * k; tgt.z += (p.z - tgt.z) * k;
          if (tgt.t === 'p') sim.clampPlayer(tgt, ox, oz); else sim.unblock(tgt, ox, oz);
          if (Math.abs(tgt.x - ox) + Math.abs(tgt.z - oz) < 0.02) break;
        }
        tgt.rootT = Math.max(tgt.rootT || 0, 0.6);
        if (tgt.t === 'p') { tgt.dashT = 0; tgt.recallT = 0; }
      }
      sim.emit({ e: 'fx', k: 'hook', x: p.x, z: p.z, x2: tgt.x, z2: tgt.z });
      ok = true;
      break;
    }
    case 'deadeye': {
      const tgt = aim(ab.len);
      if (tgt) face(sim, p, tgt);
      p.aimShot = { at: sim.time + ab.aim, rot: tgt ? Math.atan2(tgt.x - p.x, tgt.z - p.z) : p.rot, tgt: tgt ? tgt.id : null, mult: ab.mult, len: ab.len, w: ab.w };
      p.moveTo = null; p.approach = null;
      sim.emit({ e: 'fx', k: 'aim', id: p.id, x: p.x, z: p.z, t: ab.aim });
      ok = true;
      break;
    }
    case 'lodestone': {
      let n = 0;
      for (const c of sim.caches) {
        if (!sim.ents.has(c.id) || Math.hypot(c.x - p.x, c.z - p.z) > ab.r * 2) continue;
        c.x = p.x; c.z = p.z; n++;
      }
      if (!p.inst) {
        const near = sim.nodes.filter((nd) => nd.ready && Math.hypot(nd.x - p.x, nd.z - p.z) <= ab.r).sort((a, c) => dist(p, a) - dist(p, c)).slice(0, ab.n);
        for (const nd of near) { harvest(sim, p, nd); n++; }
      }
      if (!n) { sim.toast(p, 'Nothing near to draw in', 'warn'); return; }
      sim.emit({ e: 'fx', k: 'lodestone', x: p.x, z: p.z, r: ab.r });
      ok = true;
      break;
    }
    case 'waystep': {
      const W = p.waystep;
      if (W && sim.time < W.until && (W.inst || null) === (p.inst || null)) {
        sim.emit({ e: 'fx', k: 'waystep', x: p.x, z: p.z });
        const ox = p.x, oz = p.z;
        p.x = W.x; p.z = W.z;
        sim.clampPlayer(p, ox, oz);
        p.waystep = null;
        p.dashT = 0; p.recallT = 0; p.travelTo = null; p.moveTo = null; p.approach = null;
        p.iframes = Math.max(p.iframes, 0.25);
        sim.emit({ e: 'fx', k: 'arrive', id: p.id, x: p.x, z: p.z });
        apOver = 0;
      } else {
        p.waystep = { x: p.x, z: p.z, until: sim.time + ab.within, inst: p.inst || null };
        sim.emit({ e: 'fx', k: 'waymark', x: p.x, z: p.z });
        sim.toast(p, 'Waystep marked. Use it again to step back here', 'info');
        cdOver = 1;
      }
      ok = true;
      break;
    }
    case 'oath': {
      p.oathUntil = sim.time + ab.dur;
      p.weakUntil = sim.time + ab.dur + ab.weak;
      sim.emit({ e: 'fx', k: 'oath', id: p.id, x: p.x, z: p.z });
      ok = true;
      break;
    }
    // rev18: the wider library and the callings' specials
    default:
      if (!arts.castArt(sim, p, ab, { aim, aff, wide, longer })) return;
      ok = true;
  }
  if (ok) {
    p.ap -= apOver >= 0 ? apOver : cost;
    const cd = cdOver >= 0 ? cdOver : ab.cd * cdMul;
    if (spare) p.spare[ab.key] = cd;
    else p.cds[idx] = cd;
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

/**
 * Which way a dash goes, as a unit vector: the way the thumb points (a flick
 * or the held stick); with no thumb, a step back from the foe you have
 * targeted; with neither, straight ahead the way the heir faces. Shared with
 * the client, which plays its own heir's dash the moment you ask for it.
 * @param {number} mx @param {number} mz the thumb, world space (0, 0 for none)
 * @param {number} rot facing @param {{x:number,z:number}} self @param {{x:number,z:number}|null} [foe]
 * @returns {[number, number]}
 */
export function dodgeDir(mx, mz, rot, self, foe = null) {
  let dx = mx, dz = mz;
  let m = Math.hypot(dx, dz);
  if (m < 0.15) {
    if (foe && Math.hypot(self.x - foe.x, self.z - foe.z) > 0.01) { dx = self.x - foe.x; dz = self.z - foe.z; }
    else { dx = Math.sin(rot); dz = Math.cos(rot); }
    m = Math.hypot(dx, dz) || 1;
  }
  return [dx / m, dz / m];
}

/**
 * Which way Crow Step or Smoke Step goes: the thumb's way; with no thumb,
 * ahead, or for one that leaps `back`, away from the foe (else straight
 * back). Shared with the client, as dodgeDir is.
 * @param {{back?:boolean}} ab @param {number} mx @param {number} mz @param {number} rot
 * @param {{x:number,z:number}} self @param {{x:number,z:number}|null} [foe]
 * @returns {[number, number]}
 */
export function blinkDir(ab, mx, mz, rot, self, foe = null) {
  return dodgeDir(mx, mz, ab.back ? rot + Math.PI : rot, self, ab.back ? foe : null);
}

/** @param {any} sim @param {any} p @param {number[]|null} [dir] world direction (a flick); else the stick's */
export function dodge(sim, p, dir = null) {
  if (p.dead || p.dodgeCd > 0 || p.rootT > 0) return;
  const tgt = p.target != null ? sim.getEnt(p.target) : null;
  const [dx, dz] = dodgeDir(dir ? dir[0] : p.input.mx, dir ? dir[1] : p.input.mz, p.rot, p, tgt && !tgt.dead ? tgt : null);
  const v = DODGE.dist / DODGE.dur;
  p.dashVx = dx * v;
  p.dashVz = dz * v;
  p.dashT = DODGE.dur;
  p.iframes = DODGE.iframes;
  // rev16 omen, Thin Veil: the dash comes back sooner
  p.dodgeCd = (p.dodgeMax || DODGE.cd) * (omenIs(sim, 'thinveil') ? OMEN_K.veil : 1);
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
  else if (type === 'white_hart') { m.maxHp = m.hp = Math.round(p.maxHp * 0.7); m.dmg = p.power * 0.6 * ursine; m.armor = p.armor; }
  else if (type === 'peregrine') { m.maxHp = m.hp = Math.round(p.maxHp * 0.4); m.dmg = p.power * 0.85 * ursine; m.armor = p.armor; }
  else if (type === 'spring_gun') { m.maxHp = m.hp = Math.round(p.maxHp * 0.45); m.dmg = p.power * 0.43; m.armor = p.armor * 1.5; }
  m.home = { x: m.x, z: m.z };
  return m;
}

/**
 * Ground that works on whoever stands in it, twice a second: burning cinders,
 * a bubbling cauldron (mends kin, slows foes), caltrops (slow and bleed).
 */
export function tickZones(sim) {
  arts.tickArts(sim);
  if (!sim.zones.size) return;
  const t = sim.time;
  for (const z of [...sim.zones]) {
    const owner = z.owner;
    if (t >= z.until || !owner || owner.dead) { sim.zones.delete(z); sim.ents.delete(z.id); arts.zoneEnd(sim, z); continue; }
    if (t < z.next) continue;
    z.next = t + 0.5;
    arts.zoneKin(sim, z);
    if (z.heal) {
      for (const m of sim.near(z.x, z.z, z.r + 1)) {
        if (m.t !== 'p' || m.dead || m.faction !== owner.faction || (m.inst || null) !== (z.inst || null) || Math.hypot(m.x - z.x, m.z - z.z) > z.r) continue;
        heal(sim, m, m.maxHp * z.heal);
      }
    }
    for (const e of foesIn(sim, owner, z.x, z.z, z.r)) {
      if (z.slow) slow(sim, e, z.slow, 0.7);
      arts.zoneFoe(sim, z, e);
      if (!z.mult) continue;
      if (z.k === 'caltrops') markBleed(sim, e, owner, 1);
      const o = outgoing(sim, owner, e, owner.power * z.mult, true);
      damage(sim, owner, e, o.amt, { crit: o.crit, dot: true });
    }
  }
}

/** Break the Moonlit Veil: the next blow within a moment lands twice as hard. */
export function unveil(sim, p) {
  if (!(p.veilUntil > sim.time)) return;
  p.veilUntil = 0;
  p.ambushUntil = sim.time + 1.8;
  sim.emit({ e: 'fx', k: 'unveil', id: p.id, x: p.x, z: p.z });
}

/**
 * Show what hides in a circle to `p`'s side: the other side's traps (for a
 * while) and anyone under the veil (the veil breaks, with no ambush).
 */
function expose(sim, p, x, z, r, secs) {
  for (const tr of sim.traps) {
    if (tr.faction === p.faction || Math.hypot(tr.x - x, tr.z - z) > r) continue;
    tr.shownTo = p.faction; tr.shownUntil = sim.time + secs;
  }
  for (const e of sim.near(x, z, r + 1)) {
    if (e.t === 'p' && e.faction !== p.faction && e.veilUntil > sim.time && Math.hypot(e.x - x, e.z - z) <= r) {
      e.veilUntil = 0; e.ambushUntil = 0;
      sim.emit({ e: 'fx', k: 'unveil', id: e.id, x: e.x, z: e.z });
      sim.toast(e, 'You have been seen', 'warn');
    }
  }
}

/** Deadeye: hold still while the aim settles, then the shot goes through the line. */
export function tickAim(sim, p) {
  const A = p.aimShot;
  if (!A) return;
  if (p.dead || p.dashT > 0 || Math.hypot(p.input.mx, p.input.mz) > 0.15 || p.beguileT > 0) {
    p.aimShot = null;
    if (!p.dead) sim.toast(p, 'You moved: the shot is spoiled', 'warn');
    return;
  }
  const tg = A.tgt != null ? sim.getEnt(A.tgt) : null;
  if (tg && hostile(sim, p, tg)) A.rot = Math.atan2(tg.x - p.x, tg.z - p.z);
  p.rot = A.rot;
  if (sim.time < A.at) return;
  p.aimShot = null;
  const dx = Math.sin(A.rot), dz = Math.cos(A.rot);
  const hit = [];
  for (const e of sim.near(p.x + dx * A.len / 2, p.z + dz * A.len / 2, A.len / 2 + 2)) {
    if (e === p || !hostile(sim, p, e)) continue;
    const vx = e.x - p.x, vz = e.z - p.z;
    const along = vx * dx + vz * dz, off = Math.abs(vx * dz - vz * dx);
    if (along > 0 && along <= A.len + (e.r || 0.5) && off <= A.w + (e.r || 0.5)) hit.push(e);
  }
  for (const b of sim.bastions) {
    if (!hostile(sim, p, b)) continue;
    const vx = b.x - p.x, vz = b.z - p.z, along = vx * dx + vz * dz;
    if (along > 0 && along <= A.len + b.r && Math.abs(vx * dz - vz * dx) <= A.w + b.r) hit.push(b);
  }
  for (const e of hit) {
    const o = outgoing(sim, p, e, p.power * A.mult, true);
    damage(sim, p, e, o.amt, { crit: o.crit });
  }
  p.inCombat = sim.time;
  sim.emit({ e: 'fx', k: 'deadeye', x: p.x, z: p.z, x2: p.x + dx * A.len, z2: p.z + dz * A.len });
}

/**
 * Something died: pay out a Bounty Brand on it, and remember it for Grave
 * Rise. Called before the death is settled.
 */
export function onKill(sim, victim, credit) {
  const t = sim.time;
  if (victim.brandUntil > t && victim.brandBy != null) {
    const h = sim.getEnt(victim.brandBy);
    if (h && h.t === 'p' && !h.dead && Math.hypot(h.x - victim.x, h.z - victim.z) < 40) {
      const gold = Math.round(6 + 3 * (victim.level || h.level));
      h.bag.gold += gold;
      h.ledger.gold += gold;
      sim.grantXp(h, xpToNext(Math.min(h.level, 24)) * 0.04);
      h.ap = h.maxAp;
      h.invDirty = true;
      sim.emit({ e: 'gain', to: h.id, gold, got: ['bounty paid'], x: victim.x, z: victim.z });
      sim.emit({ e: 'fx', k: 'loot', x: victim.x, z: victim.z });
    }
    victim.brandUntil = 0;
  }
  if (victim.t === 'm' && credit && credit.t === 'p' && !victim.summoned && !victim.boss && !victim.elite && !victim.keeper && !victim.rname && !victim.ally && !MONSTERS[victim.type]?.pet) {
    credit.lastKill = { type: victim.type, x: victim.x, z: victim.z, t, inst: victim.inst || null };
  }
}
