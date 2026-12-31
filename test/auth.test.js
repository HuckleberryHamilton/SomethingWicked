// Sign-in on a shard: a password per player name, a device key that keeps a
// device signed in, Houses from before passwords claimed by their names, and
// the keeper's reset for a forgotten password.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { openStore } from '../server/store.js';
import { Shard } from '../server/shard.js';
import { Accounts, Tries, passProblem, KEY_TTL_MS, MAX_KEYS } from '../server/auth.js';
import { run as passwordTool } from '../tools/password.js';
import { PROTOCOL } from '../shared/protocol.js';
import { unpacker } from './unpack.js';

const season = { length: 43200, firstRaid: 1200, raidEvery: 2700, raidLength: 600 };
const CHEAP = { N: 1024, r: 8, p: 1 };
const found = { faction: /** @type {'hunter'} */ ('hunter'), given: 'Aric', name: 'Vane' };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function client(shard) {
  const handlers = {}, open = unpacker();
  const c = { open: true, ip: '10.0.0.1', backlog: 0, got: [], code: null,
    on: (k, f) => { handlers[k] = f; },
    send: (s) => c.got.push(open(s)),
    close: (code) => { if (!c.open) return; c.open = false; c.code = code; handlers.close?.(); } };
  shard.onConn(c);
  /** send a message and wait until the shard has answered it */
  c.say = async (m) => {
    const n = c.got.length;
    handlers.message(JSON.stringify(m));
    for (let i = 0; i < 400 && c.got.length === n && c.open; i++) await sleep(5);
    await sleep(5);
    return c.got.slice(n);
  };
  c.hello = (extra) => c.say({ t: 'hello', v: PROTOCOL, ...extra });
  c.welcome = () => c.got.find((m) => m.t === 'welcome');
  c.ask = () => [...c.got].reverse().find((m) => m.t === 'err' && m.auth);
  c.key = () => [...c.got].reverse().find((m) => m.t === 'auth')?.key;
  return c;
}

async function world(t) {
  const dir = mkdtempSync(path.join(tmpdir(), 'wh-auth-'));
  const stores = [], conns = [];
  t.after(() => { conns.forEach((c) => c.close()); stores.forEach((s) => s.close()); rmSync(dir, { recursive: true, force: true }); });
  return {
    dir,
    async boot() {
      const store = await openStore(dir);
      stores.push(store);
      const shard = new Shard({ store, seed: 20261204, bots: 0, season, log: () => {}, authCost: CHEAP });
      return { shard, store, conn: (ip) => { const c = client(shard); if (ip) c.ip = ip; conns.push(c); return c; } };
    },
  };
}

/** a name with a password and a House, as a player would make them */
async function register(conn, player, pass = 'hexfire9', f = found) {
  const c = conn();
  await c.hello({ player, pass });
  assert.equal(c.ask()?.auth, 'new', 'a new name is asked to confirm its password');
  await c.hello({ player, pass, create: true, found: f });
  assert.ok(c.welcome(), 'welcomed once the password is set and the House founded');
  return c;
}

test('a new name confirms its password before it gets a House', async (t) => {
  const { conn } = await (await world(t)).boot();
  const c = conn();
  await c.hello({ player: 'Huck' });
  assert.equal(c.ask().auth, 'new');
  assert.equal(c.ask().claim, false);
  await c.hello({ player: 'Huck', pass: 'hexfire9' });
  assert.equal(c.ask().auth, 'new', 'one password is not enough: the client asks twice');
  await c.hello({ player: 'Huck', pass: 'hexfire9', create: true });
  assert.match(c.key(), /^[a-f0-9]{64}$/);
  assert.ok(c.got.some((m) => m.t === 'err' && m.found), 'then asked to found a House');
  await c.hello({ player: 'Huck', found }); // the same socket is signed in now
  assert.equal(c.welcome().house.name, 'Vane');
  assert.equal(c.welcome().token, undefined, 'the House token never leaves the server');
});

test('a wrong password neither loads the House nor throws its owner off', async (t) => {
  const { conn } = await (await world(t)).boot();
  const owner = await register(conn, 'Huck');
  const thief = conn('6.6.6.6');
  await thief.hello({ player: 'huck' });
  assert.equal(thief.ask().auth, 'pass');
  await thief.hello({ player: 'HUCK', pass: 'guess123', create: true, found: { faction: 'witch', given: 'X', name: 'Y' } });
  assert.equal(thief.ask().auth, 'wrong');
  assert.ok(!thief.welcome());
  assert.equal(owner.open, true, 'the owner keeps playing');
  assert.equal(owner.code, null);
});

test('a device key signs in without the password, until that device signs out', async (t) => {
  const w = await world(t);
  const a = await w.boot();
  const pc = await register(a.conn, 'Huck');
  const key = pc.key();
  pc.close();

  const b = await w.boot(); // the server restarted for an update
  const again = b.conn();
  await again.hello({ player: 'Huck', key });
  assert.equal(again.welcome().house.name, 'Vane');
  assert.equal(again.key(), undefined, 'no new key without a password');

  const forged = b.conn();
  await forged.hello({ player: 'Huck', key: 'f'.repeat(64) });
  assert.equal(forged.ask().auth, 'pass');
  assert.match(forged.ask().msg, /signed out/i);
  await forged.hello({ player: 'Other', key }); // a key is for its own name only
  assert.notEqual(forged.ask().auth, undefined);
  assert.ok(!forged.welcome());

  again.got.length = 0;
  await again.say({ t: 'signout', key });
  const later = b.conn();
  await later.hello({ player: 'Huck', key });
  assert.equal(later.ask().auth, 'pass', 'a signed-out key no longer works');
});

test('a House from before passwords is claimed by its name, and kept', async (t) => {
  const { shard, store, conn } = await (await world(t)).boot();
  // what an older server left behind: the House, filed under the name, no password
  const house = shard.sim.createHouse({ ...found, human: true });
  const heir = shard.sim.spawnHeir(house, { human: true });
  heir.level = 9;
  shard.saveHouse(house, heir);
  store.setMeta('player:huck', house.token);
  shard.sim.removePlayer(heir);
  shard.sim.houses.delete(house.id);

  const c = conn();
  await c.hello({ player: 'Huck' });
  assert.equal(c.ask().auth, 'new');
  assert.equal(c.ask().claim, true, 'the client says the House waits for a password');
  await c.hello({ player: 'Huck', pass: 'mine4ever', create: true });
  assert.equal(c.welcome().house.id, house.id);
  assert.equal(shard.sim.ents.get(c.welcome().you).level, 9, 'the heir is as they left it');

  const late = conn('6.6.6.6');
  await late.hello({ player: 'huck', pass: 'mine4ever!', create: true });
  assert.equal(late.ask().auth, 'wrong', 'once claimed, the name has its password');
});

test('weak passwords and slot-like names are refused', async (t) => {
  const { conn } = await (await world(t)).boot();
  const c = conn();
  await c.hello({ player: 'Huck', pass: 'abc', create: true });
  assert.equal(c.ask().auth, 'weak');
  await c.hello({ player: 'Huckleberry', pass: 'huckleberry', create: true });
  assert.equal(c.ask().auth, 'weak');
  await c.hello({ player: 'Huck_2', pass: 'hexfire9', create: true });
  assert.equal(c.ask().auth, 'name', "Huck's second character slot is not a name of its own");
  assert.equal(passProblem('sixsix', 'Huck'), '');
  assert.match(passProblem('x'.repeat(200), 'Huck'), /at most/);
});

test('too many wrong passwords make the name wait, but its devices stay signed in', async (t) => {
  const { conn } = await (await world(t)).boot();
  const owner = await register(conn, 'Huck');
  const key = owner.key();
  owner.close();
  for (let i = 0; i < 10; i++) {
    const c = conn(`7.7.7.${i}`);
    await c.hello({ player: 'Huck', pass: 'guess' + i });
    assert.equal(c.ask().auth, 'wrong');
  }
  const right = conn('8.8.8.8');
  await right.hello({ player: 'Huck', pass: 'hexfire9' });
  assert.equal(right.ask().auth, 'slow', 'even the right password waits');
  const device = conn('8.8.8.9');
  await device.hello({ player: 'Huck', key });
  assert.ok(device.welcome(), 'the device key is not slowed');
});

test('changing the password signs out every other device', async (t) => {
  const { conn } = await (await world(t)).boot();
  const pc = await register(conn, 'Huck');
  const pcKey = pc.key();
  const phone = conn();
  await phone.hello({ player: 'Huck', pass: 'hexfire9' });
  const phoneKey = phone.key();
  assert.ok(phone.welcome());

  let res = await phone.say({ t: 'passwd', id: 1, old: 'nothexfire', pass: 'newpass77' });
  assert.equal(res.find((m) => m.t === 'reply').res.ok, false);
  res = await phone.say({ t: 'passwd', id: 2, old: 'hexfire9', pass: 'newpass77' });
  assert.equal(res.find((m) => m.t === 'reply').res.ok, true);
  const newKey = res.find((m) => m.t === 'auth').key;
  assert.notEqual(newKey, phoneKey);

  const tries = [['key', pcKey], ['key', phoneKey], ['pass', 'hexfire9']];
  for (const [k, v] of tries) {
    const c = conn();
    await c.hello({ player: 'Huck', [k]: v });
    assert.ok(!c.welcome(), `old ${k} no longer works`);
  }
  for (const auth of [{ key: newKey }, { pass: 'newpass77' }]) {
    const c = conn();
    await c.hello({ player: 'Huck', ...auth });
    assert.ok(c.welcome());
  }
});

test('character slots are Houses of the same sign-in', async (t) => {
  const { conn } = await (await world(t)).boot();
  const one = await register(conn, 'Huck');
  const key = one.key();
  const two = conn();
  await two.hello({ player: 'Huck', key, slot: 2, found: { faction: 'witch', given: 'Morwen', name: 'Thorne' } });
  assert.equal(two.welcome().house.name, 'Thorne');
  assert.notEqual(two.welcome().house.id, one.welcome().house.id);
  assert.equal(one.open, true, 'another slot does not throw the first off');
  const back = conn();
  await back.hello({ player: 'Huck', key, slot: 2 });
  assert.equal(back.welcome().house.name, 'Thorne');
});

test('the keeper gives a forgotten password a temporary one', async (t) => {
  const w = await world(t);
  const a = await w.boot();
  const c = await register(a.conn, 'Huck');
  const key = c.key();
  c.close();
  a.store.close();

  const st = await passwordTool(['status', 'Huck'], w.dir);
  assert.match(st.out, /has a password, 1 signed-in device/);
  const r = await passwordTool(['reset', 'Huck'], w.dir);
  assert.equal(r.code, 0);
  const temp = /Temporary password for huck: ([a-z0-9]{10})/.exec(r.out)?.[1];
  assert.ok(temp, r.out);
  assert.equal((await passwordTool(['reset', 'Nobody'], w.dir)).code, 1);
  assert.equal((await passwordTool(['wipe'], w.dir)).code, 2);

  const b = await w.boot();
  for (const auth of [{ key }, { pass: 'hexfire9' }]) {
    const x = b.conn();
    await x.hello({ player: 'Huck', ...auth });
    assert.ok(!x.welcome());
  }
  const back = b.conn();
  await back.hello({ player: 'Huck', pass: temp });
  assert.equal(back.welcome().house.name, 'Vane', 'the House is kept');
});

test('only hashes are stored, and keys expire and are capped', async () => {
  const meta = new Map();
  let now = 1_000_000;
  const acc = new Accounts({ getMeta: (k) => meta.get(k) ?? null, setMeta: (k, v) => meta.set(k, v) }, { cost: CHEAP, now: () => now });
  const key = await acc.create('huck', 'hexfire9');
  assert.equal(await acc.create('huck', 'other123'), null, 'a second first password loses the race');
  const raw = JSON.stringify(meta.get('auth:huck'));
  assert.ok(!raw.includes('hexfire9') && !raw.includes(key), 'neither the password nor the key is kept as typed');
  assert.ok(await acc.check('huck', 'hexfire9'));
  assert.ok(!(await acc.check('huck', 'Hexfire9')));
  assert.ok(acc.useKey('huck', key));
  now += KEY_TTL_MS + 1;
  assert.ok(!acc.useKey('huck', key), 'an unused key runs out');
  const keys = [];
  for (let i = 0; i < MAX_KEYS + 2; i++) keys.push(acc.issueKey('huck'));
  assert.equal(meta.get('auth:huck').keys.length, MAX_KEYS);
  assert.ok(!acc.useKey('huck', keys[0]), 'the oldest device drops off');
  assert.ok(acc.useKey('huck', keys.at(-1)));
});

test('failed tries count in a sliding window', () => {
  let now = 0;
  const t = new Tries(3, 1000, () => now);
  t.add('a'); t.add('a');
  assert.ok(!t.blocked('a'));
  t.add('a');
  assert.ok(t.blocked('a'));
  now = 1001;
  assert.ok(!t.blocked('a'));
});
