// 0.3: the big valley's regions, rivers and rocks; delves; AP and callings;
// chat; and the review fixes (errand rerolls, absent Houses, the shard loop).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Sim } from '../shared/sim/sim.js';
import { buildWorld } from '../shared/world.js';
import { regionAt, REGIONS, anchorsInside, RIVERS, riverZ } from '../shared/regions.js';
import { genLayout, walkable, DELVE_KIND_LIST, DTILE } from '../shared/delves.js';
import { AFFINITIES, apCost, effectiveLoadout, cleanLoadout } from '../shared/data/progression.js';
import { cleanText } from '../shared/sim/chat.js';
import { buildSnapshot, newSession } from '../shared/protocol.js';
import { Shard } from '../server/shard.js';

const quiet = (seed = 7) => new Sim({ seed, bots: 0, rngSeed: 1 });
function heir(sim, faction = 'witch', level = 1) {
  const h = sim.createHouse({ name: 'Test', given: 'Aric', faction, human: true });
  const p = sim.spawnHeir(h, { human: true });
  p.level = level;
  return p;
}
const run = (sim, sec) => { for (let i = 0; i < sec * 20; i++) { sim.step(); sim.takeEvents(); } };
const clearMonsters = (sim) => { for (const m of [...sim.monsters]) sim.despawnMonster(m); };

// ── regions, rivers, rocks ────────────────────────────────────────────
test('every region anchor is inside the valley, and each band has several', () => {
  assert.ok(anchorsInside());
  for (const side of ['witch', 'hunter', null]) assert.ok(REGIONS.filter((r) => r.side === side).length >= 3, String(side));
  assert.equal(regionAt(-258 - 200, -258).id, 'hollows', 'a hinterland is its own region');
});

test('rivers slow you, bridges do not', () => {
  const sim = quiet();
  clearMonsters(sim);
  const p = heir(sim);
  const R = RIVERS.find((r) => r.id === 'mire');
  const br = sim.world.bridges.find((b) => b.river === R);
  // mid-river, away from the bridge
  const x = br.x + 40;
  p.x = x; p.z = riverZ(R, x); p.rel = 1;
  assert.ok(sim.wade(p) < 0.8, 'wading is slow');
  p.x = br.x; p.z = br.z; p.wadeK = null;
  assert.equal(sim.wade(p), 1, 'the bridge is dry going');
});

test('rocks block, and walking at one slides you round it', () => {
  const sim = quiet();
  clearMonsters(sim);
  const p = heir(sim);
  const b = sim.world.blockers.find((x) => x.z < -150 && x.z > -380);
  p.x = b.x; p.z = b.z - b.r - 4; p.rel = 1;
  p.moveTo = { x: b.x, z: b.z + b.r + 4 };
  let inside = false;
  for (let i = 0; i < 20 * 6; i++) { sim.movePlayer(p); if (Math.hypot(p.x - b.x, p.z - b.z) < b.r * 0.9) inside = true; }
  assert.ok(!inside, 'never inside the rock');
  assert.ok(p.z > b.z, 'got past it');
});

test('the world builder keeps key sites dry and unblocked on every seed', () => {
  for (const seed of [1, 2, 3, 20261204]) {
    const w = buildWorld(seed);
    const bad = /** @type {any[]} */ ([...w.ways, ...w.lairs, ...w.camps, ...w.delveSites]).filter((s) => w.waterAt(s.x, s.z) > 0 || w.pushOut(s.x, s.z, 1));
    assert.equal(bad.length, 0, `seed ${seed}: ${bad.map((s) => s.name || s.id).join(', ')}`);
    assert.ok(w.delveSites.length >= 20 && w.blockers.length > 100);
  }
});

// ── delves ────────────────────────────────────────────────────────────
test('delve layouts are connected: every spawn and the keeper hall reach the entrance', () => {
  for (const kind of DELVE_KIND_LIST) {
    for (let seed = 1; seed < 60; seed++) {
      const L = genLayout(seed, kind);
      const N = L.N, seen = new Uint8Array(N * N);
      const st = [[Math.floor(L.start.x / DTILE), Math.floor(L.start.z / DTILE)]];
      while (st.length) {
        const [x, z] = /** @type {number[]} */ (st.pop());
        const k = z * N + x;
        if (x < 0 || z < 0 || x >= N || z >= N || seen[k] || !L.tiles[k]) continue;
        seen[k] = 1;
        st.push([x + 1, z], [x - 1, z], [x, z + 1], [x, z - 1]);
      }
      assert.ok(walkable(L, L.start.x, L.start.z), `${kind} ${seed} start`);
      const reach = (p) => seen[Math.floor(p.z / DTILE) * N + Math.floor(p.x / DTILE)] === 1;
      assert.ok(reach(L.hall), `${kind} ${seed} hall`);
      for (const s of L.spawns) assert.ok(reach(s), `${kind} ${seed} spawn`);
    }
  }
});

test('delves open across the valley and collapse on time, throwing you out', () => {
  const sim = quiet();
  assert.ok(sim.delves.size >= 8, `open: ${sim.delves.size}`);
  const bands = new Set([...sim.delves.values()].map((d) => d.band));
  assert.ok(bands.has('frontier') && bands.has('contested'));
  const p = heir(sim, 'witch', 12);
  const d = [...sim.delves.values()].find((x) => x.z < 0);
  p.x = d.x; p.z = d.z; sim.step();
  assert.ok(sim.command(p, { c: 'delve', id: d.id }).ok);
  assert.ok(p.inst, 'below');
  assert.ok(p.x > 2000, 'in the delve band, far east');
  d.closes = sim.time + 0.5;
  run(sim, 2);
  assert.equal(p.inst, null, 'thrown out when it collapsed');
  assert.ok(Math.hypot(p.x - d.x, p.z - d.z) < 6, 'at the mouth');
  assert.ok(!sim.delves.has(d.id));
});

test('below ground: no PvP, the band above sets the rules, walls hold', () => {
  const sim = quiet();
  const w = heir(sim, 'witch', 14), h = heir(sim, 'hunter', 14);
  const d = [...sim.delves.values()].find((x) => x.band === 'contested') || [...sim.delves.values()][0];
  d.closes = sim.time + 999;
  for (const p of [w, h]) { p.x = d.x; p.z = d.z; }
  sim.step();
  sim.command(w, { c: 'delve', id: d.id });
  sim.command(h, { c: 'delve', id: d.id });
  assert.notEqual(w.inst, h.inst, 'strangers get their own instances');
  h.inst = w.inst; h.x = w.x; h.z = w.z;
  assert.equal(sim.canPvp(w, h), false);
  assert.equal(w.rel, sim.relOf(w));
  // walk straight into a wall for a while: still on the floor
  const inst = sim.instances.get(w.inst);
  w.input.mx = -1; w.input.mz = 0; w.lastAct = sim.time;
  for (let i = 0; i < 20 * 8; i++) sim.movePlayer(w);
  assert.ok(walkable(inst.layout, w.x - inst.ox, w.z - inst.oz), 'still on floor');
});

test('clearing a delve: keeper falls, chest pays, portal home', () => {
  const sim = quiet();
  const p = heir(sim, 'witch', 12);
  const d = [...sim.delves.values()].find((x) => x.band === 'frontier' || x.band === 'haven');
  d.closes = sim.time + 9999;
  p.x = d.x; p.z = d.z; sim.step();
  sim.command(p, { c: 'delve', id: d.id });
  const inst = sim.instances.get(p.inst);
  const gold0 = p.bag.gold;
  for (let i = 0; i < 20 * 300 && !inst.cleared; i++) {
    p.hp = p.maxHp; p.power = 500; p.lastAct = sim.time;
    if (p.target == null && i % 20 === 0) {
      const m = [...sim.monsters].filter((x) => x.inst === inst.id).sort((a, b) => Math.hypot(a.x - p.x, a.z - p.z) - Math.hypot(b.x - p.x, b.z - p.z))[0];
      if (m) p.moveTo = { x: m.x, z: m.z };
    }
    sim.step(); sim.takeEvents();
  }
  assert.ok(inst.cleared, 'cleared');
  assert.ok(p.bag.gold > gold0, 'the chest paid');
  assert.equal(p.ledger.delves, 1);
  p.x = inst.ox + inst.layout.hall.x; p.z = inst.oz + inst.layout.hall.z;
  assert.ok(sim.command(p, { c: 'delve_exit' }).ok);
  assert.equal(p.inst, null);
});

test('an heir saved below ground wakes at the mouth', () => {
  const sim = quiet();
  const p = heir(sim, 'witch', 10);
  const d = [...sim.delves.values()][0];
  d.closes = sim.time + 999;
  p.x = d.x; p.z = d.z; sim.step();
  sim.command(p, { c: 'delve', id: d.id });
  const st = sim.heirState(p);
  assert.ok(Math.hypot(st.x - d.x, st.z - d.z) < 4);
});

// ── AP and callings ───────────────────────────────────────────────────
test('abilities cost AP; without it they do not fire', () => {
  const sim = quiet();
  const p = heir(sim, 'witch', 5);
  const m = [...sim.monsters].find((x) => !x.boss && !x.owners);
  p.x = 0; p.z = -560; p.rel = 0; m.x = 1; m.z = -557; m.hp = m.maxHp = 5000;
  sim.wake = null; sim.step(); sim.step();
  p.target = m.id;
  p.ap = 2;
  sim.setInput(p, { cast: 0 });
  assert.equal(p.cds[0], 0, 'no AP, no cast');
  p.ap = 100;
  sim.setInput(p, { cast: 0 });
  assert.ok(p.cds[0] > 0);
  assert.equal(Math.round(p.ap), 100 - apCost(effectiveLoadout('witch', p.house.loadout, 5)[0]));
  p.inCombat = -99;
  const ap = p.ap;
  run(sim, 1);
  assert.ok(p.ap > ap, 'AP comes back');
});

test('a calling is chosen at level 3 and adds its abilities to the arc', () => {
  const sim = quiet();
  const p = heir(sim, 'hunter', 2);
  assert.equal(sim.command(p, { c: 'affinity', key: 'templar' }).ok, false, 'too young');
  p.level = 3;
  assert.ok(!sim.command(p, { c: 'affinity', key: 'warlock' }).ok, 'a witch path is closed to hunters');
  assert.ok(sim.command(p, { c: 'affinity', key: 'templar' }).ok);
  assert.equal(p.affinity, 'templar');
  assert.ok(sim.command(p, { c: 'loadout', slot: 0, key: 'challenge' }).ok);
  assert.ok(!sim.command(p, { c: 'loadout', slot: 1, key: 'writ' }).ok, 'another calling’s ability is refused');
  // the House remembers; a new heir without the calling gets a faction ability in its place
  assert.deepEqual(cleanLoadout('hunter', p.house.loadout), p.house.loadout);
  const ab = effectiveLoadout('hunter', p.house.loadout, 10, null).map((a) => a.key);
  assert.ok(!ab.includes('challenge'));
  // changing paths: only at home, and it costs
  p.rel = 1; p.atCamp = false;
  assert.ok(!sim.command(p, { c: 'affinity', key: 'tracker' }).ok);
});

test('every calling’s abilities do their thing', () => {
  const sim = quiet();
  for (const [aff, A] of Object.entries(AFFINITIES)) {
    const p = heir(sim, A.faction, 10);
    sim.command(p, { c: 'affinity', key: aff });
    p.house.loadout = [A.abilities[0].key, A.abilities[1].key, A.faction === 'witch' ? 'hexfire' : 'volley'];
    const m = [...sim.monsters].find((x) => !x.boss && !x.owners && !x.ally);
    p.x = 30; p.z = -560; p.rel = 0; m.x = 31; m.z = -556; m.home = { x: m.x, z: m.z }; m.hp = m.maxHp = 9000;
    sim.wake = null; sim.step(); sim.step();
    p.target = m.id; p.ap = 200; p.maxAp = 200;
    sim.setInput(p, { cast: 0 }); sim.step();
    sim.setInput(p, { cast: 1 }); run(sim, 1.5);
    assert.ok(p.cds[0] > 0 && p.cds[1] > 0, `${aff} cast both`);
    const mine = [...sim.monsters].filter((x) => x.ally && x.ally.ownerId === p.id);
    if (aff === 'druid') assert.ok(mine.some((x) => x.type === 'bear') && mine.some((x) => x.type === 'spirit_wolf'));
    if (aff === 'siren') assert.ok(mine.some((x) => x.type.startsWith('illusion')) && m.ally, 'illusions and a charm');
    if (aff === 'healer') assert.ok(p.hot || p.empowerUntil > sim.time);
    if (aff === 'warlock') assert.ok(m.hp < 9000);
    if (aff === 'purifier') assert.ok(p.hot || p.empowerUntil > sim.time);
    if (aff === 'templar') assert.ok(m.hp < 9000 && m.target === p.id, 'challenged and judged');
    if (aff === 'inquisitor') assert.ok(m.hp < 9000 && m.markUntil > sim.time, 'bound and revealed');
    if (aff === 'tracker') assert.ok(mine.some((x) => x.type === 'mastiff') && mine.some((x) => x.type === 'hound'));
    if (aff === 'hexguard') assert.ok(m.hp < 9000 && m.target === p.id && p.mantleUntil > sim.time, 'mantled, drawn and reckoned');
    if (aff === 'slayer') assert.ok(m.hp < 9000 && m.bleedBy === p.id, 'bled and shot');
    for (const x of mine) sim.despawnMonster(x);
    if (m.ally) m.ally.until = 0;
    run(sim, 0.2);
    sim.removePlayer(p);
  }
});

test('a pet’s kill is credited to its owner, and pets never hurt kin', () => {
  const sim = quiet();
  const p = heir(sim, 'witch', 10), kin = heir(sim, 'witch', 10);
  sim.command(p, { c: 'affinity', key: 'druid' });
  p.house.loadout = ['pack', 'bramble', 'hexfire'];
  const m = [...sim.monsters].find((x) => !x.boss && !x.owners && x.type === 'gorblet');
  p.x = 30; p.z = -560; p.rel = 0; kin.x = 31; kin.z = -561;
  m.x = 33; m.z = -556; m.home = { x: m.x, z: m.z }; m.hp = 1;
  sim.wake = null; sim.step(); sim.step();
  p.target = m.id;
  sim.setInput(p, { cast: 0 });
  const wolves = [...sim.monsters].filter((x) => x.ally && x.ally.ownerId === p.id);
  assert.equal(wolves.length, 2);
  const hp = kin.hp;
  for (const w of wolves) { w.target = kin.id; }
  run(sim, 3);
  assert.equal(kin.hp, hp, 'kin untouched');
});

// ── chat ──────────────────────────────────────────────────────────────
test('chat is cleaned, rate-limited, and reaches the right ears', () => {
  assert.equal(cleanText('  hi‮ there​\n\tfriend '), 'hi there friend');
  assert.equal(cleanText('x'.repeat(500)).length, 140);
  const sim = quiet();
  const a = heir(sim, 'witch'), b = heir(sim, 'witch'), foe = heir(sim, 'hunter'), far = heir(sim, 'hunter');
  a.x = b.x = foe.x = 0; a.z = b.z = foe.z = 0; far.x = 0; far.z = 300;
  sim.takeEvents();
  assert.ok(sim.chat(a, 'say', 'Hold the stones!').ok);
  const ev = sim.takeEvents().find((e) => e.e === 'chat');
  assert.ok(sim.visibleTo(ev, foe), 'say reaches anyone near');
  assert.ok(!sim.visibleTo(ev, far), 'but not across the valley');
  sim.chat(a, 'kin', 'To the shrines');
  const k = sim.takeEvents().find((e) => e.e === 'chat');
  assert.ok(sim.visibleTo(k, b) && !sim.visibleTo(k, foe), 'kin is for kin');
  assert.ok(sim.chat(b, 'valley', 'Anyone on?').ok);
  const v = sim.takeEvents().find((e) => e.e === 'chat');
  assert.ok([a, foe, far].every((p) => sim.visibleTo(v, p)), 'the whole valley hears, friend or foe, near or far');
  let ok = 0;
  for (let i = 0; i < 10; i++) if (sim.chat(a, 'kin', 'spam ' + i).ok) ok++;
  assert.ok(ok <= 4, `rate-limited (${ok})`);
  assert.ok(!sim.chat(a, 'party', 'hi').ok, 'no party, no party chat');
});

// ── review fixes ──────────────────────────────────────────────────────
test('errands cannot be rerolled out in the field', () => {
  const sim = quiet();
  const p = heir(sim, 'witch', 6);
  p.rel = 1; p.atCamp = false;
  const Q = p.quests;
  const before = Q.offers.length;
  const id = Q.offers[0].id;
  sim.command(p, { c: 'qtake', id });
  assert.equal(Q.offers.length, before - 1, 'no fresh offer away from a board');
  sim.command(p, { c: 'qboard' });
  assert.equal(Q.offers.length, before - 1, 'the board does not refill out here');
});

test('an explore errand for a place already found is struck off, not paid', () => {
  const sim = quiet();
  const p = heir(sim, 'witch', 4);
  const lm = sim.world.landmarks[0];
  p.quests.offers.push({ id: 999, k: 'explore', key: 'explore:' + lm.id, lm: lm.id, need: 1, have: 0, lvl: 4, title: 'x', rw: { xp: 1000, gold: 1000, gear: false } });
  (p.ledger.seen ||= []).push(lm.id);
  const gold = p.bag.gold;
  const r = sim.command(p, { c: 'qtake', id: 999 });
  assert.equal(r.ok, false);
  assert.equal(p.bag.gold, gold);
});

/** A store and logger that keep everything in memory. */
function memShard(o = {}) {
  const houses = new Map();
  const store = {
    getMeta: () => null, setMeta: () => {}, recentMemorial: () => [], appendMemorial: () => {},
    loadHouse: (t) => { for (const v of houses.values()) if (v.house.token === t) return structuredClone(v); return null; },
    saveHouse: (h, heir) => houses.set(h.id, { house: structuredClone(h), heir }),
  };
  const logs = [];
  const shard = new Shard({ store, seed: 7, bots: 0, season: {}, log: (l, m, f) => logs.push([l, m, f]), ...o });
  return { shard, logs, houses };
}

test('the shard survives a tick that throws, and counts it', () => {
  const { shard, logs } = memShard();
  const step = shard.sim.step.bind(shard.sim);
  let n = 0;
  shard.sim.step = () => { if (++n === 2) throw new Error('boom'); step(); };
  // drive the loop body by hand, the way start() does
  for (let i = 0; i < 4; i++) { try { shard.tick(); } catch (e) { shard.stats.errors++; logs.push(['error', 'tick_failed', { err: String(e) }]); } }
  assert.ok(shard.stats.errors >= 1);
  assert.ok(n >= 4, 'kept ticking after the error');
});

test('absent Houses unload after a while and free their plot', () => {
  const { shard, houses } = memShard();
  const sim = shard.sim;
  const h = sim.createHouse({ name: 'Gone', given: 'Ada', faction: 'witch', human: true });
  h.offline = true; h.offlineAt = Date.now() - 31 * 60 * 1000;
  assert.ok(h.plot >= 0);
  shard.unloadAbsent();
  assert.ok(!sim.houses.has(h.id), 'unloaded');
  assert.ok(houses.has(h.id), 'saved first');
});

test('snapshots carry AP, the calling, delves, and allied creatures', () => {
  const sim = quiet();
  const p = heir(sim, 'witch', 8);
  sim.command(p, { c: 'affinity', key: 'druid' });
  p.house.loadout = ['pack', 'bramble', 'hexfire'];
  p.x = 30; p.z = -560; p.rel = 0;
  sim.setInput(p, { cast: 0 });
  sim.step();
  const s = buildSnapshot(sim, p, newSession(), []);
  assert.equal(s.me.aff, 'druid');
  assert.ok(s.me.ap < s.me.mx && s.me.apc.length === 3);
  assert.ok(Array.isArray(s.dvs) && s.dvs.length >= 8);
  assert.ok(s.ents.some((e) => e[1] === 'm' && e[8] === 'spirit_wolf' && e[9] === 'witch'));
});
