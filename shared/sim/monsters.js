// @ts-check
// Monster spawning, AI, the Gorb Mother raid boss, lair elites, and kill
// rewards. Monsters nobody is near sleep, so a big valley stays cheap.
import { markKill } from './lineage.js';
import { DT } from '../constants.js';
import { MONSTERS, monsterStats, MONSTER_RESPAWN, BOSS_RESPAWN } from '../data/monsters.js';
import { damage, fire, tickDots, heal, allyHostile, beguile, veiled, slowK, onKill } from './combat.js';
import * as eco from './economy.js';
import * as lairs from './lairs.js';
import * as quests from './quests.js';
import * as daily from './daily.js';
import * as delves from './delves.js';
import * as caves from './caves.js';
import * as revenants from './revenants.js';
import * as talk from './talk.js';
import * as specials from './specials.js';
import { dazed, petAura } from './arts.js';

const dist = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);

/**
 * Coarse cells (32 m) used to decide which monsters are awake. The key stays
 * one-to-one for any x (the z part is always 0..1023), so the Deeps far west
 * of the valley (x down to about -7600) sleep and wake like the valley.
 */
const WAKE_CELL = 32;
const wakeKey = (x, z) => (Math.floor(x / WAKE_CELL) + 64) * 1024 + (Math.floor(z / WAKE_CELL) + 512);

export function spawnAll(sim) {
  for (const sp of sim.world.spawns) for (let i = 0; i < sp.n; i++) spawnOne(sim, sp);
  const w = sim.world.warren;
  sim.bossSpawn = { id: -1, type: 'gorb_mother', x: w.x, z: w.z, lvl: 25, n: 1, boss: true };
  spawnOne(sim, sim.bossSpawn);
}

/**
 * @param {any} sim @param {any} sp spawn point @param {number} [level]
 * @param {{owners?:Set<string>, lairId?:number, leash?:number, spread?:number}} [o]
 */
export function spawnOne(sim, sp, level = sp.lvl, o = {}) {
  const d = MONSTERS[sp.type];
  const st = monsterStats(sp.type, level);
  const ang = sim.rng.range(0, Math.PI * 2), rr = sp.boss ? 0 : o.spread ?? sim.rng.range(0, 3);
  const m = {
    id: sim.id(), t: 'm', type: sp.type, family: d.family, level,
    x: sp.x + Math.cos(ang) * rr, z: sp.z + Math.sin(ang) * rr, rot: sim.rng.range(0, 6.28), r: d.r,
    hp: st.maxHp, maxHp: st.maxHp, dmg: st.dmg, armor: st.armor,
    home: { x: sp.x, z: sp.z }, spawn: sp,
    target: null, threat: {}, atkCd: 0, wind: 0, wx: 0, wz: 0, rootT: 0, dots: [],
    wanderAt: 0, wx2: sp.x, wz2: sp.z, leash: false, boss: !!d.boss, elite: !!d.elite, summonAt: 0, enraged: false, moving: false,
    asleep: false,
    owners: o.owners || null, lairId: o.lairId ?? null, leashR: o.leash ?? (d.boss ? 13 : 20),
  };
  sim.ents.set(m.id, m);
  sim.monsters.add(m);
  // new arrivals think from their first tick; the wake pass sorts them out
  if (sim.awake) sim.awake.push(m);
  return m;
}

export function tickRespawns(sim) {
  if (!sim.respawns.length) return;
  const t = sim.time;
  sim.respawns = sim.respawns.filter((r) => {
    if (r.at > t) return true;
    spawnOne(sim, r.sp);
    if (r.sp.boss) sim.feedLine('The Gorb Mother stirs in the Warren again', 'boss');
    return false;
  });
}

/** Every second, mark the coarse cells near any live player as awake. */
export function tickWake(sim) {
  if (sim.tickN % 20 !== 1 && sim.wake) return;
  const set = new Set();
  for (const p of sim.players) {
    if (p.dead) continue;
    const cx = Math.floor(p.x / WAKE_CELL), cz = Math.floor(p.z / WAKE_CELL);
    for (let i = -2; i <= 2; i++) for (let j = -2; j <= 2; j++) set.add((cx + i + 64) * 1024 + (cz + j + 512));
  }
  sim.wake = set;
  const awake = [];
  for (const m of sim.monsters) {
    const was = m.asleep;
    // rev10: a dormant monster (a pass keeper by day) sleeps whoever is near
    m.asleep = !!m.dormant || (!m.boss && !m.owners && !m.ally && !set.has(wakeKey(m.x, m.z)));
    if (m.asleep && !was) {
      // nobody is watching: tidy up and go home
      m.x = m.home.x; m.z = m.home.z; m.hp = m.maxHp; m.target = null; m.threat = {}; m.leash = false; m.dots = []; m.wind = 0; m.moving = false;
    }
    if (!m.asleep) awake.push(m);
  }
  sim.awake = awake;
}

function moveToward(sim, m, x, z, speed, stop = 0) {
  if (m.rootT > 0) return;
  const d0 = Math.hypot(x - m.x, z - m.z);
  if (d0 <= stop || d0 < 0.01) { m.moving = false; return; }
  // below ground, walk the passages instead of into the rock
  if (m.inst != null || caves.below(m)) { const w = m.inst != null ? delves.steer(sim, m, x, z) : caves.steer(sim, m, x, z); if (w && (w.x !== x || w.z !== z)) { x = w.x; z = w.z; stop = 0; } }
  const dx = x - m.x, dz = z - m.z, d = Math.hypot(dx, dz);
  if (d < 0.01) { m.moving = false; return; }
  const s = Math.min(d - stop, speed * DT * sim.wade(m) * slowK(sim, m));
  const ox = m.x, oz = m.z;
  m.x += (dx / d) * s;
  m.z += (dz / d) * s;
  sim.unblock(m, ox, oz);
  m.rot = Math.atan2(dx, dz);
  m.moving = true;
}

/** One tick of an idle stroll toward the current wander point. */
function wander(sim, m, d) {
  moveToward(sim, m, m.wx2, m.wz2, d.speed * 0.35, 0.2);
}

/** Monsters you badly outlevel won't come for you. Lets low-risk farming exist. */
function aggroRadius(d, m, p) {
  const r = baseAggro(d, m, p);
  // rev10: below ground, light decides who is noticed (shared/sim/caves.js)
  return r > 0 && p.noticeR != null && caves.below(p) ? caves.noticeAt(d, r, p) : r;
}

function baseAggro(d, m, p) {
  // druids: wild beasts let them pass unless struck first
  if (p.affinity === 'druid' && d.family === 'beast' && !m.owners && !m.threat[p.id]) return 0;
  if (m.owners) return m.owners.has(p.houseId) ? d.aggro * 1.6 : 0;
  const gap = p.level - m.level;
  if (gap >= 8) return 0;
  if (gap >= 5) return d.aggro * 0.4;
  return d.aggro;
}

export function think(sim, m) {
  if (m.dead || m.asleep) return;
  const d = MONSTERS[m.type];
  const t = sim.time;
  if (m.ally) { thinkAlly(sim, m, d); return; }
  // rev18: sung to sleep, or running from the Evil Eye: nothing else gets a turn
  if (m.sleepUntil > t || m.fearUntil > t) {
    m.atkCd -= DT; m.rootT -= DT;
    if (m.dots.length) { tickDots(sim, m); if (m.dead) return; }
    if (dazed(sim, m, d, moveToward)) return;
  }
  // rev10: the passes' and the caves' own behaviours (see shared/sim/specials.js)
  if (d.special && specials.think(sim, m, d)) return;
  // idle monsters (nothing to chase, nothing pending) think at a quarter of
  // the rate: most of the valley is idle. A stroll under way still takes its
  // step every tick, or it shows on screen as hop, wait, hop
  const idle = m.target == null && !m.leash && m.wind <= 0 && !m.dots.length && m.atkCd <= 0 && m.rootT <= 0;
  if (idle && (sim.tickN + m.id) % 4 !== 0) {
    if (m.moving) wander(sim, m, d);
    return;
  }
  const K = idle ? 4 : 1;
  m.atkCd -= DT * K;
  m.rootT -= DT * K;
  if (m.dots.length) { tickDots(sim, m); if (m.dead) return; }
  m.moving = false;

  if (m.leash) {
    moveToward(sim, m, m.home.x, m.home.z, d.speed * 1.6);
    // they keep their wounds: running home is not a full heal. Wild ones mend
    // there bit by bit like any idle monster (below); lair monsters do not
    if (dist(m, m.home) < 1.5) { m.leash = false; m.threat = {}; }
    return;
  }

  // windup for a telegraphed slam: stand still, then land it
  if (m.wind > 0) {
    m.wind -= DT;
    if (m.wind <= 0) {
      const r = d.slam.r;
      for (const e of sim.near(m.wx, m.wz, r + 1)) {
        if (e.dead || !(e.t === 'p' || (e.t === 'm' && e.ally))) continue;
        if (e.t === 'p' && m.owners && !m.owners.has(e.houseId)) continue;
        if (Math.hypot(e.x - m.wx, e.z - m.wz) <= r + e.r) damage(sim, m, e, m.dmg * (m.boss ? 1.9 : 1.6), {});
      }
      sim.emit({ e: 'fx', k: 'slam', x: m.wx, z: m.wz, r });
    }
    return;
  }

  let tgt = m.target != null ? sim.ents.get(m.target) : null;
  // camps are sanctuary: nothing follows you in
  if (tgt && (tgt.dead || (tgt.t !== 'p' && !(tgt.t === 'm' && tgt.ally)) || tgt.atCamp || veiled(sim, tgt) || dist(m, tgt) > (caves.below(m) ? Math.max(d.aggro * 2.4, caves.GIVE_UP_R) : d.aggro * 2.4) || tgt.linger > 0 && tgt.rel === 0)) { m.target = null; tgt = null; if (!m.owners) m.leash = true; }
  if (dist(m, m.home) > m.leashR) { m.leash = true; m.target = null; return; }

  if (!tgt && (idle || (sim.tickN + m.id) % 10 === 0)) {
    let best = null, bd = Infinity;
    for (const e of sim.near(m.x, m.z, Math.max(d.aggro * (m.owners ? 1.6 : 1), caves.below(m) ? caves.SEARCH_R : 0))) {
      if (e.dead) continue;
      if (e.t === 'm' && e.ally) {
        // creatures fighting for players draw the eye (illusions most of all)
        if (m.owners && !m.owners.has(e.ally.houseId)) continue;
        const dd = dist(m, e) - (MONSTERS[e.type].decoy ? 4 : 0);
        if (dd <= d.aggro && dd < bd) { bd = dd; best = e; }
        continue;
      }
      if (e.t !== 'p' || e.atCamp || veiled(sim, e)) continue;
      const dd = dist(m, e);
      if (dd <= aggroRadius(d, m, e) && dd < bd) { bd = dd; best = e; }
    }
    if (best) { m.target = best.id; tgt = best; talk.onSpot(sim, m, best); }
  }
  // a keeper struck before it saw you still has its say
  if (tgt && !m.said && (m.keeper || m.boss || d.elite)) talk.onSpot(sim, m, tgt);

  if (!tgt) {
    if (t > m.wanderAt) {
      m.wanderAt = t + sim.rng.range(3, 7);
      const a = sim.rng.range(0, 6.28), r = m.boss || m.elite ? 3 : sim.rng.range(1, 5);
      m.wx2 = m.home.x + Math.cos(a) * r;
      m.wz2 = m.home.z + Math.sin(a) * r;
    }
    wander(sim, m, d);
    if (m.hp < m.maxHp && !m.owners && t - (m.lastHit ?? -99) > 6) m.hp = Math.min(m.maxHp, m.hp + m.maxHp * 0.08 * DT * K);
    return;
  }

  // phases: enrage and adds (the Mother and lair keepers)
  if (d.enrage && !m.enraged && m.hp < m.maxHp * d.enrage) {
    m.enraged = true;
    if (m.boss) sim.feedLine('The Gorb Mother is enraged!', 'boss');
    else sim.emit({ e: 'fx', k: 'enrage', id: m.id, x: m.x, z: m.z });
  }
  if (d.summon && t > m.summonAt) {
    const S = d.summon;
    if (m.summonAt === 0 && !m.boss) m.summonAt = t + S.every * 0.6;
    else {
      m.summonAt = t + S.every * (m.enraged ? 0.65 : 1);
      let adds = 0;
      for (const x of sim.monsters) if (x.summoner === m.id && !x.dead) adds++;
      const lvl = S.lvl ?? Math.max(1, m.level - 2);
      for (let i = 0; i < S.n && adds + i < S.max; i++) {
        const a = spawnOne(sim, { type: S.type, x: m.x, z: m.z, lvl, n: 1 }, lvl, { owners: m.owners || undefined, lairId: m.lairId ?? undefined, leash: m.leashR, spread: 1.5 });
        a.summoned = true;
        a.summoner = m.id;
        if (m.inst != null) { a.inst = m.inst; delves.clamp(sim, a, m.x, m.z); }
        else if (caves.below(m)) caves.clamp(sim, a, m.x, m.z);
        a.target = tgt.id;
        a.home = { x: m.home.x, z: m.home.z };
      }
      sim.emit({ e: 'fx', k: 'summon', x: m.x, z: m.z });
    }
  }

  const reach = d.range + tgt.r + m.r * 0.3;
  const dd = dist(m, tgt);
  if (dd > reach) {
    moveToward(sim, m, tgt.x, tgt.z, d.speed * (m.enraged ? 1.3 : 1), reach * 0.85);
    return;
  }
  m.rot = Math.atan2(tgt.x - m.x, tgt.z - m.z);
  if (m.atkCd > 0) return;
  const atk = d.atk * (m.enraged ? 0.78 : 1);
  const slamChance = m.boss ? 0.55 : m.elite ? 0.35 : 0.45;
  if (d.slam && sim.rng.chance(slamChance)) {
    m.wind = d.slam.wind;
    m.wx = tgt.x; m.wz = tgt.z;
    m.atkCd = atk * 1.5;
    sim.emit({ e: 'tele', x: m.wx, z: m.wz, r: d.slam.r, t: d.slam.wind });
    return;
  }
  m.atkCd = atk;
  // dazzled by a Flare: most blows go wide
  if (m.blindUntil > t && sim.rng.chance(0.8)) {
    sim.emit({ e: 'swing', id: m.id, x: m.x, z: m.z });
    sim.emit({ e: 'miss', id: tgt.id, x: tgt.x, z: tgt.z, why: 'blind' });
    return;
  }
  if (d.ranged) {
    fire(sim, m, tgt, m.dmg, d.drain ? 'drain' : 'spit', { drain: d.drain });
  } else {
    sim.emit({ e: 'swing', id: m.id, x: m.x, z: m.z });
    // ghouls mend on every bite they land
    const done = damage(sim, m, tgt, m.dmg, { melee: true, drain: d.drain, basic: true });
    // thornlings snag your legs; greenteeth and gloomweavers hold on harder
    if (d.root && done > 0 && !tgt.dead && sim.rng.chance(d.rootChance ?? 0.3)) tgt.rootT = Math.max(tgt.rootT || 0, d.root);
  }
}

/** An illusion breaks: foes close by forget to fight for a moment. */
function shatter(sim, m) {
  for (const e of sim.near(m.x, m.z, 3.2)) {
    if (e === m || e.dead) continue;
    if ((e.t === 'm' && !e.ally) || (e.t === 'p' && e.faction !== m.ally?.faction && !e.inst)) beguile(sim, e, 1.5);
  }
  sim.emit({ e: 'fx', k: 'shatter', x: m.x, z: m.z });
}

/** A charm wears off, or a summoned creature's time is up. */
function release(sim, m) {
  const d = MONSTERS[m.type];
  if (m.ally?.charm) {
    m.ally = null; m.faction = undefined; m.target = null; m.threat = {}; m.leash = true;
    sim.emit({ e: 'fx', k: 'charmend', id: m.id, x: m.x, z: m.z });
    return;
  }
  if (d.decoy) shatter(sim, m);
  sim.emit({ e: 'fx', k: 'fade', id: m.id, x: m.x, z: m.z });
  despawn(sim, m);
}

/**
 * Creatures on a player's side: follow them, fight what they fight (and
 * whatever comes for them), and fade when their time is up. Illusions just
 * stand there being looked at.
 */
function thinkAlly(sim, m, d) {
  const t = sim.time;
  const A = m.ally;
  const owner = sim.ents.get(A.ownerId);
  if (t >= A.until || !owner || owner.dead || (!A.charm && (owner.inst || null) !== (m.inst || null))) { release(sim, m); return; }
  m.atkCd -= DT;
  m.rootT -= DT;
  if (m.dots.length) { tickDots(sim, m); if (m.dead) return; }
  m.moving = false;
  petAura(sim, m, d, owner);
  if (d.decoy) {
    if (t > m.wanderAt) { m.wanderAt = t + 1.5; m.wx2 = m.home.x + sim.rng.range(-1.5, 1.5); m.wz2 = m.home.z + sim.rng.range(-1.5, 1.5); }
    moveToward(sim, m, m.wx2, m.wz2, d.speed * 0.4, 0.2);
    return;
  }
  // too far behind: catch up in a blink (summons only)
  if (!A.charm && !d.still && dist(m, owner) > 26) { m.x = owner.x + sim.rng.range(-1.5, 1.5); m.z = owner.z + sim.rng.range(-1.5, 1.5); m.target = null; }
  let tgt = m.target != null ? sim.getEnt(m.target) : null;
  if (tgt && (!allyHostile(sim, m, tgt) || dist(m, tgt) > 14)) { tgt = null; m.target = null; }
  const ot = owner.target != null ? sim.getEnt(owner.target) : null;
  if (ot && ot !== tgt && allyHostile(sim, m, ot) && dist(m, ot) < 14) { tgt = ot; m.target = ot.id; }
  if (!tgt && (sim.tickN + m.id) % 8 === 0) {
    // wild things near the owner (or coming for them)
    let best = null, bd = Infinity;
    for (const e of sim.near(m.x, m.z, 9)) {
      if (e.t !== 'm' || e.ally || e.dead || !allyHostile(sim, m, e)) continue;
      const dd = dist(m, e) - (e.target === owner.id ? 4 : 0);
      if (dd < bd) { bd = dd; best = e; }
    }
    if (best) { tgt = best; m.target = best.id; }
  }
  if (!tgt) {
    const dd = dist(m, owner);
    if (dd > 3.5 && !d.still) moveToward(sim, m, owner.x, owner.z, d.speed * 1.15, 2.4);
    return;
  }
  const reach = d.range + (tgt.r || 0.5) + m.r * 0.3;
  if (dist(m, tgt) > reach) { if (d.still) m.target = null; else moveToward(sim, m, tgt.x, tgt.z, d.speed, reach * 0.85); return; }
  m.rot = Math.atan2(tgt.x - m.x, tgt.z - m.z);
  if (m.atkCd > 0) return;
  m.atkCd = d.atk;
  if (d.ranged) fire(sim, m, tgt, m.dmg, d.shot || (d.drain ? 'drain' : 'spit'), {});
  else {
    sim.emit({ e: 'swing', id: m.id, x: m.x, z: m.z });
    damage(sim, m, tgt, m.dmg, { melee: true, basic: true });
    // the Peregrine: whatever it stoops on is marked for a moment
    if (d.marks && !tgt.dead && tgt.t !== 'b') {
      const prior = tgt.markUntil > t ? tgt.markAmp || 0 : 0;
      tgt.markUntil = Math.max(tgt.markUntil || 0, t + 3);
      tgt.markAmp = Math.max(prior, d.marks);
    }
  }
}

/** Keep packs from collapsing into one blob. */
export function separate(sim) {
  for (const m of sim.awake) {
    if (m.dead || m.asleep || (m.target == null && !m.moving)) continue;
    for (const o of sim.near(m.x, m.z, m.r + 1.2)) {
      if (o === m || o.t !== 'm' || o.dead) continue;
      const dx = m.x - o.x, dz = m.z - o.z, d = Math.hypot(dx, dz) || 0.01;
      const min = (m.r + o.r) * 0.9;
      if (d < min) {
        const push = ((min - d) / d) * 0.25;
        const ox = m.x, oz = m.z;
        m.x += dx * push; m.z += dz * push;
        if (m.inst != null) delves.clamp(sim, m, ox, oz);
        else if (caves.below(m)) caves.clamp(sim, m, ox, oz);
      }
    }
  }
}

/** Remove a monster without rewards (lair resets, adds dying with their keeper). */
export function despawn(sim, m) {
  m.dead = true;
  sim.ents.delete(m.id);
  sim.monsters.delete(m);
}

/** Kill rewards: XP to the killer and nearby party, loot to the killer. */
export function onDeath(sim, m, killer) {
  m.dead = true;
  sim.ents.delete(m.id);
  sim.monsters.delete(m);
  const d = MONSTERS[m.type];
  // a player's creature falling earns nobody anything (an illusion shatters)
  if (d.pet || m.raised) { if (d.decoy) shatter(sim, m); sim.emit({ e: 'fx', k: 'fade', id: m.id, x: m.x, z: m.z }); return; }
  sim.emit({ e: 'fx', k: 'mdeath', id: m.id, x: m.x, z: m.z, type: m.type });
  if (!m.summoned && !m.spawn?.once && m.lairId == null && m.inst == null) sim.respawns.push({ at: sim.time + (m.spawn.respawn ?? (m.boss ? BOSS_RESPAWN : MONSTER_RESPAWN * sim.rng.range(0.8, 1.3))), sp: m.spawn });
  // adds die with whoever called them
  if (m.boss || m.elite) for (const x of [...sim.monsters]) if (x.summoner === m.id) despawn(sim, x);

  // credit goes to the top damage dealer if the killing blow was environmental
  let p = killer?.t === 'p' ? killer : null;
  if (!p) {
    const top = Object.entries(m.threat).sort((a, b) => b[1] - a[1])[0];
    p = top ? sim.ents.get(+top[0]) : null;
    if (p && (p.t !== 'p' || p.dead)) p = null;
  }
  onKill(sim, m, p);
  specials.onKill(sim, m, p);
  if (m.lairId != null) lairs.onMobDeath(sim, m);
  if (m.inst != null) delves.onMobDeath(sim, m);
  if (m.rname) revenants.onDeath(sim, m, p);
  if (!p) return;

  const xpBase = 10 * d.xp * m.level * (m.summoned ? 0.5 : 1);
  const group = sim.partyMembers(p).filter((x) => !x.dead && dist(x, m) < 32);
  const share = group.length > 1 ? 0.8 : 1;
  for (const pl of group) {
    const gap = pl.level - m.level;
    const gray = gap >= 8 ? 0.05 : gap >= 5 ? 0.4 : 1;
    const up = 1 + Math.min(0.5, Math.max(0, -gap) * 0.1);
    sim.grantXp(pl, xpBase * gray * up * share * (1 + (pl.house.warmth || 0)));
    quests.onKill(sim, pl, m);
    daily.onKill(sim, pl, m);
  }

  p.ledger.kills[d.family] = (p.ledger.kills[d.family] || 0) + 1;
  markKill(p.equip.weapon, p.name, m.boss ? 'struck down the Gorb Mother' : m.keeper || m.elite ? `slew ${d.name.startsWith('The ') ? d.name.replace('The ', 'the ') : 'a ' + d.name}${m.inst != null ? ' below ground' : ''}` : null);
  if (m.elite) p.ledger.elites = (p.ledger.elites || 0) + 1;
  p.recentKills.push(sim.time);
  if (p.boons.bloodlust) heal(sim, p, p.maxHp * 0.1 * p.boons.bloodlust);
  eco.monsterLoot(sim, p, m);

  if (m.boss) {
    for (const pl of group) pl.ledger.bossKills++;
    sim.season.score[p.faction] += 120;
    sim.feedLine(`${p.name} of the ${p.faction === 'witch' ? 'Witches' : 'Hunters'} struck down the Gorb Mother!`, 'boss');
  }
}
