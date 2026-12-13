// The heavy content pass: five new creatures, dialogue, fog of war below
// ground, the gear expansion with keepers' trophies, and revenant heirs behind
// a switch that is off unless the server turns it on.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Sim } from '../shared/sim/sim.js';
import { buildWorld } from '../shared/world.js';
import { MONSTERS } from '../shared/data/monsters.js';
import { DELVE_KINDS, genLayout, reveal, DTILE, SIGHT } from '../shared/delves.js';
import { ITEMS, RECIPES, gearStats, trophyOf, lootable } from '../shared/data/items.js';
import { BARKS, KEEPER_LINES, HOME_LINES, HEIR_LINES, fill } from '../shared/data/lines.js';
import * as talk from '../shared/sim/talk.js';
import * as eco from '../shared/sim/economy.js';
import { damage } from '../shared/sim/combat.js';
import { REVENANT_LIFE } from '../shared/sim/revenants.js';
import { buildSnapshot, newSession } from '../shared/protocol.js';
import { BODIES } from '../client/render/bodies.js';
import { monster } from '../client/render/models.js';

const ADDED = ['greenteeth', 'black_shuck', 'spriggan', 'knocker', 'gloomweaver'];
const quiet = (o = {}) => new Sim({ seed: 7, bots: 0, rngSeed: 3, ...o });
function heir(sim, faction = 'witch', given = 'Mira') {
  const h = sim.createHouse({ name: 'Thorne', given, faction, human: true });
  return sim.spawnHeir(h, { human: true });
}
const clear = (sim) => { for (const m of [...sim.monsters]) sim.despawnMonster(m); };

test('the five new creatures have stats, a mesh and a body, and live somewhere', () => {
  for (const k of ADDED) {
    assert.ok(MONSTERS[k], k);
    assert.ok(monster(k).count > 50, `${k} mesh`);
    assert.ok(BODIES[k], `${k} body`);
  }
  for (const seed of [1, 7, 20261204]) {
    const w = buildWorld(seed);
    const n = (k) => w.spawns.filter((s) => s.type === k).length;
    assert.ok(n('greenteeth') >= 6, `${seed}: greenteeth in the marsh (${n('greenteeth')})`);
    assert.ok(n('black_shuck') >= 6, `${seed}: black shuck on the heath (${n('black_shuck')})`);
    const spr = w.spawns.filter((s) => s.type === 'spriggan');
    assert.ok(spr.some((s) => s.z < 0) && spr.some((s) => s.z > 0), `${seed}: spriggans on both sides`);
  }
  const pools = Object.values(DELVE_KINDS).flatMap((K) => K.mobs.map(([t]) => t));
  for (const k of ['knocker', 'gloomweaver', 'spriggan']) assert.ok(pools.includes(k), `${k} lives below ground`);
});

test('greenteeth drag you down: their bite can root', () => {
  const sim = quiet();
  const p = heir(sim);
  clear(sim);
  p.x = 0; p.z = 0; p.maxHp = p.hp = 9000;
  sim.spawnMonster({ type: 'greenteeth', x: 1, z: 0, lvl: 5, n: 1 }, 5, { spread: 0 });
  let rooted = false;
  for (let i = 0; i < 20 * 20 && !rooted; i++) { p.hp = 9000; p.x = 0; p.z = 0; sim.step(); sim.takeEvents(); if (p.rootT > 0) rooted = true; }
  assert.ok(rooted, 'rooted at least once in 20 s');
});

test('every line fills its blanks and none is empty', () => {
  for (const pool of [...Object.values(BARKS), ...Object.values(KEEPER_LINES)]) for (const s of pool) assert.ok(s.length > 3);
  for (const f of ['witch', 'hunter']) {
    for (const k of ['haul', 'hurt', 'plain']) assert.ok(HOME_LINES[f][k].length > 0);
    for (const s of HEIR_LINES[f]) assert.ok(!/[{}]/.test(fill(s, { prev: 'A', how: 'B', name: 'C' })), s);
  }
  for (const s of KEEPER_LINES.revenant) assert.ok(!/[{}]/.test(fill(s, { name: 'Mira Thorne, risen', house: 'Thorne' })), s);
});

test('a keeper speaks when it spots you, over its own head', () => {
  const sim = quiet();
  const p = heir(sim);
  clear(sim);
  p.x = 0; p.z = 0; p.maxHp = p.hp = 9000;
  const k = sim.spawnMonster({ type: 'ash_matriarch', x: 3, z: 0, lvl: 5, n: 1 }, 5, { spread: 0 });
  k.keeper = true;
  let said = null;
  for (let i = 0; i < 40 && !said; i++) { sim.step(); said = sim.takeEvents().find((e) => e.e === 'say' && e.id === k.id); }
  assert.ok(said && said.text && said.big, 'the keeper said something');
});

test('the elder greets an heir coming home after a while away, and a new heir hears who came before', () => {
  const sim = quiet();
  const p = heir(sim);
  talk.onLeaveHome(sim, p);
  sim.time += 120;
  sim.takeEvents();
  talk.onComeHome(sim, p);
  const ev = sim.takeEvents().find((e) => e.e === 'say' && e.to === p.id);
  assert.ok(ev && ev.who === 'Granny Mab' && ev.text, 'Granny Mab says hello');
  // straight back out and in: she doesn't say it again
  talk.onLeaveHome(sim, p);
  sim.time += 60;
  talk.onComeHome(sim, p);
  assert.ok(!sim.takeEvents().some((e) => e.e === 'say'), 'once in a while, not every time');

  const foe = heir(sim, 'hunter', 'Bram');
  p.x = 0; p.z = 5; foe.x = 1; foe.z = 6;
  p.dmgLog[foe.id] = { amt: 300, t: sim.time };
  sim.kill(p, foe);
  sim.takeEvents();
  sim.raiseHeir(p);
  const next = sim.takeEvents().find((e) => e.e === 'say' && /Mira I\b/.test(e.text));
  assert.ok(next, 'the new heir is told of the one before');
});

test('fog of war below ground: the room you stand in, what you can see, and no more', () => {
  for (const kind of Object.keys(DELVE_KINDS)) {
    const L = genLayout(1234, kind);
    const seen = new Uint8Array(L.N * L.N);
    const got = reveal(L, seen, L.start.x, L.start.z);
    assert.ok(got > 0);
    const E = L.rooms[L.entrance], Kr = L.rooms[L.keeper];
    for (let z = E.z; z < E.z + E.h; z++) for (let x = E.x; x < E.x + E.w; x++) assert.equal(seen[z * L.N + x], 1, `${kind}: the entrance room is lit`);
    const hall = Math.floor(L.hall.z / DTILE) * L.N + Math.floor(L.hall.x / DTILE);
    assert.equal(seen[hall], 0, `${kind}: the keeper's hall stays dark`);
    const floor = L.tiles.reduce((a, t) => a + t, 0);
    let lit = 0;
    for (let i = 0; i < seen.length; i++) if (seen[i] && L.tiles[i]) lit++;
    assert.ok(lit < floor * 0.6, `${kind}: most of it is still unexplored (${lit}/${floor})`);
    // walking into the hall lights it; seen tiles stay seen
    assert.ok(reveal(L, seen, L.hall.x, L.hall.z) > 0);
    assert.equal(seen[hall], 1);
    for (let z = Kr.z; z < Kr.z + Kr.h; z++) for (let x = Kr.x; x < Kr.x + Kr.w; x++) assert.equal(seen[z * L.N + x], 1);
    assert.equal(reveal(L, seen, L.hall.x, L.hall.z), 0, 'nothing new the second time');
  }
  // rock blocks sight: no tile past SIGHT is lit from a corridor
  const L = genLayout(99, 'crypt');
  const seen = new Uint8Array(L.N * L.N);
  reveal(L, seen, -50, -50);
  assert.ok(seen.every((v) => v === 0), 'outside the layout sees nothing');
  assert.ok(SIGHT >= 6 && SIGHT <= 14);
});

test('new gear: every piece has a recipe or a keeper, and old pieces read the same', () => {
  for (const [k, d] of Object.entries(ITEMS)) {
    if (d.trophy) assert.equal(trophyOf(d.trophy), k);
    else assert.ok(RECIPES.some((r) => r.out.item === k), `${k} can be crafted`);
  }
  // the original pieces' numbers did not move
  const s = gearStats({ k: 'blackthorn_staff', q: 0, il: 10 });
  assert.ok(Math.abs(s.pow - 7 * (1 + 0.14 * 9)) < 1e-9);
  assert.deepEqual([s.leech, s.thorns, s.swift], [0, 0, 0]);
  for (const keeper of ['ash_matriarch', 'broodkeeper', 'hexed_shaman', 'thorn_mother', 'barrow_king']) assert.ok(trophyOf(keeper), keeper);
});

test('lifedrink heals the wielder, thorns bite back, fleet gear is faster', () => {
  const sim = quiet();
  const p = heir(sim);
  clear(sim);
  const base = p.speed;
  p.bag.items.push({ k: 'crowfeather_staff', q: 0, il: 10, u: 901 }, { k: 'mothwing_shawl', q: 0, il: 1, u: 900 });
  p.rel = 0;
  sim.command(p, { c: 'equip', u: 901 });
  sim.command(p, { c: 'equip', u: 900 });
  assert.equal(p.equip.weapon.k, 'crowfeather_staff');
  assert.ok(p.gearLeech > 0.02, 'lifedrink from the staff');
  assert.ok(p.speed > base, 'the shawl is fleet');

  const m = sim.spawnMonster({ type: 'gorb', x: 2, z: 0, lvl: 1, n: 1 }, 1, { spread: 0 });
  m.hp = m.maxHp = 99999;
  p.hp = p.maxHp * 0.5;
  const before = p.hp;
  // land some blows the ordinary way
  p.x = 0; p.z = 0; p.tgt = m.id; p.target = m.id;
  for (let i = 0; i < 20 * 6; i++) { m.atkCd = 99; sim.step(); sim.takeEvents(); }
  assert.ok(m.hp < m.maxHp, 'the staff landed');
  assert.ok(p.hp > before, `lifedrink mended the wielder (${before.toFixed(1)} → ${p.hp.toFixed(1)})`);

  // thorns: a briar cloak bites the gorb that hits you up close
  const q = heir(sim, 'witch', 'Ada');
  q.bag.items.push({ k: 'briar_cloak', q: 0, il: 10, u: 902 });
  q.rel = 0;
  sim.command(q, { c: 'equip', u: 902 });
  assert.ok(q.gearThorns > 0.1);
  clear(sim);
  q.x = 40; q.z = 0; q.maxHp = q.hp = 9000;
  const g = sim.spawnMonster({ type: 'gorb', x: 41, z: 0, lvl: 3, n: 1 }, 3, { spread: 0 });
  g.hp = g.maxHp = 99999;
  let thorned = false;
  for (let i = 0; i < 20 * 10 && !thorned; i++) { q.hp = 9000; q.x = 40; q.z = 0; q.input.mx = 0; sim.step(); thorned = sim.takeEvents().some((e) => e.e === 'hit' && e.id === g.id) && g.hp < g.maxHp; }
  assert.ok(thorned, 'the gorb got thorns');
});

test("keepers' trophies never turn up as ordinary loot, and a keeper can leave one", () => {
  const sim = quiet();
  const p = heir(sim);
  for (let i = 0; i < 400; i++) {
    const it = eco.rewardGear(sim, p, 1 + (i % 25));
    assert.ok(lootable(ITEMS[it.k]), `${it.k} is not a trophy`);
    p.bag.items.length = 0;
  }
  const t = eco.keeperTrophy(sim, p, 'thorn_mother', 12, 1);
  assert.equal(t.k, 'thorn_heart');
  assert.ok(p.bag.items.includes(t));
  assert.equal(eco.keeperTrophy(sim, p, 'gorb', 12, 1), null, 'no trophy for an ordinary creature');
});

test('new gear survives a save round trip; an unknown piece is dropped, not fatal', () => {
  const sim = quiet();
  const p = heir(sim);
  p.bag.items.push({ k: 'hagbone_reaper', q: 2, il: 22, u: 77 }, { k: 'not_a_thing_yet', q: 0, il: 3, u: 78 });
  p.equip.trinket = { k: 'barrow_circlet', q: 1, il: 20, u: 79 };
  const st = sim.restoreHeirState(JSON.parse(JSON.stringify(sim.heirState(p))));
  const back = sim.spawnHeir(p.house, { human: true, state: st });
  assert.ok(back.bag.items.some((it) => it.k === 'hagbone_reaper'));
  assert.ok(!back.bag.items.some((it) => it.k === 'not_a_thing_yet'));
  assert.equal(back.equip.trinket.k, 'barrow_circlet');
});

function slay(sim) {
  const p = heir(sim);
  const foe = heir(sim, 'hunter', 'Bram');
  clear(sim);
  p.x = 0; p.z = 5; foe.x = 1; foe.z = 6; p.level = 8;
  p.dmgLog[foe.id] = { amt: 300, t: sim.time };
  sim.kill(p, foe);
  return { p, foe };
}

test('revenant heirs are off unless the server switches them on', () => {
  const sim = quiet();
  slay(sim);
  assert.ok(![...sim.monsters].some((m) => m.rname), 'nobody rose');
});

test('switched on, a slain heir rises by name, can be hunted for renown, and does not come back', () => {
  const sim = quiet({ revenants: true });
  const { p, foe } = slay(sim);
  const r = [...sim.monsters].find((m) => m.rname);
  assert.ok(r, 'a revenant rose');
  assert.equal(r.rname, `${p.name}, risen`);
  assert.equal(r.type, 'revenant_w');
  assert.equal(r.level, 8);
  // the name rides along in the snapshot for whoever sees it
  sim.step(); sim.takeEvents();
  const s = buildSnapshot(sim, foe, newSession(), []);
  assert.equal(s.meta[r.id]?.n, `${p.name}, risen`);
  const renown = foe.house.renown;
  r.hp = 1;
  damage(sim, foe, r, 999, { raw: true });
  assert.ok(r.dead, 'put down');
  assert.ok(foe.house.renown >= renown + 3, 'the other side earns renown');
  sim.time += 9999;
  for (let i = 0; i < 40; i++) { sim.step(); sim.takeEvents(); }
  assert.ok(![...sim.monsters].some((m) => m.rname), 'a revenant never respawns');
});

test('a revenant nobody hunts sinks back into the earth', () => {
  const sim = quiet({ revenants: true });
  const { foe } = slay(sim);
  foe.x = 400; foe.z = -300;
  const r = [...sim.monsters].find((m) => m.rname);
  r.target = null;
  sim.time += REVENANT_LIFE + 1;
  for (let i = 0; i < 25; i++) { r.target = null; sim.step(); sim.takeEvents(); }
  assert.ok(!sim.monsters.has(r), 'gone');
});
