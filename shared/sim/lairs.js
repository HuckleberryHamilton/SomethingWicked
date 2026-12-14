// @ts-check
// Lairs: solo / party micro-raids. Rouse a lair at its altar and it is yours:
// two waves, then its keeper, against the clock. Its monsters only fight the
// House(s) that roused it, so nobody can steal the run. Clear it for a chest.
import { LAIR_KINDS, LAIR_TIME, LAIR_HOUSE_CD, LAIR_REST } from '../data/lairs.js';
import { MONSTERS } from '../data/monsters.js';
import { xpToNext } from '../data/progression.js';
import * as eco from './economy.js';
import * as quests from './quests.js';
import * as daily from './daily.js';

const dist = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);

export function initLairs(sim) {
  sim.lairs = sim.world.lairs.map((l) => ({
    ...l, state: 'idle', wave: 0, until: 0, restUntil: 0, owners: null, ownerIds: [], mobs: new Set(), awayT: 0, cd: {},
  }));
}

/** The lair a player is standing in, if any. */
export function lairAt(sim, x, z) {
  for (const L of sim.lairs) if (Math.abs(L.z - z) < L.r + 1 && dist(L, { x, z }) < L.r + 1) return L;
  return null;
}

/** Can this player rouse that lair right now? Returns a reason when not. */
export function canRouse(sim, p, L) {
  if (!L) return 'There is no lair here';
  if (dist(p, L) > L.r + 1.5) return `Walk into ${L.name} to rouse it`;
  if (L.state === 'active') return L.owners?.has(p.houseId) ? 'Your lair is already roused' : 'Another House is fighting here';
  if (sim.time < L.restUntil) return `${L.name} is still settling (${Math.ceil(L.restUntil - sim.time)}s)`;
  const cd = L.cd[p.houseId];
  if (cd && sim.time < cd) return `Your House cleared this lair recently (${Math.ceil(cd - sim.time)}s)`;
  if (sim.time - p.lastHit < 2) return 'Not while you are under attack';
  return null;
}

export function rouse(sim, p, id) {
  const L = sim.lairs[id];
  const why = canRouse(sim, p, L);
  if (why) return { ok: false, msg: why };
  // the party members close by join the run
  const crew = sim.partyMembers(p).filter((m) => !m.dead && dist(m, L) < 30);
  L.owners = new Set(crew.map((m) => m.houseId));
  L.ownerIds = crew.map((m) => m.id);
  L.state = 'active';
  L.wave = 0;
  L.until = sim.time + LAIR_TIME;
  L.awayT = 0;
  L.mobs = new Set();
  L.started = sim.time;
  L.leader = p.name;
  nextWave(sim, L);
  for (const m of crew) {
    sim.toast(m, `${L.name} stirs. ${LAIR_KINDS[L.kind].waves.length} waves, ${Math.round(LAIR_TIME / 60)} minutes.`, 'warn');
    m.ledger.lairTries = (m.ledger.lairTries || 0) + 1;
  }
  sim.emit({ e: 'fx', k: 'rouse', x: L.x, z: L.z, r: L.r });
  return { ok: true };
}

function nextWave(sim, L) {
  const kind = LAIR_KINDS[L.kind];
  const wave = kind.waves[L.wave];
  L.wave++;
  const crew = L.ownerIds.length;
  // a full party gets a little more to chew on
  const extra = (crew >= 2 ? 1 : 0) + (crew >= 4 ? 1 : 0) + (L.lvl >= 13 ? 1 : 0) - (L.lvl <= 7 ? 1 : 0);
  let i = 0;
  for (const [type, n] of wave) {
    const isKeeper = !!MONSTERS[type].elite;
    const count = isKeeper ? 1 : Math.max(1, n + extra);
    for (let k = 0; k < count; k++, i++) {
      const a = (i / 6) * Math.PI * 2 + sim.rng.range(-0.3, 0.3);
      const r = isKeeper ? 1 : L.r * sim.rng.range(0.55, 0.85);
      const lvl = isKeeper ? L.lvl : Math.max(1, L.lvl - (L.lvl >= 12 ? 0 : L.lvl >= 10 ? 1 : 2));
      const m = sim.spawnMonster({ type, x: L.x + Math.cos(a) * r, z: L.z + Math.sin(a) * r, lvl, n: 1 }, lvl, { owners: L.owners, lairId: L.id, leash: L.r + 14, spread: 0 });
      if (isKeeper) {
        // keepers grow teeth faster than the open world past the early levels
        const over = Math.max(0, L.lvl - 8);
        m.maxHp = Math.round(m.maxHp * (1 + 0.06 * over) * (1 + 0.7 * (crew - 1)));
        m.hp = m.maxHp;
        m.dmg *= 1 + 0.05 * over;
      }
      // they come for you at once
      const tgt = sim.ents.get(L.ownerIds[k % L.ownerIds.length]);
      if (tgt && !tgt.dead) m.target = tgt.id;
      L.mobs.add(m.id);
    }
  }
  const last = L.wave === kind.waves.length;
  sim.emit({ e: 'lair', lair: L.id, wave: L.wave, of: kind.waves.length, keeper: last ? MONSTERS[kind.keeper].name : null, x: L.x, z: L.z });
}

export function onMobDeath(sim, m) {
  const L = sim.lairs[m.lairId];
  if (!L || L.state !== 'active') return;
  L.mobs.delete(m.id);
}

function finish(sim, L, won) {
  for (const id of L.mobs) {
    const m = sim.ents.get(id);
    if (m) sim.despawnMonster(m);
  }
  // summoned adds that belong to this lair
  for (const m of [...sim.monsters]) if (m.lairId === L.id) sim.despawnMonster(m);
  const crew = L.ownerIds.map((id) => sim.ents.get(id)).filter((p) => p && !p.dead && p.t === 'p');
  if (won) {
    for (const p of crew) {
      if (dist(p, L) > 45) continue;
      reward(sim, p, L);
      L.cd[p.houseId] = sim.time + LAIR_HOUSE_CD;
    }
    const secs = Math.round(sim.time - L.started);
    sim.feedLine(`${L.leader}${crew.length > 1 ? ' and company' : ''} cleared ${L.name} in ${Math.floor(secs / 60)}:${String(secs % 60).padStart(2, '0')}`, 'lair');
    sim.emit({ e: 'fx', k: 'chest', x: L.x, z: L.z });
  } else {
    for (const p of crew) sim.toast(p, `${L.name} settles back to sleep. The lair is lost.`, 'warn');
  }
  L.state = 'idle';
  L.owners = null;
  L.ownerIds = [];
  L.mobs = new Set();
  L.restUntil = sim.time + LAIR_REST;
}

function reward(sim, p, L) {
  const lvl = L.lvl;
  const gold = Math.round((30 + lvl * 9) * sim.rng.range(0.9, 1.2));
  p.bag.gold += gold;
  p.ledger.gold += gold;
  const res = {};
  const pool = L.kind === 'barrow' ? ['dust', 'moonshard', 'ore'] : L.kind === 'circle' ? ['herb', 'gel', 'ore'] : L.kind === 'den' ? ['hide', 'timber', 'herb'] : ['gel', 'stone', 'ore'];
  for (const k of pool) { const n = sim.rng.int(1, 3) + Math.floor(lvl / 6); res[k] = n; p.bag.res[k] = (p.bag.res[k] || 0) + n; }
  if (sim.rng.chance(lvl >= 11 ? 0.25 : 0.1)) p.bag.res.moonshard = (p.bag.res.moonshard || 0) + 1;
  const it = eco.rewardGear(sim, p, lvl, sim.rng.chance(0.22) ? 2 : 1);
  eco.keeperTrophy(sim, p, LAIR_KINDS[L.kind]?.keeper, lvl, 0.08);
  sim.grantXp(p, xpToNext(Math.min(p.level, 24)) * 0.3);
  p.ledger.lairs = (p.ledger.lairs || 0) + 1;
  const names = (p.ledger.lairNames ||= []);
  if (!names.includes(L.name)) names.push(L.name);
  p.house.renown += 1;
  quests.onLair(sim, p, L);
  daily.onLair(sim, p);
  p.invDirty = true;
  sim.emit({ e: 'chest', to: p.id, lair: L.name, gold, res, item: it });
}

/** Waves, timer, wipe and walk-away checks. Cheap: runs 4 times a second. */
export function tick(sim) {
  if (sim.tickN % 5) return;
  for (const L of sim.lairs) {
    if (L.state !== 'active') continue;
    for (const id of L.mobs) { const m = sim.ents.get(id); if (!m || m.dead) L.mobs.delete(id); }
    const crew = L.ownerIds.map((id) => sim.ents.get(id)).filter((p) => p && !p.dead);
    const near = crew.filter((p) => dist(p, L) < L.r + 22);
    if (!near.length) L.awayT += 0.25; else L.awayT = 0;
    if (sim.time > L.until || L.awayT > 8 || !crew.length) { finish(sim, L, false); continue; }
    if (L.mobs.size === 0) {
      if (L.wave >= LAIR_KINDS[L.kind].waves.length) finish(sim, L, true);
      else nextWave(sim, L);
    }
  }
}

/** Lairs near a player, for the snapshot: [id, state, wave, waves, secsLeft, mine, cdLeft]. */
export function nearby(sim, p) {
  const out = [];
  for (const L of sim.lairs) {
    if (Math.abs(L.z - p.z) > 60 || Math.abs(L.x - p.x) > 60) continue;
    const mine = !!L.owners?.has(p.houseId);
    const cd = Math.max(0, (L.cd[p.houseId] || 0) - sim.time, L.restUntil - sim.time);
    out.push([L.id, L.state === 'active' ? 1 : 0, L.wave, LAIR_KINDS[L.kind].waves.length, L.state === 'active' ? Math.round(L.until - sim.time) : 0, mine ? 1 : 0, Math.round(cd)]);
  }
  return out;
}
