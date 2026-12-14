// rev10: the Deeps' own life. The lantern and the dark, the keepers in the
// deep halls, the cave monsters' ways (moths at the light, hobs by ear, the
// blindworm under the floor), the hazards, the Names Wall and lost packs,
// and the flanks filled.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Sim } from '../shared/sim/sim.js';
import * as caves from '../shared/sim/caves.js';
import { dressOf, FLOODED } from '../shared/caves.js';
import { buildWorld } from '../shared/world.js';
import { inCaveSpace } from '../shared/caves.js';
import { damage } from '../shared/sim/combat.js';

const SEED = 20261204;
const quiet = () => new Sim({ seed: SEED, bots: 0, rngSeed: 1 });
function heir(sim, faction, level = 20, at = {}) {
  const h = sim.createHouse({ name: 'Test' + sim.nextId, given: 'Aric', faction, human: true, persona: 'steady' });
  return sim.spawnHeir(h, { human: true, state: { level, ...at } });
}
/** Put a player down below in a network, in the middle of a chamber. */
function down(sim, p, net, c) {
  p.x = c.x + net.dx; p.z = c.z;
  sim.step();
}
const shallow = (net) => net.chambers.find((c) => c.kind === 'chamber' && c.depth < 0.3);

test('a lit lantern shows you far and makes you seen; in the dark witches see a little, hunters less', () => {
  const sim = quiet();
  const net = sim.world.caves.find((n) => n.owner === 'hunter');
  const c = shallow(net);
  const h = heir(sim, 'hunter', 10), w = heir(sim, 'hunter', 10);
  w.faction = 'witch';
  down(sim, h, net, c); down(sim, w, net, c);
  assert.equal(h.lamp, true, 'hunters go down with the lantern lit');
  assert.equal(w.lamp, false, 'witches go down in the dark');
  assert.ok(h.lit && h.caveSight >= 12 && h.noticeR === caves.NOTICE_LIT);
  assert.ok(!w.lit && w.caveSight >= 6 && w.caveSight < 8 && w.noticeR === caves.NOTICE_DARK);
  assert.ok(sim.command(h, { c: 'area', k: 'lamp', on: false }).ok);
  sim.step();
  assert.ok(!h.lit && h.caveSight === 3 + (h.gearDark || 0), 'a hunter in the dark sees 3 m');
  // the snapshot's me carries the cave and the sight
  const me = caves.view(sim, h);
  assert.equal(me.cv, net.id);
  assert.equal(me.dk, h.caveSight);
  // back up top, nothing of it stays
  h.x = 0; h.z = 0; sim.step();
  assert.ok(!h.lit && h.noticeR == null && caves.view(sim, h).cv == null);
});

test('monsters below notice a lit heir from far off and a dark one only close', () => {
  const d = { aggro: 8 };
  assert.equal(caves.noticeAt(d, 8, { lit: true }), caves.NOTICE_LIT);
  assert.equal(caves.noticeAt(d, 8, { lit: false }), caves.NOTICE_DARK);
  assert.equal(caves.noticeAt({ aggro: 3, blind: true }, 3, { lit: true }), 3, 'blind things do not care for light');
  assert.equal(caves.noticeAt({ aggro: 4, special: 'lightdraw' }, 4, { lit: true }), caves.MOTH_DRAW, 'moths come to light from far');
  assert.equal(caves.noticeAt(d, 3.2, { lit: true }), 3.2, 'a badly outlevelled monster still lets you be');
});

test('every deep hall has its keeper: the Knucker where the river runs, Old Hob in the dry', () => {
  const sim = quiet();
  for (const net of sim.world.caves) {
    const hall = net.chambers.find((c) => c.kind === 'hall');
    const k = [...sim.monsters].find((m) => m.keeper && caves.netAt(sim, m.x) === net);
    assert.ok(k, `${net.name} has a keeper`);
    assert.equal(k.type, FLOODED.has(net.id) ? 'knucker' : 'old_hob');
    assert.ok(Math.hypot(k.x - net.dx - hall.x, k.z - hall.z) < hall.r + 2, 'in the deep hall');
    assert.equal(k.spawn.respawn, caves.KEEPER_RESPAWN);
  }
});

test('the Deeps hold their own monsters, and the flanks are filled', () => {
  const sim = quiet();
  const types = new Set([...sim.monsters].filter((m) => inCaveSpace(m.x)).map((m) => m.type));
  for (const t of ['lampmoth', 'hushhob', 'blindworm']) assert.ok(types.has(t), `${t} lives below`);
  const flank = /** @type {any} */ (sim).caveSpawns.filter((s) => s.flank);
  assert.ok(flank.length >= 12, `${flank.length} flank spawns`);
  for (const s of flank) assert.ok(!inCaveSpace(s.x));
});

test('the cave nodes and the flank nodes come after the valley\'s own, and keep it as it was', () => {
  const w = buildWorld(SEED);
  assert.ok(w.nodesCore > 0 && w.nodes.length > w.nodesCore);
  const extra = w.nodes.slice(w.nodesCore);
  assert.ok(extra.some((n) => n.k === 'glowcap' && inCaveSpace(n.x)) && extra.some((n) => n.k === 'jet'));
  assert.ok(extra.some((n) => n.k === 'glowcap' && !inCaveSpace(n.x)), 'glowcaps leak out at the mouths');
  w.nodes.forEach((n, i) => assert.equal(n.id, i));
});

test('a blindworm gone under the floor cannot be struck, and comes up under you', () => {
  const sim = quiet();
  const net = sim.world.caves.find((n) => n.chambers.some((c) => c.depth > 0.6));
  const c = net.chambers.filter((c) => c.kind !== 'mouth').sort((a, b) => b.r - a.r)[0];
  const p = heir(sim, net.owner, 25);
  down(sim, p, net, c);
  p.maxHp = p.hp = 1e6;
  const worm = sim.spawnMonster({ type: 'blindworm', x: p.x + 7, z: p.z, lvl: 20, n: 1 }, 20, { spread: 0 });
  caves.clamp(sim, worm, p.x, p.z);
  worm.target = p.id;
  let went = false, rose = false;
  for (let i = 0; i < 20 * 12 && !rose; i++) {
    p.hp = 1e6;
    sim.step();
    if (worm.under > sim.time) { went = true; assert.equal(damage(sim, p, worm, 50, {}), 0, 'no blow lands on it'); }
    if (went && worm.wind > 0) rose = true;
  }
  assert.ok(went, 'it went under');
  assert.ok(rose, 'it came up with a slam');
});

test('three lamp-moths on a heir put the lantern out', () => {
  const sim = quiet();
  const net = sim.world.caves.find((n) => n.owner === 'hunter');
  const p = heir(sim, 'hunter', 10);
  down(sim, p, net, shallow(net));
  p.maxHp = p.hp = 1e6;
  const ms = [0, 1, 2].map(() => sim.spawnMonster({ type: 'lampmoth', x: p.x + 1, z: p.z, lvl: 8, n: 1 }, 8, { spread: 0.5 }));
  for (const m of ms) { caves.clamp(sim, m, p.x, p.z); m.target = p.id; }
  let snuffed = false;
  for (let i = 0; i < 20 * 15 && !snuffed; i++) { p.hp = 1e6; sim.step(); snuffed = p.snuffUntil > sim.time; }
  assert.ok(snuffed, 'the lantern went out');
  sim.step();
  assert.ok(!p.lit || p.flashUntil > sim.time || p.glowUntil > sim.time);
});

test('firedamp goes up when fire is thrown into it, hurting everyone near', () => {
  const sim = quiet();
  const net = sim.world.caves[0];
  const k = dressOf(net, sim.world.seed).firedamp[0];
  const p = heir(sim, net.owner, 20);
  p.x = k.x + net.dx; p.z = k.z;
  sim.step();
  const hp = p.hp;
  sim.emit({ e: 'fx', k: 'hexfire', x: p.x, z: p.z, r: 3 });
  sim.step();
  assert.ok(p.hp < hp - p.maxHp * 0.3, 'the blast took a big bite');
  const hp2 = p.hp;
  sim.emit({ e: 'fx', k: 'hexfire', x: p.x, z: p.z, r: 3 });
  sim.step();
  assert.ok(p.hp >= hp2 - 1, 'and not again so soon');
});

test('bad air drains AP and health in the dry networks', () => {
  const sim = quiet();
  const net = sim.world.caves.find((n) => !FLOODED.has(n.id) && dressOf(n, sim.world.seed).damp.length);
  const k = dressOf(net, sim.world.seed).damp[0];
  const p = heir(sim, net.owner, 20);
  p.x = k.x + net.dx; p.z = k.z;
  const hp = p.hp;
  for (let i = 0; i < 60; i++) { p.x = k.x + net.dx; p.z = k.z; p.ap = Math.min(p.ap, 50); sim.step(); }
  assert.ok(p.hp < hp, 'it hurts to breathe');
});

test('the Names Wall reads the season\'s fallen of its side, and a lost pack is searched once', () => {
  const sim = quiet();
  const net = sim.world.caves[0];
  const D = dressOf(net, sim.world.seed);
  const p = heir(sim, net.owner, 15);
  p.x = D.wall.x + net.dx; p.z = D.wall.z; sim.step();
  let r = sim.command(p, { c: 'area', k: 'names' });
  assert.ok(r.ok && /bare/.test(r.msg));
  sim.memorial.push({ heir: 'Mira Thorne II', season: sim.season.n, faction: net.owner, cave: net.name });
  r = sim.command(p, { c: 'area', k: 'names' });
  assert.ok(r.ok && r.msg.includes('Mira Thorne II'), r.msg);
  const pk = D.packs[0];
  p.x = pk.x + net.dx; p.z = pk.z; sim.step();
  const g = p.bag.gold;
  assert.ok(sim.command(p, { c: 'area', k: 'pack' }).ok);
  assert.ok(p.bag.gold > g);
  assert.ok(!sim.command(p, { c: 'area', k: 'pack' }).ok, 'once only');
  // both packs found: the foreman rises in the Sump for that House
  const pk2 = D.packs[1];
  p.x = pk2.x + net.dx; p.z = pk2.z; sim.step();
  assert.ok(sim.command(p, { c: 'area', k: 'pack' }).ok);
  assert.ok([...sim.monsters].some((m) => m.type === 'foremans_bones' && m.owners?.has(p.houseId)));
});

test('a heir slain under the contested middle is cut into the wall', () => {
  const sim = quiet();
  const net = sim.world.caves[0];
  const hall = net.chambers.find((c) => c.kind === 'hall');
  const p = heir(sim, net.owner, 15);
  p.x = hall.x + net.dx; p.z = hall.z; sim.step();
  for (const m of [...sim.monsters]) if (Math.hypot(m.x - p.x, m.z - p.z) < 30) { sim.monsters.delete(m); sim.ents.delete(m.id); }
  const foe = heir(sim, net.owner === 'witch' ? 'hunter' : 'witch', 25);
  foe.x = p.x + 1; foe.z = p.z;
  p.hp = 1;
  damage(sim, foe, p, 999, { raw: true });
  const rec = sim.memorial.find((r) => r.heir === p.ledger.heir);
  if (rec) assert.equal(rec.cave, net.name);
  else assert.equal(p.ledger.cave, net.name);
});

test('a heir knocked out below wakes outside their home mouth; the bag stays down in the dark', () => {
  const sim = quiet();
  for (const faction of ['witch', 'hunter']) {
    const net = sim.world.caves.find((n) => n.owner === faction);
    const p = heir(sim, faction, 12);
    down(sim, p, net, shallow(net));
    const fellX = p.x;
    assert.ok(inCaveSpace(fellX));
    sim.kill(p, null);
    assert.ok(!p.dead, `${faction}: fallen, not slain`);
    assert.ok(!inCaveSpace(p.x), `${faction}: woke up top`);
    const m = net.mouths.find((x) => x.kind === 'home');
    assert.ok(Math.hypot(p.x - m.x, p.z - m.z) < 4, `${faction}: at the home mouth of ${net.name}`);
    const hearth = sim.world.towns[faction].hearth;
    assert.ok(Math.hypot(p.x - hearth.x, p.z - hearth.z) > 20, `${faction}: not at the hearth`);
    assert.ok([...sim.caches].some((c) => inCaveSpace(c.x)), `${faction}: the bag lies below`);
  }
});
