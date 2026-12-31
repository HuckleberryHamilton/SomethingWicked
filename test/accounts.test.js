// Player names and hunter callings: the same House from any device and across
// restarts, and old saves moving onto the hunters' own paths. (Passwords
// themselves are tested in auth.test.js; here every name signs in with one.)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { openStore } from '../server/store.js';
import { Shard } from '../server/shard.js';
import { Sim } from '../shared/sim/sim.js';
import { PROTOCOL } from '../shared/protocol.js';
import { cleanPlayer, playerKey } from '../shared/player.js';
import { affinityKeys, cleanLoadout } from '../shared/data/progression.js';
import { unpacker } from './unpack.js';

const season = { length: 43200, firstRaid: 1200, raidEvery: 2700, raidLength: 600 };

function client(shard) {
  const handlers = {}, open = unpacker();
  const c = { open: true, ip: '1', backlog: 0, got: [], code: null,
    on: (k, f) => { handlers[k] = f; },
    send: (s) => c.got.push(open(s)),
    close: (code) => { if (!c.open) return; c.open = false; c.code = code; handlers.close?.(); } };
  shard.onConn(c);
  c.hello = (extra) => { handlers.message(JSON.stringify({ t: 'hello', v: PROTOCOL, ...extra })); return c; };
  c.welcome = () => c.got.find((m) => m.t === 'welcome');
  return c;
}

/** wait for the shard to answer (password checks run off the tick thread) */
const settled = async (c) => { for (let i = 0; i < 300 && !c.got.some((m) => m.t === 'welcome' || (m.t === 'err' && !m.auth)) && c.open; i++) await new Promise((r) => setTimeout(r, 5)); return c; };

async function world(t) {
  const dir = mkdtempSync(path.join(tmpdir(), 'wh-acct-'));
  const stores = [], conns = [];
  t.after(() => { conns.forEach((c) => c.close()); stores.forEach((s) => s.close()); rmSync(dir, { recursive: true, force: true }); });
  return async () => {
    const store = await openStore(dir);
    stores.push(store);
    const shard = new Shard({ store, seed: 20261204, bots: 0, season, log: () => {}, authCost: { N: 1024, r: 8, p: 1 } });
    return { shard, store, join: async (o) => { const c = client(shard).hello({ pass: 'letmein1', create: true, ...o }); conns.push(c); return settled(c); } };
  };
}

const found = { faction: /** @type {'hunter'} */ ('hunter'), given: 'Aric', name: 'Vane' };
const heirOf = (shard, c) => shard.sim.ents.get(c.welcome() && c.welcome().you);

test('player names are cleaned and ignore case', () => {
  assert.equal(cleanPlayer('  Huck   Finn! '), 'Huck Finn');
  assert.equal(cleanPlayer('<'), '');
  assert.equal(playerKey('HUCK'), playerKey('huck'));
});

test('the same name picks up the same heir, also after the server restarts', async (t) => {
  const boot = await world(t);
  const a = await boot();
  const pc = await a.join({ player: 'Huck', found });
  const p = heirOf(a.shard, pc);
  p.level = 7; p.bag.gold = 123;
  pc.close();
  // let the linger run out, then the periodic save that used to erase the heir
  for (let i = 0; i < 20 * 15; i++) a.shard.tick();
  assert.ok(!a.shard.sim.ents.has(p.id), 'the heir has left the valley');
  a.shard.saveAll();

  const b = await boot();
  const phone = await b.join({ player: 'huck' });
  assert.equal(phone.welcome().house.name, 'Vane');
  assert.equal(heirOf(b.shard, phone).level, 7);
  assert.equal(heirOf(b.shard, phone).bag.gold, 123);
});

test('an unknown name is asked to found a House; a second sign-in replaces the first', async (t) => {
  const boot = await world(t);
  const { join } = await boot();
  const stranger = await join({ player: 'Nobody' });
  assert.ok(stranger.got.some((m) => m.t === 'err' && m.found));
  const one = await join({ player: 'Huck', found });
  const two = await join({ player: 'Huck' });
  assert.equal(one.code, 4002);
  assert.equal(two.welcome().house.id, one.welcome().house.id);
});

test('a name claims a device’s old House once, and cannot take another player’s', async (t) => {
  const boot = await world(t);
  const { shard, join } = await boot();
  // a House from before names: only its token, kept on that device, finds it
  const old = shard.sim.createHouse({ ...found, human: true });
  shard.saveHouse(old, null);
  shard.sim.houses.delete(old.id);
  const huck = await join({ player: 'Huck', token: old.token });
  assert.equal(huck.welcome().house.id, old.id);
  const thief = await join({ player: 'Other', token: old.token });
  assert.ok(!thief.welcome(), 'asked to found their own');
  assert.ok(thief.got.some((m) => m.t === 'err' && m.found));
});

test('start a new House replaces the one under the name', async (t) => {
  const boot = await world(t);
  const { join } = await boot();
  const first = await join({ player: 'Huck', found });
  const again = await join({ player: 'Huck', fresh: true, found: { faction: 'witch', given: 'Morwen', name: 'Thorne' } });
  assert.notEqual(again.welcome().house.id, first.welcome().house.id);
  assert.equal((await join({ player: 'Huck' })).welcome().house.name, 'Thorne');
});

test('each side has five callings of its own: healer, damage, tank, control, creatures', () => {
  assert.deepEqual(affinityKeys('hunter'), ['purifier', 'slayer', 'templar', 'inquisitor', 'tracker']);
  assert.deepEqual(affinityKeys('witch'), ['healer', 'warlock', 'hexguard', 'siren', 'druid']);
});

test('a saved calling of the other side is dropped, and the old Zeal boon comes back as Fervor', () => {
  const sim = new Sim({ seed: 20261204, bots: 0 });
  const house = sim.createHouse({ ...found, human: true });
  // another side's abilities are not this side's to slot
  assert.deepEqual(cleanLoadout('hunter', ['pack', 'bear', 'volley']), cleanLoadout('hunter', null));
  const p = sim.spawnHeir(house, { human: true });
  const st = { ...sim.heirState(p), level: 9, affinity: 'druid', boons: { fury: 1 } };
  sim.removePlayer(p);
  const back = sim.spawnHeir(house, { human: true, state: sim.restoreHeirState(st) });
  assert.equal(back.affinity, null, 'a hunter cannot walk the Druid path; the calling is offered again');
  assert.deepEqual(back.boons, { fury: 1 });
  const st2 = { ...sim.heirState(back), level: 9, affinity: 'purifier', boons: { zeal: 2, grace: 1 } };
  sim.removePlayer(back);
  const again = sim.spawnHeir(house, { human: true, state: sim.restoreHeirState(st2) });
  assert.equal(again.affinity, 'purifier');
  assert.deepEqual(again.boons, { fervor: 2, grace: 1 });
  assert.equal(again.pendingBoons || 0, 0, 'nothing lost, nothing to choose again');
});
