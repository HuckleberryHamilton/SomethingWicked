// Monsters on screen and the newer creatures: every monster has a mesh, a
// monster that steps back into sight while fading out is shown again, small
// monsters wade instead of sinking, the four later arrivals spawn and fight,
// and the thumb flick dashes the way it was thrown.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { MONSTERS, modelOf } from '../shared/data/monsters.js';
import { buildWorld, WATER_Y } from '../shared/world.js';
import { Sim } from '../shared/sim/sim.js';
import { buildSnapshot, newSession } from '../shared/protocol.js';
import { intake, presence, FADE_MS } from '../client/render/views.js';
import { BODIES, bodyOf, standY, monsterMeshes, cullRadius } from '../client/render/bodies.js';
import { monster } from '../client/render/models.js';
import { flickOf, flickChoices, flickAction, DASH, OFF } from '../client/flick.js';
import { DODGE } from '../shared/data/progression.js';
import { INTEREST_RADIUS } from '../shared/constants.js';

const NEW = ['bristleback', 'carrion_crow', 'ghoul', 'cairn_troll'];
const ent = (id, x, z, type = 'gorb', hp = 100) => [id, 'm', x, z, 0, hp, 0, 5, type, ''];

test('every monster type is drawn with a real mesh and has a body size', () => {
  for (const k of monsterMeshes()) {
    assert.ok(monster(k).count > 50, `${k} has a mesh`);
    assert.ok(BODIES[k], `${k} has a body size`);
  }
  for (const k of Object.keys(MONSTERS)) {
    const m = modelOf(k);
    assert.ok(monsterMeshes().includes(m) || m === 'witch' || m === 'hunter', `${k} draws as ${m}`);
    const b = bodyOf('m', k);
    assert.ok(b.top > 1 && b.tall > 0.5 && cullRadius('m', k) >= 2.5, `${k} sizes`);
  }
});

test('a monster that steps back into sight while fading is shown again, with its health bar', () => {
  const views = new Map();
  intake(views, [ent(1, 0, 0), ent(2, 5, 5)], 0, 100);
  // monster 2 slips out of what the server sends for one snapshot...
  intake(views, [ent(1, 0, 0)], 100, 100);
  assert.ok(views.get(2).gone, 'fading out');
  // ...and is back on the next: it must not stay faded (invisible, no label)
  intake(views, [ent(1, 0, 0), ent(2, 5.2, 5, 'gorb', 80)], 200, 100);
  const v = views.get(2);
  assert.ok(!v.gone, 'shown again');
  assert.equal(presence(v, 5000), 1, 'fully visible long after');
  assert.equal(v.hp, 80);
  // one that really leaves is dropped once the fade is over
  intake(views, [ent(1, 0, 0)], 300, 100);
  intake(views, [ent(1, 0, 0)], 300 + FADE_MS + 1, 100);
  assert.ok(!views.has(2));
});

test('the server sends monsters that wander back and forth over the edge of sight', () => {
  // the case the client has to handle: present, absent, present again within the fade
  const sim = new Sim({ seed: 7, bots: 0, rngSeed: 3 });
  const h = sim.createHouse({ name: 'Edge', given: 'Ada', faction: 'witch', human: true });
  const p = sim.spawnHeir(h, { human: true });
  p.level = 25;
  const sess = newSession(), seenAt = new Map();
  let back = 0, now = 0;
  const views = new Map();
  // the wanderers alone slip out and back only by luck (ids and think phases
  // shift whenever the world gains spawns), so one monster is walked over the
  // edge of sight on purpose: out for 0.3 s every 2 s, well inside the fade
  const R = INTEREST_RADIUS;
  const edger = [...sim.monsters].filter((m) => !m.dead && !m.boss && !m.keeper).sort((a, b) => Math.hypot(a.x, a.z + 260) - Math.hypot(b.x, b.z + 260))[0];
  const placeEdger = (t) => { edger.x = p.x + (t % 2 < 0.3 ? R + 3 : R - 3); edger.z = p.z; edger.hp = edger.maxHp; };
  let edgerBack = 0;
  for (let i = 0; i < 20 * 120; i++) {
    const t = i / 20;
    p.x = Math.sin(t / 3) * 30; p.z = -260 + Math.cos(t / 4) * 40; p.hp = p.maxHp; p.lastAct = sim.time;
    placeEdger(t);
    sim.step(); sim.takeEvents();
    placeEdger(t);
    if (i % 2) continue;
    now += 100;
    const s = buildSnapshot(sim, p, sess, []);
    intake(views, s.ents, now, 100);
    for (const e of s.ents) {
      if (e[1] !== 'm') continue;
      if (seenAt.has(e[0]) && now - seenAt.get(e[0]) > 100 && now - seenAt.get(e[0]) <= FADE_MS) { back++; if (e[0] === edger.id) edgerBack++; }
      seenAt.set(e[0], now);
      assert.ok(!views.get(e[0]).gone, 'every monster in the snapshot is drawn');
    }
  }
  assert.ok(edgerBack >= 30, `the walked monster slipped out and back every pass (${edgerBack})`);
  assert.ok(back >= edgerBack, 'some monsters did slip out and back (the bug needed this)');
});

test('small monsters wade in deep water instead of vanishing under it', () => {
  const world = { heightAt: () => WATER_Y - 1.3, waterAt: () => 1 };
  const tall = BODIES.gorblet.tall;
  assert.ok(standY(world, 0, 0, tall) + tall > WATER_Y + 0.3, 'its top shows above the water');
  const dry = { heightAt: () => 2, waterAt: () => 0 };
  assert.equal(standY(dry, 0, 0, tall), 2, 'on land, feet on the ground');
  const pit = { heightAt: () => WATER_Y - 2, waterAt: () => 0 };
  assert.equal(standY(pit, 0, 0, tall), WATER_Y - 2, 'a dry pit is not water');
});

test('the four new monsters spawn in their country on both sides of the valley', () => {
  for (const seed of [1, 7, 20261204]) {
    const w = buildWorld(seed);
    for (const k of NEW) {
      const sp = w.spawns.filter((s) => s.type === k);
      assert.ok(sp.length >= 4, `${seed}: ${k} spawns (${sp.length})`);
      if (k !== 'ghoul') assert.ok(sp.some((s) => s.z < 0) && sp.some((s) => s.z > 0), `${seed}: ${k} on both sides`);
    }
    const lv = (k) => w.spawns.filter((s) => s.type === k).map((s) => s.lvl);
    assert.ok(Math.min(...lv('bristleback')) >= 3);
    assert.ok(Math.min(...lv('cairn_troll')) >= 12);
    assert.ok(Math.min(...lv('ghoul')) >= 14);
    assert.ok(w.spawns.some((s) => s.type === 'barrow_wight'), 'wights still walk the middle');
  }
});

test('adding them moved no spawn point', () => {
  // the later arrivals only change a spawn's type, never where spawns are or
  // their level: these fingerprints were taken from the world before them
  const want = { 1: [702, 768695393], 7: [703, 324041548], 20261204: [701, -301905440] };
  for (const [seed, [n, fp]] of Object.entries(want)) {
    const w = buildWorld(Number(seed));
    let h = 0;
    for (const s of w.spawns.slice(0, w.spawnsCore ?? w.spawns.length)) h = (h * 31 + Math.round(s.x * 10) * 7 + Math.round(s.z * 10) + s.lvl * 13) % 1000000007;
    assert.deepEqual([w.spawnsCore ?? w.spawns.length, h], [n, fp], `seed ${seed}`);
  }
});

test('the new monsters fight: the ghoul mends on its bites, trolls and boars telegraph', () => {
  const sim = new Sim({ seed: 7, bots: 0, rngSeed: 5 });
  const h = sim.createHouse({ name: 'Bait', given: 'Bo', faction: 'hunter', human: true });
  const p = sim.spawnHeir(h, { human: true });
  for (const m of [...sim.monsters]) sim.despawnMonster(m);
  p.x = 0; p.z = 0; p.level = 6; p.maxHp = p.hp = 5000;
  const g = sim.spawnMonster({ type: 'ghoul', x: 1.2, z: 0, lvl: 6, n: 1 }, 6, { spread: 0 });
  g.hp = g.maxHp * 0.5;
  let tele = 0, mended = 0, bites = 0;
  for (let i = 0; i < 20 * 8; i++) {
    p.hp = 5000; p.x = 0; p.z = 0;
    const before = g.hp;
    sim.step();
    const ev = sim.takeEvents();
    // the heir hits back, so only count steps where the ghoul bit and nothing hit it
    if (ev.some((e) => e.e === 'swing' && e.id === g.id) && !ev.some((e) => e.e === 'hit' && e.id === g.id)) {
      bites++;
      if (g.hp > before) mended++;
    }
  }
  assert.ok(bites > 0 && mended === bites, `ghoul mended on its bites (${mended}/${bites})`);
  for (const k of ['cairn_troll', 'bristleback']) {
    for (const m of [...sim.monsters]) sim.despawnMonster(m);
    sim.spawnMonster({ type: k, x: 1.5, z: 0, lvl: 6, n: 1 }, 6, { spread: 0 });
    tele = 0;
    for (let i = 0; i < 20 * 12; i++) { p.hp = 5000; p.x = 0; p.z = 0; sim.step(); tele += sim.takeEvents().filter((e) => e.e === 'tele').length; }
    assert.ok(tele > 0, `${k} winds up a telegraphed blow`);
  }
});

test('a flick is a quick throw, not a walk or a tap', () => {
  assert.deepEqual(flickOf(80, 0, 120), [1, 0]);
  assert.equal(flickOf(80, 0, 600), null, 'held: the stick');
  assert.equal(flickOf(10, 0, 60), null, 'too short: a tap');
  assert.equal(flickOf(40, 0, 240), null, 'too slow');
  const d = flickOf(0, -60, 90);
  assert.ok(d && d[1] === -1);
});

test('the flick can be set to the dash, anything on the bar, any spare, or off', () => {
  const me = { ab: ['hex', 'ward', 'curse'], sp: [['blink', 0, 8, 10]] };
  assert.deepEqual(flickChoices(me), [DASH, 'hex', 'ward', 'curse', 'blink', OFF]);
  assert.deepEqual(flickChoices(null), [DASH, OFF], 'before you own anything: dash or off');
  assert.equal(flickAction('hex', me), 'hex', 'a slotted ability: redundant, still allowed');
  assert.equal(flickAction('blink', me), 'blink');
  assert.equal(flickAction('gone_ability', me), DASH, 'an ability this heir lacks falls back to the dash');
  assert.equal(flickAction(OFF, me), OFF);
  assert.equal(flickAction(undefined, me), DASH);
});

test('a flicked dash goes the way it was thrown, not the way you walk', () => {
  const sim = new Sim({ seed: 7, bots: 0, rngSeed: 1 });
  const h = sim.createHouse({ name: 'Flick', given: 'Fen', faction: 'witch', human: true });
  const p = sim.spawnHeir(h, { human: true });
  sim.setInput(p, { mx: 1, mz: 0 });
  sim.setInput(p, { mx: 1, mz: 0, dodge: [0, -1], act: true });
  assert.ok(p.dashT > 0);
  assert.ok(p.dashVz < 0 && Math.abs(p.dashVx) < 1e-9, 'dashed along -z, not along the stick');
  assert.ok(Math.abs(Math.hypot(p.dashVx, p.dashVz) - DODGE.dist / DODGE.dur) < 1e-6);
  // a plain dodge still follows the stick; junk directions are ignored
  const h2 = sim.createHouse({ name: 'Plain', given: 'Pip', faction: 'witch', human: true });
  const q = sim.spawnHeir(h2, { human: true });
  sim.setInput(q, { mx: 1, mz: 0, dodge: /** @type {any} */ (['x', null]) });
  assert.ok(q.dashVx > 0, 'bad direction: the stick decides');
});
