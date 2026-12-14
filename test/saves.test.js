// Saves: what a player built must come through every restart, update and
// backup. These tests load a House saved by an older version (rev5, frozen in
// test/fixtures/save-rev5.json) through today's code and both kinds of store.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync, readFileSync, readdirSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import { openStore, checkSaveFormat, saveFormatProblem } from '../server/store.js';
import { Shard } from '../server/shard.js';
import { Accounts } from '../server/auth.js';
import { PROTOCOL } from '../shared/protocol.js';
import { RENAMED, currentKey, saveKeys } from '../shared/save.js';
import { ITEMS } from '../shared/data/items.js';

const FX = JSON.parse(readFileSync(new URL('./fixtures/save-rev5.json', import.meta.url), 'utf8'));
const KEYS = JSON.parse(readFileSync(new URL('./fixtures/save-keys.json', import.meta.url), 'utf8'));
const PASS = 'hexfire9';
const COST = { N: 1024, r: 8, p: 1 };
const SEED = 20261204;
const quiet = () => {};
const rmTemp = (d) => rmSync(d, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
const temps = [];
const tmp = (_t, tag) => { const d = mkdtempSync(path.join(tmpdir(), tag)); temps.push(d); return d; };
after(() => { for (const d of temps) { try { rmTemp(d); } catch { /* left for the OS */ } } });

/** A store of the given kind in `dir`. A folder with a meta.json and no valley.db stays on JSON files. */
async function open(dir, kind) {
  if (kind === 'json' && !existsSync(path.join(dir, 'meta.json'))) writeFileSync(path.join(dir, 'meta.json'), '{}');
  const store = await openStore(dir);
  assert.equal(store.kind, kind);
  return store;
}

/** Put the rev5 save (with its account) into a store, as the live server would have left it. */
async function seed(store, edit = (fx) => fx) {
  const fx = edit(structuredClone(FX));
  store.saveHouse(fx.house, fx.heir);
  store.setMeta('player:' + fx.player, fx.house.token);
  store.setMeta('season', fx.season);
  store.setMeta('saveFormat', 1);
  await new Accounts(store, { cost: COST }).create(fx.player, PASS);
  return fx;
}

/** A pretend socket. */
function fakeConn() {
  const on = {};
  return {
    open: true, ip: '203.0.113.9', backlog: 0, sent: [],
    send(s) { this.sent.push(JSON.parse(s)); },
    close(code) { if (!this.open) return; this.open = false; this.code = code; on.close?.(); },
    on(ev, fn) { on[ev] = fn; },
    say(m) { on.message(JSON.stringify(m)); },
  };
}

/** Sign in as Morwen and wait for the welcome; returns the heir in the sim. */
async function enter(shard, t) {
  const conn = fakeConn();
  t.after(() => conn.close(1000));
  shard.onConn(conn);
  conn.say({ t: 'hello', v: PROTOCOL, player: 'Morwen', pass: PASS });
  for (let i = 0; i < 400 && !conn.sent.some((m) => m.t === 'welcome'); i++) await new Promise((r) => setTimeout(r, 5));
  const w = conn.sent.find((m) => m.t === 'welcome');
  assert.ok(w, 'welcomed: ' + JSON.stringify(conn.sent.filter((m) => m.t === 'error')));
  return { p: shard.sim.ents.get(w.you), conn };
}

const shardOn = (store) => new Shard({ store, seed: SEED, bots: 0, season: { length: 720 * 60 }, log: quiet, authCost: COST });
const itemSig = (it) => it && { k: it.k, il: it.il, q: it.q, hn: it.hn, hl: it.hl, hh: it.hh };

/** Everything a player would miss if it went, from a House and its heir. */
function durable(house, heir) {
  return {
    name: house.name, given: house.given, faction: house.faction, look: house.look, gen: house.gen, renown: house.renown,
    perks: house.perks, grudge: house.grudge, heirs: house.heirs, well: house.well, home: house.home,
    gold: house.stash.gold, draughts: house.stash.draughts, res: house.stash.res, decor: house.stash.decor,
    stashItems: house.stash.items.map(itemSig),
    level: heir.level, xp: heir.xp, affinity: heir.affinity, boons: heir.boons, pendingBoons: heir.pendingBoons,
    // an empty slot is the same as no slot: a rev5 save has no hat or boots keys
    equip: Object.fromEntries(Object.entries(heir.equip).filter(([, v]) => v).map(([k, v]) => [k, itemSig(v)])),
    bag: { gold: heir.bag.gold, res: heir.bag.res, draughts: heir.bag.draughts, items: heir.bag.items.map(itemSig) },
    kills: heir.ledger.kills, quests: heir.quests.active.map((q) => ({ key: q.key, have: q.have, need: q.need })), questsDone: heir.quests.done,
  };
}

for (const kind of ['sqlite', 'json']) {
  test(`${kind}: a House saved by rev5 loads whole into this version`, async (t) => {
    const dir = tmp(t, 'wh-saves-');
    const store = await open(dir, kind);
    t.after(() => store.close());
    const fx = await seed(store);
    assert.equal(checkSaveFormat(store, 1), null);
    const shard = shardOn(store);
    const { p } = await enter(shard, t);
    assert.deepEqual(durable(p.house, p), durable(fx.house, fx.heir));
    assert.equal(p.name, 'Morwen III');
    assert.equal(p.house.lost, undefined, 'nothing set aside');
  });

  test(`${kind}: ten restarts in a row keep everything, and never duplicate or reset it`, async (t) => {
    const dir = tmp(t, 'wh-restarts-');
    let store = await open(dir, kind);
    const fx = await seed(store);
    store.close();
    let age = 0;
    for (let i = 0; i < 10; i++) {
      store = await openStore(dir);
      assert.equal(checkSaveFormat(store, 1), null);
      const shard = shardOn(store);
      const { p } = await enter(shard, t);
      assert.deepEqual(durable(p.house, p), durable(fx.house, fx.heir), 'restart ' + i);
      const lived = shard.sim.time - p.ledger.born;
      assert.ok(lived >= age, 'the heir does not get younger across a restart');
      age = lived;
      for (let k = 0; k < 30; k++) shard.tick();
      // as the server does when an update restarts it
      shard.closeForRestart('restarting');
      shard.saveAll();
      store.close();
    }
  });

  test(`${kind}: renamed gear follows its new name; removed gear is set aside, not destroyed, and comes back`, async (t) => {
    const was = { ...RENAMED.items };
    t.after(() => { RENAMED.items = was; });
    const dir = tmp(t, 'wh-rename-');
    const store = await open(dir, kind);
    t.after(() => store.close());
    await seed(store, (fx) => {
      fx.house.stash.items[0].k = 'old_staff';          // renamed since
      fx.heir.equip.weapon.k = 'ghost_sickle';          // removed since: the weapon
      fx.heir.bag.items.push({ u: 99, k: 'ghost_locket', il: 3, q: 1 });
      fx.house.stash.decor.ghost_chair = 2;
      fx.house.home.decor.push({ k: 'ghost_chair', cx: 2, cz: 2, rot: 0 });
      fx.house.stash.res.ghostwood = 7;
      fx.heir.quests.active.push({ id: 9, have: 0, need: 3, k: 'hunt', key: 'hunt:ghoul', type: 'ghoul_gone' });
      fx.heir.boons.vanished_boon = 2;
      return fx;
    });
    RENAMED.items.old_staff = 'blackthorn_staff';
    const shard = shardOn(store);
    const { p, conn } = await enter(shard, t);
    const h = p.house;
    assert.equal(h.stash.items[0].k, 'blackthorn_staff', 'renamed item kept under its new name');
    assert.equal(h.stash.items[0].il, 12);
    assert.equal(p.equip.armor.k, 'hexweave_robe', 'losing the weapon does not cost the armor');
    assert.equal(p.equip.trinket.k, 'wolf_fang');
    assert.equal(p.equip.weapon.k, 'hawthorn_wand', 'a plain weapon in its place');
    assert.deepEqual(h.lost.items.map((i) => i.k).sort(), ['ghost_locket', 'ghost_sickle']);
    assert.equal(h.lost.items.find((i) => i.k === 'ghost_sickle').hn, "Morwen's Hexed Sickle", 'set aside whole, heirloom name and all');
    assert.deepEqual(h.lost.decor, { ghost_chair: 3 });
    assert.deepEqual(h.lost.res, { ghostwood: 7 });
    assert.ok(h.home.decor.every((d) => d.k !== 'ghost_chair'));
    assert.ok(p.quests.active.every((q) => q.type !== 'ghoul_gone'), 'an errand for a monster that is gone is dropped');
    assert.equal(p.boons.vanished_boon, undefined);
    assert.equal(p.pendingBoons, FX.heir.pendingBoons + 2, 'a boon that is gone becomes a fresh choice');
    // the box is saved with the House
    conn.close(1000);
    shard.saveAll();
    const row = store.loadHouse(FX.house.token);
    assert.equal(row.house.lost.items.length, 2);
    // a later version brings the sickle back (here: as a rename): it returns to the stash
    RENAMED.items.ghost_sickle = 'hexed_sickle';
    const shard2 = shardOn(store);
    const again = await enter(shard2, t);
    assert.ok(again.p.house.stash.items.some((i) => i.k === 'hexed_sickle' && i.hn === "Morwen's Hexed Sickle"), 'recovered into the stash');
    assert.deepEqual(again.p.house.lost.items.map((i) => i.k), ['ghost_locket']);
  });

  test(`${kind}: an heir away when a season ended retires with renown and passes the heirloom`, async (t) => {
    const dir = tmp(t, 'wh-season-');
    const store = await open(dir, kind);
    t.after(() => store.close());
    await seed(store, (fx) => { fx.season = { n: 2, elapsed: 60, score: { witch: 0, hunter: 0 }, nextRaidIn: 600 }; return fx; });
    const shard = shardOn(store);
    const { p, conn } = await enter(shard, t);
    const h = p.house;
    assert.equal(h.gen, FX.house.gen + 1, 'the line moves on');
    assert.equal(p.name, 'Morwen IV');
    const last = h.heirs.at(-1);
    assert.equal(last.heir, 'Morwen III');
    assert.equal(last.status, 'retired');
    assert.equal(last.season, 1);
    assert.ok(last.renown >= 20 && h.renown === FX.house.renown + last.renown, 'renown paid to the House');
    assert.equal(p.equip.weapon.hn, "Morwen's Hexed Sickle", 'the heirloom weapon passed on');
    assert.equal(p.equip.weapon.hl, 3);
    assert.equal(p.equip.armor.k, 'hexweave_robe', 'heirloom rank 2 passes the armor too');
    assert.equal(h.stash.gold, FX.house.stash.gold, 'the House stash is untouched');
    assert.ok(shard.sim.events.some((e) => e.e === 'toast' && e.to === p.id && /Morwen III retired when season 1 ended/.test(e.msg)), 'the player is told');
    shard.tick();
    assert.ok(store.recentMemorial().some((r) => r.heir === 'Morwen III' && r.status === 'retired'), 'on the memorial');
    // and it happens once: a restart does not retire the new heir
    conn.close(1000);
    shard.saveAll();
    const shard2 = shardOn(store);
    const again = await enter(shard2, t);
    assert.equal(again.p.name, 'Morwen IV');
    assert.equal(again.p.house.heirs.length, FX.house.heirs.length + 1);
  });

  test(`${kind}: a save-format migration upgrades older saves after copying them aside`, async (t) => {
    const dir = tmp(t, 'wh-migrate-');
    const store = await open(dir, kind);
    t.after(() => store.close());
    await seed(store);
    const migs = { 2: (s) => s.eachHouse(({ house, heir }) => ({ house: { ...house, banner: 'raven' }, heir })) };
    assert.equal(saveFormatProblem(1, false, 2, migs), null, 'a covered step is fine');
    assert.match(saveFormatProblem(1, false, 3, migs), /full reset/, 'an uncovered step still needs a reset');
    assert.equal(checkSaveFormat(store, 2, migs), null);
    assert.equal(store.getMeta('saveFormat'), 2);
    assert.equal(store.loadHouse(FX.house.token).house.banner, 'raven');
    assert.equal(store.loadHouse(FX.house.token).house.stash.gold, FX.house.stash.gold);
    assert.ok(readdirSync(dir).some((f) => f.includes('before-format-2')), 'the old saves were copied aside first');
  });
}

test('the store never quietly opens an empty valley beside saves it cannot read', async (t) => {
  // a damaged valley.db used to fall back to an empty JSON store: every House "gone"
  const bad = tmp(t, 'wh-bad-');
  writeFileSync(path.join(bad, 'valley.db'), 'this is not a database, it is a sandwich '.repeat(200));
  await assert.rejects(() => openStore(bad));
  // JSON saves (from a Node without SQLite) stay on JSON when SQLite turns up, not a new empty database
  const js = tmp(t, 'wh-json-');
  const s1 = await open(js, 'json');
  await seed(s1);
  s1.close();
  const s2 = await openStore(js);
  assert.equal(s2.kind, 'json');
  assert.equal(s2.loadHouse(FX.house.token).house.name, 'Wychwood');
  assert.ok(!existsSync(path.join(js, 'valley.db')));
});

test('a server pointed at damaged saves refuses to start (so an update rolls back) instead of starting empty', { timeout: 20000 }, async (t) => {
  const bad = tmp(t, 'wh-badsrv-');
  writeFileSync(path.join(bad, 'valley.db'), 'not a database '.repeat(500));
  const proc = spawn(process.execPath, ['--no-warnings', 'server/index.js'], { env: { ...process.env, PORT: String(22000 + Math.floor(Math.random() * 2000)), DATA_DIR: bad, BOTS: '0' }, stdio: 'pipe' });
  // an older server started on an empty valley here and kept running: never hang on that
  const stop = setTimeout(() => proc.kill('SIGKILL'), 8000);
  t.after(() => { clearTimeout(stop); if (proc.exitCode === null) proc.kill('SIGKILL'); });
  let out = '';
  proc.stdout.on('data', (d) => { out += d; });
  const code = await new Promise((res) => proc.on('exit', res));
  assert.equal(code, 3);
  assert.match(out, /store_open_failed/);
  assert.doesNotMatch(out, /listening/);
});

test('the nightly backup restores: a House comes back whole from the copy', async (t) => {
  const home = tmp(t, 'wh-backup-');
  const data = path.join(home, 'data');
  const store = await openStore(data);
  await seed(store);
  store.close();
  const r = spawnSync(process.execPath, ['--no-warnings', 'WINDOWSSERV/ops/backup.mjs'], { env: { ...process.env, WICKED_HOME: home, WICKED_CONF: path.join(home, 'none.env') }, encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr);
  const gz = readdirSync(path.join(home, 'backups')).filter((f) => f.endsWith('.gz'));
  assert.equal(gz.length, 1);
  // restore as the README says: unzip over valley.db in a data folder
  const restored = tmp(t, 'wh-restored-');
  writeFileSync(path.join(restored, 'valley.db'), zlib.gunzipSync(readFileSync(path.join(home, 'backups', gz[0]))));
  const back = await openStore(restored);
  t.after(() => back.close());
  assert.equal(checkSaveFormat(back, 1), null);
  const shard = shardOn(back);
  const { p } = await enter(shard, t);
  assert.deepEqual(durable(p.house, p), durable(FX.house, FX.heir), 'the account, House and heir all came back');
});

test('no content key a save can hold has gone missing (rename it in shared/save.js RENAMED instead)', () => {
  for (const kind of /** @type {const} */ (['items', 'decor', 'resources', 'monsters', 'delves'])) {
    for (const k of KEYS[kind]) assert.ok(currentKey(kind, k), `${kind} "${k}" is in old saves but this version has no such key and no RENAMED line for it`);
  }
  for (const k of saveKeys().boons) assert.equal(currentKey('boons', k), k, `boon "${k}" is live`);
  for (const k of KEYS.boons) assert.ok(currentKey('boons', k), `boon "${k}" is in old saves: keep it or add a RENAMED.boons line (a removed boon becomes a fresh choice, but warn first)`);
  // every rename lands on something real
  for (const [kind, map] of Object.entries(RENAMED)) for (const [from] of Object.entries(map)) assert.ok(currentKey(/** @type {'decor' | 'items' | 'resources' | 'monsters' | 'delves' | 'boons'} */ (kind), from), `RENAMED.${kind}.${from} leads nowhere`);
  assert.ok(Object.keys(ITEMS).length >= KEYS.items.length);
});
