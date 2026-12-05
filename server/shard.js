// @ts-check
// One shard = one valley = one Sim. Owns sessions, the fixed-rate tick,
// interest-managed snapshots, reconnect/linger, bot backfill and saving.
import { Sim } from '../shared/sim/sim.js';
import { addBot } from '../shared/sim/bots.js';
import { DT, SNAPSHOT_EVERY, FACTIONS } from '../shared/constants.js';
import { buildSnapshot, newSession, townData, answerQuery, PROTOCOL, S } from '../shared/protocol.js';

const LINGER_SECONDS = 12;
const MAX_MSGS_PER_SEC = 60;
const SNAPSHOT_BACKLOG_LIMIT = 256 * 1024;

const cleanName = (s, max) => (typeof s === 'string' ? s.normalize('NFC').replace(/[^\p{L} '-]/gu, '').replace(/\s+/g, ' ').trim().slice(0, max) : '');

export class Shard {
  /**
   * @param {{store:any, seed:number, bots:number, season:any, log:(lvl:string,msg:string,f?:any)=>void, maxPlayers?:number}} o
   */
  constructor(o) {
    this.store = o.store;
    this.log = o.log;
    this.botTarget = o.bots;
    this.maxPlayers = o.maxPlayers ?? 100;
    const saved = this.store.getMeta('season');
    this.sim = new Sim({ seed: o.seed, bots: 0, season: o.season, seasonNumber: saved?.n ?? 1 });
    const sim = this.sim;
    if (saved) {
      sim.season.start = -(saved.elapsed ?? 0);
      sim.season.score = saved.score ?? sim.season.score;
      sim.season.nextRaid = sim.time + Math.max(30, saved.nextRaidIn ?? sim.seasonCfg.firstRaid);
      sim.lastSeason = this.store.getMeta('lastSeason');
    }
    sim.memorial = this.store.recentMemorial(200);
    /** @type {Set<any>} */ this.sessions = new Set();
    this.stats = { ticks: 0, slowTicks: 0, lastTickMs: 0, maxTickMs: 0 };
    this.backfill();
  }

  start() {
    let next = performance.now();
    const loop = () => {
      const now = performance.now();
      let n = 0;
      while (now >= next && n < 4) {
        const t0 = performance.now();
        this.tick();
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
    const evs = sim.takeEvents();
    for (const e of evs) if (e.e === 'memorial') this.store.appendMemorial(e.record);

    const snapNow = sim.tickN % SNAPSHOT_EVERY === 0;
    for (const s of this.sessions) {
      const p = this.player(s);
      if (!p) continue;
      for (const e of evs) if (sim.visibleTo(e, p) || e.to === s.lastId) s.out.push(e);
      s.lastId = p.id;
      if (!snapNow || !s.conn.open) continue;
      if (s.conn.backlog > SNAPSHOT_BACKLOG_LIMIT) { s.out.length = Math.min(s.out.length, 50); continue; }
      const snap = buildSnapshot(sim, p, s.net, s.out.splice(0, 200));
      s.conn.send(JSON.stringify(snap));
    }

    // lingering heirs whose players never came back
    for (const p of [...sim.players]) {
      if (p.gone) {
        this.saveHouse(p.house, p);
        p.house.offlineHeir = sim.heirState(p);
        sim.removePlayer(p);
        p.house.offline = true;
        this.log('info', 'linger_expired', { house: p.house.name });
      }
    }

    if (sim.tickN % 100 === 0) {
      const town = JSON.stringify(townData(sim));
      for (const s of this.sessions) if (s.p && s.conn.open) s.conn.send(town);
    }
    if (sim.tickN % 200 === 0) this.backfill();
    if (sim.tickN % 600 === 0) this.saveAll();
  }

  player(s) {
    if (!s.house) return null;
    const p = this.sim.ents.get(s.house.heirId);
    return p && p.human ? p : null;
  }

  /** Keep the valley populated: bots fill toward a target, leave as humans arrive. */
  backfill() {
    const sim = this.sim;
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
    const s = { conn, house: null, p: null, out: [], net: newSession(), rl: { t: 0, n: 0 }, lastId: -1 };
    this.sessions.add(s);
    const helloTimer = setTimeout(() => { if (!s.house) conn.close(4000); }, 10000);
    conn.on('message', (str) => this.onMsg(s, str));
    conn.on('close', () => { clearTimeout(helloTimer); this.onClose(s); });
  }

  reply(s, msg) { if (s.conn.open) s.conn.send(JSON.stringify(msg)); }

  onMsg(s, str) {
    const now = Date.now();
    if (now - s.rl.t > 1000) { s.rl.t = now; s.rl.n = 0; }
    if (++s.rl.n > MAX_MSGS_PER_SEC) { if (s.rl.n > MAX_MSGS_PER_SEC * 3) s.conn.close(4008); return; }
    if (str.length > 4096) return;
    let m;
    try { m = JSON.parse(str); } catch { return; }
    if (!m || typeof m !== 'object' || typeof m.t !== 'string') return;
    const sim = this.sim;

    if (m.t === 'hello') return this.hello(s, m);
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
        if (['raise', 'place', 'unplace', 'upgrade'].includes(m.cmd.c)) this.reply(s, townData(sim));
        if (m.cmd.c === 'raise') s.net = newSession();
        break;
      }
      case 'q':
        this.reply(s, { t: S.REPLY, id: m.id, res: answerQuery(sim, p, String(m.q)) });
        break;
      case 'ping':
        this.reply(s, { t: S.PONG, at: m.at });
        break;
    }
  }

  hello(s, m) {
    if (s.house) return;
    if (m.v !== PROTOCOL) { this.reply(s, { t: S.ERROR, msg: 'Please reload: the game has been updated.' }); s.conn.close(4001); return; }
    const sim = this.sim;
    let house = null;
    let heirState = null;
    if (typeof m.token === 'string' && /^[a-f0-9]{32}$/.test(m.token)) {
      // reconnect to a lingering heir, or load from storage
      house = [...sim.houses.values()].find((h) => h.token === m.token) || null;
      if (house) {
        for (const o of this.sessions) if (o !== s && o.house === house) { o.house = null; o.conn.close(4002); }
      } else {
        const row = this.store.loadHouse(m.token);
        if (row) { house = sim.addHouse(row.house); heirState = row.heir; }
      }
    }
    if (!house) {
      const f = m.found || {};
      const faction = FACTIONS.includes(f.faction) ? f.faction : null;
      const given = cleanName(f.given, 14), name = cleanName(f.name, 16);
      if (!faction || !given || !name) { this.reply(s, { t: S.ERROR, msg: 'Found a House first.', found: true }); return; }
      if (this.humans.length >= this.maxPlayers) { this.reply(s, { t: S.ERROR, msg: 'This valley is full. Try again soon.' }); s.conn.close(4003); return; }
      house = sim.createHouse({ name, given, faction, human: true });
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
      const st = heirState && heirState.season === sim.season.n ? sim.restoreHeirState(heirState) : null;
      p = sim.spawnHeir(house, { human: true, state: st });
    }
    s.house = house;
    s.net = newSession();
    this.reply(s, { t: S.WELCOME, you: p.id, token: house.token, seed: sim.opts.seed, house: { id: house.id, faction: house.faction, name: house.name, given: house.given }, mode: 'server' });
    this.reply(s, townData(sim));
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

  saveHouse(house, p) {
    if (!house.human) return;
    const { heirId, offlineHeir, ...rest } = house;
    void heirId; void offlineHeir;
    try { this.store.saveHouse(rest, p && !p.dead ? this.sim.heirState(p) : null); }
    catch (e) { this.log('error', 'save_failed', { house: house.name, err: String(e) }); }
  }

  saveAll() {
    const sim = this.sim;
    for (const h of sim.houses.values()) {
      if (!h.human) continue;
      this.saveHouse(h, sim.ents.get(h.heirId));
    }
    const s = sim.season;
    this.store.setMeta('season', { n: s.n, elapsed: sim.time - s.start, score: s.score, nextRaidIn: s.nextRaid - sim.time });
    if (sim.lastSeason) this.store.setMeta('lastSeason', sim.lastSeason);
  }
}
