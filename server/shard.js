// @ts-check
// One shard = one valley = one Sim. Owns sessions, the fixed-rate tick,
// interest-managed snapshots, reconnect/linger, bot backfill and saving.
import { Sim } from '../shared/sim/sim.js';
import { addBot } from '../shared/sim/bots.js';
import { rallyFor } from '../shared/sim/raids.js';
import { dailyState, restoreDaily, ribbonsOf } from '../shared/sim/daily.js';
import { DT, SNAPSHOT_EVERY, FACTIONS, WORLD_GEN } from '../shared/constants.js';
import { cleanPlayer, playerKey, slotName, SLOTS } from '../shared/player.js';
import { Accounts, Tries, passProblem } from './auth.js';
import { Strikes } from './strikes.js';
import { buildSnapshot, newSession, townData, answerQuery, slotSummary, PROTOCOL, S } from '../shared/protocol.js';
import { SnapEncoder, openMove } from '../shared/wire.js';

const LINGER_SECONDS = 12;
const MAX_MSGS_PER_SEC = 60;
/**
 * Bytes waiting in a socket before its snapshots are skipped. A snapshot is a
 * few hundred bytes, so this is seconds of play a slow line has not taken yet:
 * better to wait and send it one fresh snapshot than a queue of old ones.
 */
const SNAPSHOT_BACKLOG_LIMIT = 16 * 1024;
/** Events kept for a client whose snapshots are being skipped. */
const MAX_WAITING_EVENTS = 200;
/** Ask every socket for a sign of life this often, and drop one silent for this long (ms). */
const PING_EVERY = 20 * 1000;
const SILENT_AFTER = 70 * 1000;
/** How long a departed player's House stays loaded (and keeps its plot). */
const OFFLINE_KEEP_MS = 30 * 60 * 1000;
/** New Houses one address may found per window. */
const FOUNDINGS_PER_IP = 4;
const FOUNDING_WINDOW_MS = 15 * 60 * 1000;
/** Wrong passwords before a name, or an address, has to wait. A device key still works meanwhile. */
const FAILS_PER_NAME = 10;
const FAILS_PER_IP = 30;
const FAIL_WINDOW_MS = 15 * 60 * 1000;
/** Names a character slot files its save under ("Huck_2") cannot become accounts of their own. */
const SLOT_LIKE = new RegExp(`_[2-${SLOTS}]$`);

const cleanName = (s, max) => (typeof s === 'string' ? s.normalize('NFC').replace(/[^\p{L} '-]/gu, '').replace(/\s+/g, ' ').trim().slice(0, max) : '');

export class Shard {
  /**
   * @param {{store:any, seed:number, bots:number, season:any, log:(lvl:string,msg:string,f?:any)=>void, maxPlayers?:number, revenants?:boolean, omens?:boolean, calendar?:any, clock?:() => number, authCost?:{N:number,r:number,p:number}}} o
   */
  constructor(o) {
    this.store = o.store;
    this.log = o.log;
    this.botTarget = o.bots;
    this.maxPlayers = o.maxPlayers ?? 100;
    const saved = this.store.getMeta('season');
    this.sim = new Sim({ seed: o.seed, bots: 0, season: o.season, seasonNumber: saved?.n ?? 1, revenants: !!o.revenants, omens: !!o.omens, calendar: o.calendar, clock: o.clock });
    const sim = this.sim;
    if (saved) {
      sim.season.start = -(saved.elapsed ?? 0);
      sim.season.score = saved.score ?? sim.season.score;
      sim.season.nextRaid = sim.time + Math.max(30, saved.nextRaidIn ?? sim.seasonCfg.firstRaid);
      // which part of the year this season belongs to. A season saved before
      // seasons followed the calendar (no cal) carries on as the part of the
      // year it is now, and ends with it; one saved in an earlier part of the
      // year (the server was off when it turned) ends on the first tick, and
      // its absent heirs retire as they come back, like any season's end.
      if (sim.seasonCfg.calendar && Array.isArray(saved.cal) && typeof saved.cal[0] === 'number' && typeof saved.cal[1] === 'string') {
        sim.season.cy = saved.cal[0];
        sim.season.ck = saved.cal[1];
      }
      if (typeof saved.name === 'string' && saved.name && !(sim.seasonCfg.calendar && !Array.isArray(saved.cal))) sim.season.name = saved.name;
      sim.lastSeason = this.store.getMeta('lastSeason');
    }
    // shrines, bastions and a Raid Night in progress carry over a restart
    // (an update), as long as it is the same season in the same valley
    const world = saved ? this.store.getMeta('world') : null;
    if (world && world.season === sim.season.n && world.wg === WORLD_GEN && world.seed === o.seed) restoreWorld(sim, world);
    // today's events and their boards carry over a restart on the same day; a
    // save from yesterday keeps only yesterday's winners
    restoreDaily(sim, this.store.getMeta('daily'));
    sim.memorial = this.store.recentMemorial(200);
    /** @type {Set<any>} */ this.sessions = new Set();
    this.stats = { ticks: 0, slowTicks: 0, lastTickMs: 0, maxTickMs: 0, errors: 0, msgErrors: 0, lastTickAt: Date.now() };
    /** recent House foundings per IP, to stop one client filling the towns */
    /** @type {Map<string, number[]>} */ this.foundings = new Map();
    this.accounts = new Accounts(this.store, { cost: o.authCost });
    this.strikes = new Strikes(this.store);
    this.fails = { name: new Tries(FAILS_PER_NAME, FAIL_WINDOW_MS), ip: new Tries(FAILS_PER_IP, FAIL_WINDOW_MS) };
    this.backfill();
  }

  start() {
    let next = performance.now();
    const loop = () => {
      const now = performance.now();
      let n = 0;
      while (now >= next && n < 4) {
        const t0 = performance.now();
        // A bug in one tick must never stop the valley: log it, count it, and
        // keep the loop scheduled. /healthz reports the error count and fails
        // if ticks stop arriving.
        try { this.tick(); }
        catch (e) {
          this.stats.errors++;
          if (this.stats.errors <= 20 || this.stats.errors % 100 === 0) this.log('error', 'tick_failed', { err: String(/** @type {any} */ (e)?.stack || e), n: this.stats.errors });
        }
        this.stats.lastTickAt = Date.now();
        const ms = performance.now() - t0;
        this.stats.lastTickMs = ms;
        this.stats.maxTickMs = Math.max(this.stats.maxTickMs * 0.999, ms);
        if (ms > DT * 1000 * 0.5) this.stats.slowTicks++;
        next += DT * 1000;
        n++;
      }
      if (now - next > 1000) next = now; // never spiral after a long GC or suspend
      this.timer = setTimeout(loop, Math.max(1, next - performance.now()));
    };
    loop();
  }

  stop() { clearTimeout(this.timer); }

  get humans() { return [...this.sim.players].filter((p) => p.human); }

  tick() {
    const sim = this.sim;
    sim.step();
    this.stats.ticks++;
    // gear that left a House for the ground: save that House now, so the item
    // is never both on the ground and still in its older save
    if (sim.saveSoon.size) { for (const h of sim.saveSoon) this.saveHouse(h, sim.ents.get(h.heirId)); sim.saveSoon.clear(); }
    if (sim.tickN % 200 === 0) this.seeOut();
    const evs = sim.takeEvents();
    for (const e of evs) {
      if (e.e === 'memorial') this.store.appendMemorial(e.record);
      // a closed day of daily events, kept for good (for prizes paid later)
      else if (e.e === 'daily_day') this.store.setMeta('dailyday:' + e.record.day, e.record);
    }

    const snapNow = sim.tickN % SNAPSHOT_EVERY === 0;
    for (const s of this.sessions) {
      const p = this.player(s);
      if (!p) continue;
      for (const e of evs) if (sim.visibleTo(e, p) || e.to === s.lastId) s.out.push(e);
      s.lastId = p.id;
      if (!snapNow || !s.conn.open) continue;
      if (s.conn.backlog > SNAPSHOT_BACKLOG_LIMIT) { this.trimWaiting(s); continue; }
      const out = s.out;
      s.out = [];
      // one heir's snapshot going wrong must not cost the others theirs. The
      // two ends may no longer agree on what was sent, so that one starts over.
      try { s.conn.send(s.enc.snap(buildSnapshot(sim, p, s.net, out))); }
      catch (e) { this.msgFailed(s, e); s.conn.close(1011); }
    }

    // lingering heirs whose players never came back
    for (const p of [...sim.players]) {
      if (p.gone) {
        this.saveHouse(p.house, p);
        p.house.offlineHeir = sim.heirState(p);
        sim.removePlayer(p);
        p.house.offline = true;
        p.house.offlineAt = Date.now();
        this.log('info', 'linger_expired', { house: p.house.name });
      }
    }

    if (sim.tickN % 100 === 0) this.sendTowns([...this.sessions]);
    if (sim.tickN % (PING_EVERY / 1000 / DT) === 0) this.checkAlive();
    if (sim.tickN % 200 === 0) this.backfill();
    if (sim.tickN % 600 === 0) this.saveAll();
  }

  /** A slow line's waiting events: what is told to this heir alone stays, the passing show goes. */
  trimWaiting(s) {
    if (s.out.length <= MAX_WAITING_EVENTS) return;
    s.out = s.out.filter((e) => e.to !== undefined || e.all).slice(-MAX_WAITING_EVENTS);
  }

  /** Everyone's homes, to each of these sessions that does not have them as they stand. */
  sendTowns(sessions) {
    const town = townData(this.sim), text = JSON.stringify(town);
    for (const s of sessions) {
      if (!s.house || !s.conn.open || s.conn.backlog > SNAPSHOT_BACKLOG_LIMIT) continue;
      const b = s.enc.towns(town, text);
      if (b) s.conn.send(b);
    }
  }

  /** A phone that lost its signal never says goodbye: ping, and let go of a socket that stopped answering. */
  checkAlive() {
    const now = Date.now();
    for (const s of this.sessions) {
      if (now - s.conn.heard > SILENT_AFTER) { this.log('info', 'gone_silent', { house: s.house?.name }); s.conn.close(1001); }
      else s.conn.ping?.();
    }
  }

  player(s) {
    if (!s.house) return null;
    const p = this.sim.ents.get(s.house.heirId);
    return p && p.human ? p : null;
  }

  /**
   * Houses whose players left a while ago are saved and unloaded, so the
   * towns' plots and the shard's memory belong to people who still play.
   * They reload from the store (and reclaim a plot) when they come back.
   */
  unloadAbsent() {
    const sim = this.sim, now = Date.now();
    for (const h of [...sim.houses.values()]) {
      if (!h.human || !h.offline || now - (h.offlineAt || 0) < OFFLINE_KEEP_MS) continue;
      if (sim.ents.get(h.heirId)?.human) continue;
      this.saveHouse(h, null);
      sim.houses.delete(h.id);
      this.log('info', 'house_unloaded', { house: h.name });
    }
  }

  /** Keep the valley populated: bots fill toward a target, leave as humans arrive. */
  backfill() {
    const sim = this.sim;
    this.unloadAbsent();
    const all = [...sim.players];
    const humans = all.filter((p) => p.human).length;
    const bots = all.filter((p) => p.bot);
    const want = Math.max(0, this.botTarget - humans);
    if (bots.length < want) {
      for (let i = bots.length; i < want; i++) {
        const counts = { witch: 0, hunter: 0 };
        for (const p of sim.players) counts[p.faction]++;
        addBot(sim, counts.witch <= counts.hunter ? 'witch' : 'hunter');
      }
    } else if (bots.length > want) {
      const extra = bots.filter((b) => b.rel === 0 || b.dead).slice(0, bots.length - want);
      for (const b of extra) { sim.removePlayer(b); sim.houses.delete(b.houseId); }
    }
  }

  onConn(conn) {
    const s = { conn, house: null, p: null, out: [], net: newSession(), enc: new SnapEncoder(), rl: { t: 0, n: 0 }, lastId: -1, account: '', authing: false, asked: false };
    this.sessions.add(s);
    // a socket that never says hello goes; one we asked for a password or a
    // new House gets a few minutes to answer
    let helloTimer;
    const check = (late) => {
      if (s.house) return;
      if (s.asked && !late) { helloTimer = setTimeout(() => check(true), 5 * 60 * 1000); return; }
      conn.close(4000);
    };
    helloTimer = setTimeout(() => check(false), 10000);
    conn.on('message', (msg) => this.onMsg(s, msg));
    conn.on('close', () => { clearTimeout(helloTimer); this.onClose(s); });
  }

  reply(s, msg) { if (s.conn.open) s.conn.send(JSON.stringify(msg)); }

  /** An answer that can be long, packed small. Only for a client that is in the valley, so one that speaks this protocol. */
  answer(s, msg) { if (s.conn.open) s.conn.send(s.enc.msg(msg)); }

  /** Toast every connected player (shown as a warning by the client). */
  notice(msg) { for (const s of this.sessions) this.reply(s, { t: S.ERROR, msg }); }

  /**
   * One message from a client: JSON text, or a packed stick. A message that trips a bug is logged and
   * dropped: it must never take down the socket handler or the valley.
   */
  onMsg(s, str) {
    try {
      const r = this.handleMsg(s, str);
      if (r && typeof r.catch === 'function') r.catch((e) => this.msgFailed(s, e));
    } catch (e) { this.msgFailed(s, e); }
  }

  msgFailed(s, e) {
    this.stats.msgErrors++;
    if (this.stats.msgErrors <= 20 || this.stats.msgErrors % 100 === 0) {
      this.log('error', 'msg_failed', { err: String(/** @type {any} */ (e)?.stack || e), house: s.house?.name, n: this.stats.msgErrors });
    }
  }

  /** @param {any} s @param {string|Buffer} str */
  handleMsg(s, str) {
    const now = Date.now();
    if (now - s.rl.t > 1000) { s.rl.t = now; s.rl.n = 0; }
    if (++s.rl.n > MAX_MSGS_PER_SEC) { if (s.rl.n > MAX_MSGS_PER_SEC * 3) s.conn.close(4008); return; }
    if (str.length > 4096) return;
    /** @type {any} */ let m;
    if (typeof str !== 'string') m = openMove(str);
    else try { m = JSON.parse(str); } catch { return; }
    if (!m || typeof m !== 'object' || typeof m.t !== 'string') return;
    const sim = this.sim;

    if (m.t === 'hello') return this.hello(s, m);
    if (m.t === 'signout') { if (s.account) this.accounts.dropKey(s.account, m.key); return; }
    if (m.t === 'passwd') return this.changePassword(s, m);
    const p = this.player(s);
    if (!p) return;
    switch (m.t) {
      case 'in':
        sim.setInput(p, m);
        break;
      case 'cmd': {
        if (!m.cmd || typeof m.cmd !== 'object') return;
        const res = sim.command(p, m.cmd) || { ok: false };
        this.reply(s, { t: S.REPLY, id: m.id, res: { ok: !!res.ok, msg: res.msg } });
        if (['raise', 'place', 'unplace', 'turn', 'move', 'upgrade'].includes(m.cmd.c)) this.sendTowns([s]);
        if (m.cmd.c === 'raise') s.net = newSession();
        break;
      }
      case 'q':
        this.answer(s, { t: S.REPLY, id: m.id, res: m.q === 'slots' ? this.slotsFor(s) : answerQuery(sim, p, String(m.q)) });
        break;
      case 'chat': {
        // a shadow-muted player's lines go back to them and nobody else
        const res = sim.chat(p, String(m.ch), m.msg, this.strikes.state(s.account).muted);
        if (!res.ok && res.msg) this.reply(s, { t: S.REPLY, id: m.id, res });
        if (res.ok) this.log('info', 'chat', { house: p.house.name, ch: m.ch, len: String(m.msg || '').length });
        break;
      }
      case 'ping':
        this.reply(s, { t: S.PONG, at: m.at });
        break;
    }
  }

  /**
   * A client says who it is. The name must be signed in (device key or
   * password) before it may load, found or take over any House.
   */
  async hello(s, m) {
    if (s.house || s.authing) return;
    if (m.v !== PROTOCOL) { this.reply(s, { t: S.ERROR, msg: 'Please reload: the game has been updated.' }); s.conn.close(4001); return; }
    const name = cleanPlayer(m.player);
    const account = playerKey(name);
    if (!account) { this.reply(s, { t: S.ERROR, auth: 'name', msg: 'Sign in with a player name.' }); return; }
    if (s.account !== account) {
      s.authing = true;
      let ok = false;
      try { ok = await this.signIn(s, account, name, m); }
      finally { s.authing = false; }
      if (!ok || !s.conn.open || s.house) return;
      if (this.barred(s, account)) return;
      s.account = account;
    }
    this.enter(s, m, name);
  }

  /**
   * Check a hello's device key or password. Replies with what is missing
   * (auth: 'pass' | 'new' | 'wrong' | 'weak' | 'slow' | 'name') and resolves
   * false, or sends a fresh device key when a password was used and resolves true.
   * @returns {Promise<boolean>}
   */
  async signIn(s, account, name, m) {
    const acc = this.accounts, ip = String(s.conn.ip || '');
    const rec = acc.get(account);
    const ask = (auth, msg, more = {}) => { s.asked = true; this.reply(s, { t: S.ERROR, auth, msg, ...more }); return false; };
    if (rec && acc.useKey(account, m.key)) return true;
    const claim = !rec && acc.hasHouse(account);
    if (typeof m.pass !== 'string' || !m.pass) {
      if (rec) return ask('pass', m.key ? 'This device was signed out. Enter your password.' : 'Enter your password.');
      return ask('new', claim ? 'Your House has no password yet. Choose one to keep it yours.' : 'New name. Choose a password to make it yours.', { claim });
    }
    if (this.fails.name.blocked(account) || this.fails.ip.blocked(ip)) return ask(rec ? 'slow' : 'new', 'Too many tries. Wait a few minutes and try again.', { claim, slow: true });
    if (!rec) {
      // the client asks for the password twice before it sends create
      if (!m.create) return ask('new', claim ? 'Your House has no password yet. Type it again to keep it yours.' : 'New name. Type the password again to make it yours.', { claim });
      if (SLOT_LIKE.test(account)) return ask('name', 'Pick a name that does not end in _ and a number.');
      const why = passProblem(m.pass, name);
      if (why) return ask('weak', why, { claim });
      this.fails.ip.add(ip); // creating accounts is limited per address like failures
      const key = await acc.create(account, m.pass);
      if (!key) return ask('pass', 'Enter your password.');
      this.log('info', claim ? 'account_claimed' : 'account_created', { player: account, ip });
      this.reply(s, { t: S.AUTH, key, player: name });
      return true;
    }
    if (!(await acc.check(account, m.pass))) {
      this.fails.name.add(account);
      this.fails.ip.add(ip);
      this.log('info', 'sign_in_failed', { player: account, ip });
      return ask('wrong', 'Wrong password.');
    }
    this.reply(s, { t: S.AUTH, key: acc.issueKey(account), player: name });
    return true;
  }

  /** Is this player off the valley for the season? Tells them until when. */
  barred(s, account) {
    const { until } = this.strikes.state(account);
    if (!until) return false;
    s.asked = true;
    const day = new Date(until).toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric' });
    this.reply(s, { t: S.ERROR, auth: 'wrong', msg: `This name is off the online valley until ${day}. Your House is kept.` });
    return true;
  }

  /** A season ban given while the player is in the valley: see them out. */
  seeOut() {
    for (const s of [...this.sessions]) if (s.house && this.strikes.state(s.account).until) { this.log('info', 'seen_out', { player: s.account }); s.conn.close(4003); }
  }

  /** Change the signed-in name's password. Other devices are signed out. */
  async changePassword(s, m) {
    const done = (ok, msg) => this.reply(s, { t: S.REPLY, id: m.id, res: { ok, msg } });
    if (!s.account || s.authing) return done(false, 'Sign in first.');
    const ip = String(s.conn.ip || '');
    if (this.fails.name.blocked(s.account) || this.fails.ip.blocked(ip)) return done(false, 'Too many tries. Wait a few minutes and try again.');
    const why = passProblem(m.pass, s.account);
    if (why) return done(false, why);
    s.authing = true;
    try {
      if (!(await this.accounts.check(s.account, m.old))) {
        this.fails.name.add(s.account);
        this.fails.ip.add(ip);
        return done(false, 'Your current password is not right.');
      }
      const key = await this.accounts.setPassword(s.account, m.pass);
      this.log('info', 'password_changed', { player: s.account, ip });
      this.reply(s, { t: S.AUTH, key });
      done(true, 'Password changed. Other devices are signed out.');
    } finally { s.authing = false; }
  }

  /** Load (or found) the signed-in name's House in the chosen character slot. */
  enter(s, m, playerName) {
    const sim = this.sim;
    let house = null;
    let heirState = null;
    // A player name finds its House from any device. Without one on file, a
    // device's old House token still works, and the name then claims it.
    const slot = Number.isInteger(m.slot) && m.slot >= 1 && m.slot <= SLOTS ? m.slot : 1;
    const player = playerKey(slotName(playerName, slot));
    const owned = this.store.getMeta('player:' + player);
    let token = owned || (typeof m.token === 'string' && /^[a-f0-9]{32}$/.test(m.token) ? m.token : null);
    if (m.fresh && m.found) token = null; // "Start a new House"
    /** another player's House is not claimable with a leftover token, nor another account's */
    const mine = (h) => (!h.player || h.player === player) && (!h.account || h.account === s.account);
    let taken = false;
    if (token) {
      // reconnect to a lingering heir, or load from storage
      house = [...sim.houses.values()].find((h) => h.token === token) || null;
      if (house && !mine(house)) { house = null; taken = true; }
      else if (!house) {
        const row = this.store.loadHouse(token);
        if (row && mine(row.house)) { house = sim.addHouse(row.house); heirState = row.heir; }
        else if (row) taken = true;
      }
      // two long names can share a slot's save name: never hand one's House to the other
      if (taken && token === owned) { this.reply(s, { t: S.ERROR, msg: 'This character slot is kept by another player. Pick another slot.' }); return; }
      // one player, one seat: the newest sign-in wins
      if (house) for (const o of this.sessions) if (o !== s && o.house === house) { o.house = null; o.conn.close(4002); }
    }
    // the cap counts everyone playing, returning players included (a heir
    // still lingering from this House does not count twice)
    const lingering = house && sim.ents.get(house.heirId)?.human;
    if (!lingering && this.humans.length >= this.maxPlayers) { this.reply(s, { t: S.ERROR, msg: 'This valley is full. Try again soon.' }); s.conn.close(4003); return; }
    if (!house) {
      const f = m.found || {};
      const faction = FACTIONS.includes(f.faction) ? f.faction : null;
      const given = cleanName(f.given, 14), name = cleanName(f.name, 16);
      if (!faction || !given || !name) { s.asked = true; this.reply(s, { t: S.ERROR, msg: 'Found a House first.', found: true }); return; }
      const now = Date.now();
      const recent = (this.foundings.get(s.conn.ip) || []).filter((t) => now - t < FOUNDING_WINDOW_MS);
      if (recent.length >= FOUNDINGS_PER_IP) { this.reply(s, { t: S.ERROR, msg: 'Too many new Houses from here. Try again later.' }); s.conn.close(4009); return; }
      recent.push(now);
      this.foundings.set(s.conn.ip, recent);
      if (this.foundings.size > 5000) this.foundings.clear();
      house = sim.createHouse({ name, given, faction, look: f.look, human: true });
      this.log('info', 'house_founded', { house: name, faction });
    }
    if (!heirState && house.offlineHeir) heirState = house.offlineHeir;
    delete house.offlineHeir;
    house.human = true;
    house.offline = false;
    sim.assignPlot(house);
    let p = sim.ents.get(house.heirId);
    if (p && p.human && !p.dead) { p.linger = 0; p.gone = false; }
    else if (!p || !p.human) {
      const now = heirState && heirState.season === sim.season.n;
      const st = now ? sim.restoreHeirState(heirState, house) : null;
      // saved in an earlier season: they retire as they would have online
      const retired = !now && heirState && typeof heirState.season === 'number' && heirState.season < sim.season.n ? sim.retireAbsentHeir(house, sim.restoreHeirState(heirState, house)) : null;
      p = sim.spawnHeir(house, { human: true, state: st });
      if (retired) sim.toast(p, `${retired.heir} retired when season ${retired.season} ended, with ${retired.renown} renown for the House. ${p.name} takes up the line.`);
    }
    s.house = house;
    s.net = newSession();
    house.player = player;
    house.account = s.account;
    if (this.store.getMeta('player:' + player) !== house.token) this.store.setMeta('player:' + player, house.token);
    this.saveHouse(house, p);
    // the House token is not sent: it would load the House without a password
    this.reply(s, { t: S.WELCOME, you: p.id, seed: sim.opts.seed, house: { id: house.id, faction: house.faction, name: house.name, given: house.given, look: house.look }, mode: 'server' });
    this.sendTowns([s]);
    this.backfill();
    this.log('info', 'join', { house: house.name, ip: s.conn.ip });
  }

  onClose(s) {
    this.sessions.delete(s);
    const p = this.player(s);
    if (!p) return;
    this.sim.setLinger(p, LINGER_SECONDS);
    this.saveHouse(p.house, p);
    this.log('info', 'leave', { house: p.house.name, lingering: p.linger > 0.05 });
  }

  /**
   * The signed-in name's five character slots, for the Login tab's cards:
   * each House's name, look and heir, read from the live valley when the
   * heir is in it and from the save otherwise. Only this account's Houses.
   */
  slotsFor(s) {
    const sim = this.sim, list = [];
    for (let n = 1; n <= SLOTS; n++) {
      const player = playerKey(slotName(s.account || '', n));
      const token = player ? this.store.getMeta('player:' + player) : null;
      let house = null, heir = null;
      if (typeof token === 'string') {
        const live = [...sim.houses.values()].find((h) => h.token === token);
        if (live) {
          house = live;
          const p = sim.ents.get(live.heirId);
          heir = p && p.human ? p : live.offlineHeir ?? this.store.loadHouse(token)?.heir ?? null;
        } else {
          const row = this.store.loadHouse(token);
          if (row) { house = row.house; heir = row.heir; }
        }
        if (house && ((house.player && house.player !== player) || (house.account && house.account !== s.account))) house = heir = null;
      }
      list.push(slotSummary(n, house, heir, house?.seenAt ?? null, house ? ribbonsOf(sim, house.id) : null));
    }
    return { q: 'slots', list };
  }

  saveHouse(house, p) {
    if (!house.human) return;
    // when the player was last in it, for "played 2 hours ago" on the Login tab
    if (p && p.human && !(p.linger > 0)) house.seenAt = Date.now();
    const { heirId, offlineHeir, ...rest } = house;
    void heirId;
    // an absent player's heir is no longer in the sim: keep the state they
    // left with, or the next periodic save would erase it
    const heir = p ? this.sim.heirState(p) : offlineHeir ?? null;
    try { this.store.saveHouse(rest, heir); }
    catch (e) { this.log('error', 'save_failed', { house: house.name, err: String(e) }); }
  }

  saveAll() {
    if (this.store.batch) this.store.batch(() => this.saveEach());
    else this.saveEach();
  }

  saveEach() {
    const sim = this.sim;
    for (const h of sim.houses.values()) {
      if (!h.human) continue;
      this.saveHouse(h, sim.ents.get(h.heirId));
    }
    const s = sim.season;
    this.store.setMeta('season', { n: s.n, name: s.name, elapsed: sim.time - s.start, score: s.score, nextRaidIn: s.nextRaid - sim.time, ...(s.ck ? { cal: [s.cy, s.ck] } : {}) });
    this.store.setMeta('world', worldState(sim));
    this.store.setMeta('daily', dailyState(sim));
    if (sim.lastSeason) this.store.setMeta('lastSeason', sim.lastSeason);
  }

  /**
   * Shutting down for a restart (usually an update): tell everyone, then close
   * each socket with 1012 "service restart" so clients come straight back
   * instead of backing off. Closing saves each player's House on the way out.
   */
  closeForRestart(msg) {
    this.notice(msg);
    for (const s of [...this.sessions]) s.conn.close(1012);
  }
}

/** The parts of the valley that are not in any House: who holds the shrines, bastion damage, Raid Night. */
export function worldState(sim) {
  const s = sim.season;
  return {
    wg: WORLD_GEN,
    seed: sim.opts.seed,
    season: s.n,
    shrines: sim.shrines.map((sh) => ({ id: sh.id, prog: Math.round(sh.prog * 100) / 100, owner: sh.owner })),
    bastions: sim.bastions.map((b) => ({ id: b.id, hp: Math.round(b.hp), ruined: !!b.ruined })),
    raid: s.raid ? { left: Math.max(0, s.raidEnd - sim.time), base: s.raidBase || null, breach: s.raidBreach || [], at: s.raidAt || 0, n: s.raidN || 0 } : null,
    // the rally for the next Raid Night, so an update in the hour before keeps it
    rally: sim.rally ? { at: sim.rally.at, who: [...sim.rally.who].map(([id, r]) => [id, r.n, r.f]), warned: sim.rally.warned } : null,
    lastRaid: s.lastRaid || null,
  };
}

/** Put saved world state back. Unknown or malformed entries are skipped, never trusted. */
export function restoreWorld(sim, w) {
  const num = (v, lo, hi) => (typeof v === 'number' && Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : null);
  for (const r of Array.isArray(w.shrines) ? w.shrines : []) {
    const sh = sim.shrines.find((x) => x.id === r?.id);
    if (!sh) continue;
    const prog = num(r.prog, -100, 100);
    if (prog != null) sh.prog = prog;
    sh.owner = FACTIONS.includes(r.owner) ? r.owner : null;
  }
  for (const r of Array.isArray(w.bastions) ? w.bastions : []) {
    const b = sim.bastions.find((x) => x.id === r?.id);
    if (!b) continue;
    const hp = num(r.hp, 0, b.maxHp);
    if (hp != null) b.hp = hp;
    b.ruined = !!r.ruined;
  }
  const left = num(w.raid?.left, 0, sim.seasonCfg.raidLength);
  if (left) {
    sim.season.raid = true;
    sim.season.raidEnd = sim.time + left;
    const base = w.raid.base;
    if (base && typeof base.witch === 'number' && typeof base.hunter === 'number') sim.season.raidBase = { witch: base.witch, hunter: base.hunter };
    sim.season.raidBreach = Array.isArray(w.raid.breach) ? w.raid.breach.filter((b) => Array.isArray(b) && FACTIONS.includes(b[0]) && typeof b[1] === 'string').slice(0, 20) : [];
    if (typeof w.raid.at === 'number') sim.season.raidAt = w.raid.at;
    if (typeof w.raid.n === 'number') sim.season.raidN = w.raid.n | 0;
  }
  // who answered the rally for the next Raid Night
  const r = w.rally;
  if (r && typeof r.at === 'number' && Array.isArray(r.who)) {
    const R = rallyFor(sim, r.at);
    for (const x of r.who.slice(0, 500)) if (Array.isArray(x) && typeof x[0] === 'string' && typeof x[1] === 'string' && FACTIONS.includes(x[2])) R.who.set(x[0], { n: x[1].slice(0, 40), f: x[2] });
    if (Array.isArray(r.warned)) R.warned = r.warned.filter((m) => typeof m === 'number');
  }
  const lr = w.lastRaid;
  if (lr && typeof lr === 'object' && lr.got && typeof lr.got.witch === 'number' && typeof lr.got.hunter === 'number') {
    sim.season.lastRaid = { n: lr.n | 0, got: { witch: lr.got.witch, hunter: lr.got.hunter }, won: FACTIONS.includes(lr.won) ? lr.won : null,
      top: Array.isArray(lr.top) && typeof lr.top[0] === 'string' ? [lr.top[0], +lr.top[1] || 0, FACTIONS.includes(lr.top[2]) ? lr.top[2] : ''] : null,
      breach: Array.isArray(lr.breach) ? lr.breach.filter((b) => Array.isArray(b) && FACTIONS.includes(b[0]) && typeof b[1] === 'string').slice(0, 20) : [] };
  }
}
