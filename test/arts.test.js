// @ts-check
// rev18: the wider library (five new abilities a side) and the callings'
// level 16 specials. Each does what its description says, holds back where it
// says it does, and leaves nothing behind when its heir falls.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Sim } from '../shared/sim/sim.js';
import { recalc, damage, addBleed, castKey } from '../shared/sim/combat.js';
import { ABILITIES, AFFINITIES, RELICS, ABILITY_BY_KEY, effectiveLoadout } from '../shared/data/progression.js';
import { buildSnapshot, newSession, F } from '../shared/protocol.js';
import { MONSTERS } from '../shared/data/monsters.js';
import { artFx, flightEdge, drawFlight, drawArtFx } from '../client/render/arts.js';
import { mat4 } from '../client/render/mat.js';

const quiet = () => new Sim({ seed: 7, bots: 0, rngSeed: 1 });
function heir(sim, faction, level = 20, aff = null, x = 0, z = -200) {
  const h = sim.createHouse({ name: 'Test', given: 'Aric', faction, human: true });
  const p = sim.spawnHeir(h, { human: true });
  p.level = level;
  if (aff) assert.ok(sim.command(p, { c: 'affinity', key: aff }).ok);
  p.x = x; p.z = faction === 'hunter' ? -z : z; p.rel = 1;
  recalc(sim, p); p.hp = p.maxHp;
  p.autoOn = false; p.crit = 0;
  p.ap = p.maxAp = 500;
  return p;
}
const run = (sim, sec, each) => { const evs = []; for (let i = 0; i < Math.round(sec * 20); i++) { sim.step(); evs.push(...sim.takeEvents()); each?.(); } return evs; };
/** `n` tough wild creatures where you say, everything else sent away. */
function foes(sim, p, spots, type = 'gorb') {
  const all = [...sim.monsters].filter((x) => !x.boss && !x.owners && !x.elite && !x.ally);
  const list = spots.map(([dx, dz]) => {
    const m = all.pop();
    m.type = type; m.family = MONSTERS[type].family; m.r = MONSTERS[type].r;
    m.x = p.x + dx; m.z = p.z + dz; m.hp = m.maxHp = 90000; m.armor = 0; m.dmg = 1;
    m.home = { x: m.x, z: m.z };
    return m;
  });
  for (const m of all) if (Math.hypot(m.x - p.x, m.z - p.z) < 60) { m.x = m.home.x = 0; m.z = m.home.z = p.z < 0 ? 560 : -560; }
  sim.wake = null; sim.step(); sim.step(); sim.takeEvents();
  list.forEach((m, i) => { m.x = p.x + spots[i][0]; m.z = p.z + spots[i][1]; m.atkCd = 0; m.moving = false; });
  sim.step(); sim.takeEvents();
  return list;
}
const use = (sim, p, key) => { p.cds = [0, 0, 0]; p.spare = {}; p.ap = 500; castKey(sim, p, key); return p.spare[key] > 0 || p.cds.some((c) => c > 0); };
const d = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
const lost = (m) => m.maxHp - m.hp;

test('something new comes at every level from 3 to 23', () => {
  for (const f of ['witch', 'hunter']) {
    const lv = new Set([...ABILITIES[f], ...RELICS, ...Object.values(AFFINITIES).filter((a) => a.faction === f).flatMap((a) => a.abilities)].map((a) => a.lvl));
    for (let l = 3; l <= 23; l++) assert.ok(lv.has(l), `${f}: nothing new at level ${l}`);
  }
  // both sides learn at the same levels
  assert.deepEqual(ABILITIES.witch.map((a) => a.lvl).sort(), ABILITIES.hunter.map((a) => a.lvl).sort());
});

test('a loadout saved before rev18 is untouched', () => {
  for (const [f, keys] of /** @type {const} */ ([['witch', ['soul_leech', 'broom', 'blood_price']], ['hunter', ['deadeye', 'volley', 'grapple']]])) {
    assert.deepEqual(effectiveLoadout(f, [...keys], 25).map((a) => a.key), keys);
  }
});

test('Widdershins flings foes back and slows them; Blunderbuss hits harder up close, and only in front', () => {
  const sim = quiet(), w = heir(sim, 'witch');
  const [a] = foes(sim, w, [[0, 2]]);
  const was = d(a, w);
  assert.ok(use(sim, w, 'widdershins'));
  assert.ok(d(a, w) > was + 2.5, `flung ${was} -> ${d(a, w)}`);
  assert.ok(lost(a) > 0 && a.slowUntil > sim.time);

  const s2 = quiet(), h = heir(s2, 'hunter');
  const [near, far, back] = foes(s2, h, [[0, 2], [0.4, 5.5], [0, -3.4]]);
  h.target = near.id;
  assert.ok(use(s2, h, 'blunderbuss'));
  assert.ok(lost(near) > lost(far) && lost(far) > 0, 'hardest up close');
  assert.equal(lost(back), 0, 'nothing behind you');
  assert.ok(near.z - h.z > 3, 'knocked back');
});

test('Murder of Crows flies on to three more foes, weaker each time', () => {
  const sim = quiet(), p = heir(sim, 'witch');
  const ms = foes(sim, p, [[0, 4], [0, 7], [0, 10], [0, 13], [0, 16]]);
  p.target = ms[0].id;
  assert.ok(use(sim, p, 'crow_murder'));
  const hurt = ms.map(lost);
  assert.deepEqual(hurt.map((x) => x > 0), [true, true, true, true, false]);
  assert.ok(hurt[0] > hurt[3] * 1.2);
});

test('Powder Keg goes off after its fuse, not before', () => {
  const sim = quiet(), p = heir(sim, 'hunter');
  const [a, b] = foes(sim, p, [[0, 5], [1.5, 5]]);
  p.target = a.id;
  a.rootT = b.rootT = 9; p.atkCd = 99;
  assert.ok(use(sim, p, 'powder_keg'));
  run(sim, 0.9);
  assert.equal(lost(a), 0);
  run(sim, 0.4);
  assert.ok(lost(a) > 0 && lost(b) > 0);
  assert.ok(![...sim.zones].some((z) => z.k === 'keg'), 'and it is gone');
});

test('Evil Eye sends creatures running, but not the great ones', () => {
  const sim = quiet(), p = heir(sim, 'witch');
  const [a, k] = foes(sim, p, [[0, 3], [2, 2]]);
  k.keeper = true;
  a.target = k.target = p.id;
  assert.ok(use(sim, p, 'evil_eye'));
  run(sim, 1.5);
  assert.ok(d(a, p) > 5, `it ran (${d(a, p)})`);
  assert.ok(d(k, p) < 4, 'a keeper stood its ground');
  const snap = buildSnapshot(sim, p, newSession(), []);
  assert.ok(snap.ents.find((e) => e[0] === a.id)[6] & F.AFRAID);
});

test('Cold Iron turns three blows and no more, and staggers whoever struck', () => {
  const sim = quiet(), p = heir(sim, 'hunter');
  const [m] = foes(sim, p, [[0, 2]]);
  const hit = () => { p.hp = p.maxHp; damage(sim, m, p, 100, { raw: true }); return p.maxHp - p.hp; };
  const bare = hit();
  assert.ok(use(sim, p, 'cold_iron'));
  for (let i = 0; i < 3; i++) assert.ok(hit() < bare * 0.25, `blow ${i + 1} glances off`);
  assert.ok(m.beguiled > sim.time, 'staggered');
  assert.equal(hit(), bare, 'the fourth lands');
});

test('Poppet repeats a third of the harm; if its foe falls, the nearest one takes it', () => {
  const sim = quiet(), p = heir(sim, 'witch');
  const [a, b] = foes(sim, p, [[0, 4], [2, 4]]);
  a.rootT = b.rootT = 60;
  p.target = a.id;
  assert.ok(use(sim, p, 'poppet'));
  p.target = null;
  damage(sim, p, a, 40, { raw: true });
  const before = lost(a);
  run(sim, 6.2);
  assert.ok(Math.abs(lost(a) - before - 14) < 1.5, `a third of 40 again (${lost(a) - before})`);
  p.target = a.id;
  assert.ok(use(sim, p, 'poppet'));
  p.target = null;
  const bWas = lost(b);
  a.hp = 40;
  damage(sim, p, a, 40, { raw: true });
  assert.ok(a.dead);
  run(sim, 0.2);
  assert.ok(lost(b) > bWas, 'the nearest foe took it');
});

test('Quickdraw shoots faster and gives AP back', () => {
  const shots = (quick) => {
    const sim = quiet(), p = heir(sim, 'hunter');
    const [m] = foes(sim, p, [[0, 5]]);
    m.rootT = 60; p.autoOn = true; p.target = m.id;
    if (quick) assert.ok(use(sim, p, 'quickdraw'));
    p.target = m.id;
    return run(sim, 5.5).filter((e) => e.e === 'hit' && e.id === m.id).length;
  };
  const slow = shots(false), fast = shots(true);
  assert.ok(fast >= slow * 1.35, `${slow} -> ${fast}`);
});

test('Witching Hour slows, withers and stays the blows of creatures in it', () => {
  const bites = (on) => {
    const sim = quiet(), p = heir(sim, 'witch');
    const [m] = foes(sim, p, [[0, 1.6]]);
    m.target = p.id; p.target = m.id;
    if (on) assert.ok(use(sim, p, 'witching_hour'));
    p.target = null;
    const n = run(sim, 4.8, () => { p.hp = p.maxHp; }).filter((e) => e.e === 'hit' && e.id === p.id).length;
    if (on) assert.ok(lost(m) > 0 && m.slowK === 0.4);
    return n;
  };
  assert.ok(bites(true) < bites(false), 'fewer bites');
});

test('Spring Gun stands where it is set and shoots for you, one at a time', () => {
  const sim = quiet(), p = heir(sim, 'hunter');
  const [m] = foes(sim, p, [[0, 6]]);
  m.rootT = 60;
  assert.ok(use(sim, p, 'spring_gun'));
  const gun = [...sim.monsters].find((x) => x.type === 'spring_gun');
  const at = { x: gun.x, z: gun.z };
  p.target = null;
  run(sim, 4);
  assert.ok(lost(m) > 0, 'it shoots');
  assert.deepEqual({ x: gun.x, z: gun.z }, at, 'and stays put');
  assert.ok(use(sim, p, 'spring_gun'));
  run(sim, 0.2);
  assert.equal([...sim.monsters].filter((x) => x.type === 'spring_gun').length, 1);
  run(sim, 9.5);
  assert.equal([...sim.monsters].filter((x) => x.type === 'spring_gun').length, 0, 'gone when its time is up');
});

// ── the callings' specials ─────────────────────────────────────────────
function party(sim, faction, aff) {
  const p = heir(sim, faction, 20, aff), kin = heir(sim, faction, 20);
  kin.x = p.x + 1.5; kin.z = p.z;
  sim.command(p, { c: 'invite', id: kin.id });
  sim.command(kin, { c: 'accept' });
  if (!p.partyId) { p.partyId = kin.partyId = 'test'; sim.parties.set('test', { id: 'test', leader: p.id, members: new Set([p.id, kin.id]) }); }
  assert.ok(sim.partyMembers(p).includes(kin), 'one party');
  return [p, kin];
}

test('Leechcraft mends whoever lands a blow, kin too', () => {
  const sim = quiet(), [p, kin] = party(sim, 'witch', 'healer');
  const [m] = foes(sim, p, [[0, 3]]);
  assert.ok(use(sim, p, 'leechcraft'));
  for (const e of [p, kin]) { e.hp = 10; damage(sim, e, m, 100, { raw: true }); assert.ok(e.hp >= 25, `mended to ${e.hp}`); }
});

test('Hellmouth drags foes in, then erupts', () => {
  const sim = quiet(), p = heir(sim, 'witch', 20, 'warlock');
  const [a, b] = foes(sim, p, [[0, 7], [3.4, 7]]);
  p.target = a.id;
  a.rootT = b.rootT = 60;
  assert.ok(use(sim, p, 'hellmouth'));
  p.target = null;
  run(sim, 1.2);
  assert.ok(d(a, b) < 1.6, `dragged together (${d(a, b)})`);
  assert.equal(lost(b), 0);
  run(sim, 0.5);
  assert.ok(lost(a) > 0 && lost(b) > 0, 'and burst');
});

test('Sin-Eater takes part of kin’s harm and mends half of it at the end', () => {
  const sim = quiet(), [p, kin] = party(sim, 'witch', 'hexguard');
  const [m] = foes(sim, p, [[0, 30]]);
  kin.armor = p.armor = 0;
  assert.ok(use(sim, p, 'sin_eater'));
  const k0 = kin.hp, p0 = p.hp;
  damage(sim, m, kin, 50, { raw: true });
  assert.ok(Math.abs(k0 - kin.hp - 30) < 1, `kin took three fifths (${k0 - kin.hp})`);
  assert.ok(p.hp < p0 && p.hp > p0 - 22, 'the Hexguard took the rest');
  const low = p.hp;
  p.lastHit = sim.time + 99; // no plain regen in the way
  run(sim, 6.2);
  assert.ok(p.hp > low + 5, 'and half came back');
});

test('Lullaby puts creatures to sleep until they are struck, and the waking blow is heavier', () => {
  const sim = quiet(), p = heir(sim, 'witch', 20, 'siren');
  const [a, b, k] = foes(sim, p, [[0, 3], [2, 3], [-2, 3]]);
  k.keeper = true;
  for (const m of [a, b, k]) m.target = p.id;
  assert.ok(use(sim, p, 'lullaby'));
  const at = { x: a.x, z: a.z };
  p.hp = p.maxHp;
  run(sim, 1);
  assert.deepEqual({ x: a.x, z: a.z }, at, 'fast asleep');
  assert.ok(!(k.sleepUntil > sim.time), 'a keeper has heard it before');
  damage(sim, p, a, 100, { raw: true });
  assert.ok(Math.abs(lost(a) - 150) < 1);
  damage(sim, p, a, 100, { raw: true });
  assert.ok(Math.abs(lost(a) - 250) < 1, 'only the waking blow');
  assert.ok(b.sleepUntil > sim.time, 'the other sleeps on');
});

test('the White Hart mends its party and heartens the Druid’s creatures', () => {
  const sim = quiet(), p = heir(sim, 'witch', 20, 'druid');
  foes(sim, p, [[0, 40]]);
  assert.ok(use(sim, p, 'white_hart'));
  assert.ok(use(sim, p, 'pack'));
  p.hp = p.maxHp * 0.3; p.lastHit = sim.time + 99;
  const low = p.hp;
  run(sim, 3);
  assert.ok(p.hp > low + p.maxHp * 0.03, 'mending');
  const wolf = [...sim.monsters].find((x) => x.type === 'spirit_wolf');
  assert.ok(wolf.hartUntil > sim.time);
});

test('Bell, Book and Candle strikes off what holds you, and nothing takes hold after', () => {
  const sim = quiet(), [p, kin] = party(sim, 'hunter', 'purifier');
  const [m, bones] = foes(sim, p, [[0, 3], [2, 3]]);
  bones.family = 'undead'; bones.type = 'skeleton';
  kin.rootT = 5; kin.dots = [{ rate: 5, t: 5, src: m }];
  assert.ok(use(sim, p, 'bell_book'));
  assert.ok(kin.rootT <= 0 && !kin.dots.length && kin.shield > 0);
  assert.ok(lost(bones) > 0 && lost(m) === 0, 'only the undead burn');
  kin.rootT = 3; sim.step();
  assert.ok(kin.rootT <= 0, 'free again at once');
});

test('Bloodletting bleeds out what already bleeds, and cuts what does not', () => {
  const sim = quiet(), p = heir(sim, 'hunter', 20, 'slayer');
  const [a, b] = foes(sim, p, [[0, 3], [2, 3]]);
  addBleed(sim, a, 200, 8, p);
  p.hp = p.maxHp * 0.5;
  const low = p.hp;
  assert.ok(use(sim, p, 'bloodletting'));
  assert.ok(lost(a) > 200, `all of it at once (${lost(a)})`);
  assert.ok(!a.dots.some((x) => x.src === p) && !(a.bleedUntil > sim.time));
  assert.ok(p.hp > low, 'and it mends');
  assert.ok(b.bleedUntil > sim.time, 'the other starts to bleed');
});

test('the Standard shelters kin who stand by it, and no one else', () => {
  const sim = quiet(), [p, kin] = party(sim, 'hunter', 'templar');
  const [m] = foes(sim, p, [[0, 30]]);
  const hit = () => { kin.hp = kin.maxHp; damage(sim, m, kin, 100, { raw: true }); return kin.maxHp - kin.hp; };
  const bare = hit();
  assert.ok(use(sim, p, 'standard'));
  run(sim, 0.4);
  assert.ok(Math.abs(hit() - bare * 0.75) < 1);
  kin.x += 12; run(sim, 1);
  assert.equal(hit(), bare);
});

test('Trial by Ordeal keeps creatures inside its ring', () => {
  const sim = quiet(), p = heir(sim, 'hunter', 20, 'inquisitor');
  const [m] = foes(sim, p, [[0, 7]], 'ashwolf');
  p.target = m.id;
  assert.ok(use(sim, p, 'ordeal'));
  const c = { x: m.x, z: m.z };
  p.target = null;
  p.z -= 7; m.target = p.id;
  let far = 0;
  run(sim, 4.6, () => { far = Math.max(far, d(m, c)); });
  assert.ok(far < 4.2 && far > 1, `it tried, and could not (${far})`);
  assert.ok(lost(m) > 0);
});

test('the Peregrine marks what it stoops on', () => {
  const sim = quiet(), p = heir(sim, 'hunter', 20, 'tracker');
  const [m] = foes(sim, p, [[0, 6]]);
  p.target = m.id;
  assert.ok(use(sim, p, 'peregrine'));
  run(sim, 2.5);
  assert.ok(m.markUntil > sim.time && Math.abs(m.markAmp - 0.12) < 0.001);
});

test('no special counts for anything after its heir falls, and a missing target costs nothing', () => {
  const sim = quiet(), p = heir(sim, 'hunter', 20, 'templar');
  foes(sim, p, [[0, 45]]);
  for (const k of ['powder_keg']) { const ap = (p.ap = 500); p.cds = [0, 0, 0]; castKey(sim, p, k); assert.equal(p.ap, ap); }
  use(sim, p, 'cold_iron'); use(sim, p, 'quickdraw');
  const snap = buildSnapshot(sim, p, newSession(), []);
  const me = /** @type {any} */ (snap.me);
  assert.ok(me.ir > 0 && me.irn === 3 && me.qk > 0);
  p.boons = {};
  sim.kill(p, null);
  assert.ok(!p.ironUntil && !p.quickUntil);
  for (const a of [...Object.values(ABILITIES).flat(), ...Object.values(AFFINITIES).flatMap((x) => x.abilities)]) assert.equal(ABILITY_BY_KEY[a.key], a);
});

test('the crows are birds you can see: each leg of a Murder of Crows and a Crow Step draws them', () => {
  // particles only add light, so the near-black ones they used to be were invisible
  const crow = {};
  let drawn = 0;
  const s = { time: 1, fx: [], particles: [], views: new Map([[5, { x: 0, z: 8, rot: 0 }]]), world: { heightAt: () => 0 }, meshes: { carrion_crow: crow }, burst() {}, r: { draw: (mesh) => { assert.equal(mesh, crow); drawn++; } } };
  for (let n = 0; n < 4; n++) assert.ok(artFx(s, { k: 'crows', x: 0, z: n * 3, x2: 0, z2: n * 3 + 3, n }, 0));
  // rev26: a Crow Step bursts into crows, flies as a flock and gathers again
  const v = { x: 0, z: 0, rot: 0 };
  flightEdge(s, v, 0, 'crow', true);
  v.z = 4; flightEdge(s, v, 0, 'crow', false);
  assert.equal(s.fx.length, 6);
  for (let n = 1; n < 4; n++) assert.ok(s.fx[n].t0 > s.fx[n - 1].t0, 'one leg after another');
  assert.deepEqual(s.fx.slice(4).map((f) => f.k), ['crowburst', 'crowform']);
  for (const f of s.fx) { drawn = 0; assert.ok(drawArtFx(s, mat4(), f, 0.4)); assert.ok(drawn >= 5, `${f.k}: ${drawn} crows`); }
  drawn = 0; drawFlight(s, mat4(), { x: 0, z: 2, rot: 0 }, 0, 'crow');
  assert.ok(drawn >= 8, `in flight: ${drawn} crows`);
});

test('rev26: on a Crow Step or Smoke Step the heir is gone and untouchable for the whole flight, then stands where it lands', () => {
  for (const [f, key] of [['witch', 'crow_step'], ['hunter', 'smoke_step']]) {
    const sim = quiet();
    const p = heir(sim, f, 20);
    for (const m of [...sim.monsters]) if (Math.hypot(m.x - p.x, m.z - p.z) < 40) sim.despawnMonster(m);
    sim.step();
    const x0 = p.x, z0 = p.z;
    castKey(sim, p, key);
    const ab = ABILITY_BY_KEY[key];
    const flags = () => buildSnapshot(sim, p, newSession(), []).ents.find((e) => e[0] === p.id)[6];
    assert.ok(flags() & F.FORM, `${key}: flying`);
    let steps = 0;
    while (p.dashT > 0 && steps < 40) { assert.ok(p.iframes > 0, `${key}: untouchable on the way`); sim.step(); steps++; }
    assert.ok(steps * 0.05 >= ab.fly - 0.05, `${key}: a flight you can see (${steps} ticks)`);
    sim.step();
    assert.ok(!(flags() & F.FORM), `${key}: standing again`);
    assert.ok(Math.hypot(p.x - x0, p.z - z0) > ab.dist - 1, `${key}: went the distance`);
  }
});
