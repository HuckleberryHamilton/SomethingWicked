// @ts-check
// Offline / single-device transport: runs the authoritative Sim in the page,
// with bot Houses filling the valley. Speaks the same protocol as the
// WebSocket transport, so the client cannot tell the difference.
import { Sim } from '../../shared/sim/sim.js';
import { DT, TICK_HZ } from '../../shared/constants.js';
import { buildSnapshot, newSession, townData, answerQuery, slotSummary, S } from '../../shared/protocol.js';
import { store } from '../store.js';
import { playerKey } from '../../shared/player.js';
import { dailyState, restoreDaily } from '../../shared/sim/daily.js';

/** Before player names there was one save per device, under this key. */
const OLD_KEY = 'local.v1';
const saveKey = (player) => `${OLD_KEY}.${playerKey(player)}`;

export class LocalTransport {
  /** @param {{name:string, given:string, faction:'witch'|'hunter', look?:number}|null} founding @param {string} player */
  constructor(founding, player) {
    this.mode = 'local';
    this.key = saveKey(player);

    /** @type {(m:any)=>void} */
    this.cb = () => {};
    this.acc = 0;
    /** set while the pause menu is up */
    this.paused = false;
    this.session = newSession();
    this.saveAt = 0;
    this.townAt = 0;
    this.lastId = -1;
    this.snapInterval = 1000 / TICK_HZ;
    /** how far (ms) the screen already is into the latest snapshot's interval */
    this.snapAge = 0;
    const saved = store.get(this.key);
    const seasonN = saved?.season?.n ?? 1;
    this.sim = new Sim({ seed: 20261204, bots: 26, seasonNumber: seasonN, revenants: true, omens: true });
    const sim = this.sim;
    let house;
    if (saved && saved.house) {
      house = sim.addHouse(saved.house);
      house.human = true;
      sim.assignPlot(house);
      sim.season.start = -(saved.season?.elapsed ?? 0);
      sim.season.score = saved.season?.score ?? sim.season.score;
      sim.season.nextRaid = sim.time + Math.max(20, saved.season?.nextRaidIn ?? sim.seasonCfg.firstRaid);
      sim.memorial = saved.memorial || [];
      sim.lastSeason = saved.lastSeason || null;
      restoreDaily(sim, saved.daily);
      const st = saved.heir && saved.heir.season === seasonN ? sim.restoreHeirState(saved.heir) : null;
      this.p = sim.spawnHeir(house, { human: true, state: st });
    } else {
      if (!founding) throw new Error('No House yet');
      house = sim.createHouse({ ...founding, human: true });
      house.stash.draughts = 0;
      this.p = sim.spawnHeir(house, { human: true });
    }
    this.house = house;
    this.lastId = this.p.id;
    if (store.get('settings')?.auto === false) this.p.autoOn = false;
    window.addEventListener('pagehide', () => this.save());
    document.addEventListener('visibilitychange', () => { if (document.hidden) this.save(); });
  }

  static hasSave(player) { return !!store.get(saveKey(player))?.house; }
  /** Which House a save holds, for the character list: {name, given, faction} or null. */
  static info(player) {
    const s = store.get(saveKey(player));
    return s?.house ? { name: s.house.name, given: s.house.given, faction: s.house.faction, look: s.house.look, level: s.heir?.level, slot: slotSummary(0, s.house, s.heir, s.saved, s.daily?.tally?.h?.[s.house.id]?.r ?? null) } : null;
  }
  static wipe(player) { store.del(saveKey(player)); }
  /** Is there a House from before names that nobody has claimed? */
  static unclaimed() { return !!store.get(OLD_KEY)?.house; }

  /** File the device's old nameless save under this player, once. */
  static claim(player) {
    const old = store.get(OLD_KEY);
    if (old?.house && !LocalTransport.hasSave(player) && store.set(saveKey(player), old)) store.del(OLD_KEY);
  }

  /** The text of a save file, for carrying a House to another device. */
  static exportSave(player) {
    const save = store.get(saveKey(player));
    return save?.house ? JSON.stringify({ game: 'something-wicked', player, save }) : null;
  }

  /** Read a save file's text: {player, save}, or null if it is not one. */
  static readSave(text) {
    try {
      const f = JSON.parse(text);
      const h = f?.save?.house;
      if (f.game !== 'something-wicked' || !h || !['witch', 'hunter'].includes(h.faction) || typeof h.name !== 'string' || typeof h.given !== 'string') return null;
      return { player: String(f.player || ''), save: f.save };
    } catch {
      return null;
    }
  }

  static writeSave(player, save) { return store.set(saveKey(player), save); }

  onMessage(cb) {
    this.cb = cb;
    const sim = this.sim;
    cb({ t: S.WELCOME, you: this.p.id, seed: sim.opts.seed, house: { id: this.house.id, faction: this.house.faction, name: this.house.name, given: this.house.given, look: this.house.look }, mode: 'local' });
    cb(townData(sim));
  }

  /** Keep the player pointer on the House's current heir (it changes on death). */
  player() {
    const cur = this.sim.ents.get(this.house.heirId);
    if (cur && cur !== this.p) { this.p = cur; this.session.known.clear(); }
    return this.p;
  }

  send(msg) {
    const sim = this.sim;
    const p = this.player();
    if (msg.t === 'in') sim.setInput(p, msg);
    else if (msg.t === 'cmd') {
      const res = sim.command(p, msg.cmd);
      this.player();
      this.cb({ t: S.REPLY, id: msg.id, res: { ok: res?.ok, msg: res?.msg } });
      if (msg.cmd.c === 'raise' || msg.cmd.c === 'place' || msg.cmd.c === 'unplace' || msg.cmd.c === 'turn' || msg.cmd.c === 'move' || msg.cmd.c === 'upgrade') this.cb(townData(sim));
    } else if (msg.t === 'chat') {
      const res = sim.chat(p, String(msg.ch), msg.msg);
      if (!res.ok && res.msg) this.cb({ t: S.REPLY, id: msg.id, res });
    } else if (msg.t === 'q') {
      this.cb({ t: S.REPLY, id: msg.id, res: answerQuery(sim, p, msg.q) });
    }
  }

  update(dtSec) {
    const sim = this.sim;
    if (this.paused) { this.acc = 0; return; }
    this.acc += Math.min(0.25, dtSec);
    let steps = 0;
    /** @type {any[]} */
    const evs = [];
    // Run the steps that are due, then hand the client one snapshot carrying
    // every event: one HUD and scene update per frame, not one per tick.
    while (this.acc >= DT && steps < 5) {
      sim.step();
      this.acc -= DT;
      steps++;
      const p = this.player();
      const prev = this.lastId;
      for (const e of sim.takeEvents()) if (sim.visibleTo(e, p) || (e.to !== undefined && e.to === prev)) evs.push(e);
      this.lastId = p.id;
    }
    if (steps) {
      this.snapInterval = (steps * DT * 1000);
      // frames and ticks never line up exactly: pass on the leftover time
      this.snapAge = Math.max(0, (steps - 1) * DT + this.acc) * 1000;
      this.cb(buildSnapshot(sim, this.player(), this.session, evs));
    }
    const now = performance.now();
    if (now > this.townAt) { this.townAt = now + 4000; this.cb(townData(sim)); }
    // gear dropped on the ground: save now, so a reload cannot bring it back
    if (sim.saveSoon.size) { sim.saveSoon.clear(); this.saveAt = 0; }
    if (now > this.saveAt) { this.saveAt = now + 10000; this.save(); }
  }

  save() {
    const sim = this.sim;
    const s = sim.season;
    store.set(this.key, {
      v: 1,
      house: { ...this.house, heirId: undefined },
      heir: sim.heirState(this.player()),
      season: { n: s.n, elapsed: sim.time - s.start, score: s.score, nextRaidIn: s.nextRaid - sim.time },
      memorial: sim.memorial.slice(-80),
      lastSeason: sim.lastSeason || null,
      daily: dailyState(sim),
      saved: Date.now(),
    });
  }
}
