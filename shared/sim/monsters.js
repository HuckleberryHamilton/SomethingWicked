// @ts-check
// Monster spawning, AI, the Gorb Mother raid boss, lair elites, and kill
// rewards. Monsters nobody is near sleep, so a big valley stays cheap.
import { DT } from '../constants.js';
import { MONSTERS, monsterStats, MONSTER_RESPAWN, BOSS_RESPAWN } from '../data/monsters.js';
import { damage, fire, tickDots, heal } from './combat.js';
import * as eco from './economy.js';
import * as lairs from './lairs.js';
import * as quests from './quests.js';

const dist = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);

/** Coarse cells (32 m) used to decide which monsters are awake. */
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
  for (const m of sim.monsters) {
    const was = m.asleep;
    m.asleep = !m.boss && !m.owners && !set.has(wakeKey(m.x, m.z));
    if (m.asleep && !was) {
      // nobody is watching: tidy up and go home
      m.x = m.home.x; m.z = m.home.z; m.hp = m.maxHp; m.target = null; m.threat = {}; m.leash = false; m.dots = []; m.wind = 0; m.moving = false;
    }
  }
}

function moveToward(sim, m, x, z, speed, stop = 0) {
  if (m.rootT > 0) return;
  const dx = x - m.x, dz = z - m.z, d = Math.hypot(dx, dz);
  if (d <= stop || d < 0.01) { m.moving = false; return; }
  const s = Math.min(d - stop, speed * DT);
  m.x += (dx / d) * s;
  m.z += (dz / d) * s;
  m.rot = Math.atan2(dx, dz);
  m.moving = true;
}

/** Monsters you badly outlevel won't come for you. Lets low-risk farming exist. */
function aggroRadius(d, m, p) {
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
  m.atkCd -= DT;
  m.rootT -= DT;
  if (m.dots.length) { tickDots(sim, m); if (m.dead) return; }
  m.moving = false;

  if (m.leash) {
    moveToward(sim, m, m.home.x, m.home.z, d.speed * 1.6);
    // lair monsters keep their wounds: a lair cannot be reset by walking out of it
    if (dist(m, m.home) < 1.5) { m.leash = false; if (!m.owners) m.hp = m.maxHp; m.threat = {}; }
    return;
  }

  // windup for a telegraphed slam: stand still, then land it
  if (m.wind > 0) {
    m.wind -= DT;
    if (m.wind <= 0) {
      const r = d.slam.r;
      for (const e of sim.near(m.wx, m.wz, r + 1)) {
        if (e.t !== 'p' || e.dead) continue;
        if (m.owners && !m.owners.has(e.houseId)) continue;
        if (Math.hypot(e.x - m.wx, e.z - m.wz) <= r + e.r) damage(sim, m, e, m.dmg * (m.boss ? 1.9 : 1.6), {});
      }
      sim.emit({ e: 'fx', k: 'slam', x: m.wx, z: m.wz, r });
    }
    return;
  }

  let tgt = m.target != null ? sim.ents.get(m.target) : null;
  // camps are sanctuary: nothing follows you in
  if (tgt && (tgt.dead || tgt.t !== 'p' || tgt.atCamp || dist(m, tgt) > d.aggro * 2.4 || tgt.linger > 0 && tgt.rel === 0)) { m.target = null; tgt = null; if (!m.owners) m.leash = true; }
  if (dist(m, m.home) > m.leashR) { m.leash = true; m.target = null; return; }

  if (!tgt && (sim.tickN + m.id) % 10 === 0) {
    let best = null, bd = Infinity;
    for (const e of sim.near(m.x, m.z, d.aggro * (m.owners ? 1.6 : 1))) {
      if (e.t !== 'p' || e.dead || e.atCamp) continue;
      const dd = dist(m, e);
      if (dd <= aggroRadius(d, m, e) && dd < bd) { bd = dd; best = e; }
    }
    if (best) { m.target = best.id; tgt = best; }
  }

  if (!tgt) {
    if (t > m.wanderAt) {
      m.wanderAt = t + sim.rng.range(3, 7);
      const a = sim.rng.range(0, 6.28), r = m.boss || m.elite ? 3 : sim.rng.range(1, 5);
      m.wx2 = m.home.x + Math.cos(a) * r;
      m.wz2 = m.home.z + Math.sin(a) * r;
    }
    moveToward(sim, m, m.wx2, m.wz2, d.speed * 0.35, 0.2);
    if (m.hp < m.maxHp && !m.owners && t - (m.lastHit ?? -99) > 6) m.hp = Math.min(m.maxHp, m.hp + m.maxHp * 0.08 * DT);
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
  if (d.ranged) {
    fire(sim, m, tgt, m.dmg, d.drain ? 'drain' : 'spit', { drain: d.drain });
  } else {
    sim.emit({ e: 'swing', id: m.id, x: m.x, z: m.z });
    damage(sim, m, tgt, m.dmg, { melee: true });
  }
}

/** Keep packs from collapsing into one blob. */
export function separate(sim) {
  for (const m of sim.monsters) {
    if (m.dead || m.asleep) continue;
    for (const o of sim.near(m.x, m.z, m.r + 1.2)) {
      if (o === m || o.t !== 'm' || o.dead) continue;
      const dx = m.x - o.x, dz = m.z - o.z, d = Math.hypot(dx, dz) || 0.01;
      const min = (m.r + o.r) * 0.9;
      if (d < min) {
        const push = ((min - d) / d) * 0.25;
        m.x += dx * push; m.z += dz * push;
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
  sim.emit({ e: 'fx', k: 'mdeath', id: m.id, x: m.x, z: m.z, type: m.type });
  if (!m.summoned && m.lairId == null) sim.respawns.push({ at: sim.time + (m.boss ? BOSS_RESPAWN : MONSTER_RESPAWN * sim.rng.range(0.8, 1.3)), sp: m.spawn });
  // adds die with whoever called them
  if (m.boss || m.elite) for (const x of [...sim.monsters]) if (x.summoner === m.id) despawn(sim, x);

  // credit goes to the top damage dealer if the killing blow was environmental
  let p = killer?.t === 'p' ? killer : null;
  if (!p) {
    const top = Object.entries(m.threat).sort((a, b) => b[1] - a[1])[0];
    p = top ? sim.ents.get(+top[0]) : null;
    if (p && (p.t !== 'p' || p.dead)) p = null;
  }
  if (m.lairId != null) lairs.onMobDeath(sim, m);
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
  }

  p.ledger.kills[d.family] = (p.ledger.kills[d.family] || 0) + 1;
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
