// @ts-check
// Authoritative simulation. Runs unchanged on the Node shard server and inside
// the browser (offline / single-player mode). Clients only send intent:
// movement, taps, ability presses and menu commands. Everything with a
// consequence is decided here.
import { DT, TICK_HZ, VALLEY, SIGHT_RANGE, LEVEL_CAP, PARTY_MAX, BAG_SLOTS, SEASON_DEFAULTS, ZONES, FACTION_INFO, enemyOf, INTEREST_RADIUS, WORLD_GEN, GRUDGE_NEAR, CALENDAR } from '../constants.js';
import { calendarAt, tickCalendar } from './calendar.js';
import { setRally } from './raids.js';
import { RNG, token } from '../rng.js';
import { buildWorld } from '../world.js';
import { zoneAt, relZone, deathRulingAt, isWarded } from '../zones.js';
import { edgesWide, outsideWide, passAt, onBeckBridge, HINTERLANDS, wardX } from '../shape.js';
import { ITEMS, STARTER } from '../data/items.js';
import { MONSTERS } from '../data/monsters.js';
import { upgradeHouse, upgradeHeir, sortBoons, placeBelow } from '../save.js';
import { xpToNext, MOVE_SPEED, cleanLoadout, RELIC_KEYS, AFFINITIES, AFFINITY_LVL, AP_MAX, affinityKeys, affinityFor } from '../data/progression.js';
import * as talk from './talk.js';
import * as revenants from './revenants.js';
import { omenIs, OMEN_K } from './omens.js';
import { newLedger, heirName, valorFor, epitaph, renownFor, computeHonors, markKill } from './lineage.js';
import * as combat from './combat.js';
import * as mon from './monsters.js';
import * as eco from './economy.js';
import * as obj from './objectives.js';
import * as bots from './bots.js';
import * as lairs from './lairs.js';
import * as quests from './quests.js';
import * as delves from './delves.js';
import * as caves from './caves.js';
import * as chat from './chat.js';
import * as well from './well.js';
import * as daily from './daily.js';
import * as fury from './fury.js';
import { own, EQUIP_SLOTS } from './guard.js';
import { cleanLook, cleanDye } from '../data/looks.js';
import * as specials from './specials.js';
import * as fires from './fires.js';
import { clearArts, tickHeir } from './arts.js';

/** Uniform grid for radius queries. Rebuilt every tick (cheap at this scale). */
class Grid {
  constructor(cell = 8) {
    this.cell = cell;
    /** @type {Map<number, any[]>} cells keep their arrays between ticks */
    this.m = new Map();
    /** @type {any[][]} cells filled this tick */
    this.used = [];
  }
  key(cx, cz) { return (cx + 512) * 4096 + (cz + 2048); }
  /** Empty the cells in place: no new arrays, nothing for the GC every tick. */
  clear() { for (const a of this.used) a.length = 0; this.used.length = 0; }
  add(e) {
    const k = this.key(Math.floor(e.x / this.cell), Math.floor(e.z / this.cell));
    // most bodies are still in the cell they were in a tick ago
    let a = e.cellK === k ? e.cell : this.m.get(k);
    if (!a) this.m.set(k, (a = []));
    e.cellK = k;
    e.cell = a;
    if (!a.length) this.used.push(a);
    a.push(e);
  }
  query(x, z, r, out = []) {
    const c = this.cell;
    const x0 = Math.floor((x - r) / c), x1 = Math.floor((x + r) / c);
    const z0 = Math.floor((z - r) / c), z1 = Math.floor((z + r) / c);
    const r2 = r * r;
    for (let cx = x0; cx <= x1; cx++)
      for (let cz = z0; cz <= z1; cz++) {
        const a = this.m.get(this.key(cx, cz));
        if (!a || !a.length) continue;
        for (let i = 0; i < a.length; i++) {
          const e = a[i], dx = e.x - x, dz = e.z - z;
          if (dx * dx + dz * dz <= r2) out.push(e);
        }
      }
    return out;
  }
  /** Everything in the cells that touch the square of half-width r round (x, z): a little more than asked, never less. */
  box(x, z, r, out = []) {
    const c = this.cell;
    const x1 = Math.floor((x + r) / c), z0 = Math.floor((z - r) / c), z1 = Math.floor((z + r) / c);
    for (let cx = Math.floor((x - r) / c); cx <= x1; cx++)
      for (let cz = z0; cz <= z1; cz++) {
        const a = this.m.get(this.key(cx, cz));
        if (a) for (let i = 0; i < a.length; i++) out.push(a[i]);
      }
    return out;
  }
}

export const dist = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);

/** "Aric IV's Saber": the first carrier gives an heirloom its name. */
export function heirloomName(heir, itemName) {
  const noun = itemName.split(' ').slice(-1)[0];
  return `${heir}\u2019s ${noun}`;
}

/** A saved item that the game knows. @param {any} it */
const isItem = (it) => !!it && typeof it === 'object' && !!own(ITEMS, it.k);
/** @param {any} list */
const realItems = (list) => (Array.isArray(list) ? list.filter(isItem) : []);

export class Sim {
  /**
   * @param {{seed?:number, bots?:number, season?:Partial<typeof SEASON_DEFAULTS>, rngSeed?:number, seasonNumber?:number, clock?:() => number, revenants?:boolean, omens?:boolean, calendar?:Partial<typeof CALENDAR>}} opts
   */
  constructor(opts = {}) {
    this.opts = { seed: 20261204, bots: 24, ...opts };
    this.seasonCfg = { ...SEASON_DEFAULTS, ...(opts.season || {}) };
    this.rng = new RNG((opts.rngSeed ?? Date.now()) >>> 0);
    /** wall-clock milliseconds, for things that follow the real day (the House Well) */
    this.clock = opts.clock || (() => Date.now());
    /** the valley's year, on the real clock (calendar.js); refreshed once a second */
    this.calendarCfg = { ...CALENDAR, ...(opts.calendar || {}) };
    this.calendar = calendarAt(this.clock(), this.calendarCfg);
    /** @type {any} the standings board, re-sorted every few seconds (standings.js) */
    this._st = null;
    this.world = buildWorld(this.opts.seed);
    this.tickN = 0;
    this.time = 0;
    this.nextId = 1;
    /** @type {Map<number, any>} all dynamic entities by id */
    this.ents = new Map();
    /** @type {Set<any>} */ this.players = new Set();
    /** @type {Set<any>} */ this.monsters = new Set();
    /** @type {Map<string, any>} */ this.houses = new Map();
    /** @type {Map<number, any>} */ this.parties = new Map();
    /** @type {any[]} */ this.events = [];
    /** Finished heirs this season and before (most recent last). */
    /** @type {any[]} */ this.memorial = [];
    /** @type {any[]} */ this.feed = [];
    /** @type {any} */
    this.lastSeason = null;
    /** today's events and their boards (sim/daily.js), and yesterday's winners */
    /** @type {any} */ this.daily = null;
    /** @type {any} */ this.dailyPrev = null;
    /** @type {any} */ this.dailyTally = null;
    /** @type {any} */
    this.bossSpawn = null;
    this.grid = new Grid(8);
    this.nodes = this.world.nodes.map((n) => ({ ...n, ready: true, at: 0 }));
    /** nodes picked clean, waiting to regrow */
    /** @type {Set<any>} */ this.nodesDown = new Set();
    /** nodes by 8 m cell, for auto-gathering without scanning them all */
    /** @type {Map<number, any[]>} */ this.nodeGrid = new Map();
    for (const n of this.nodes) { const k = this.grid.key(Math.floor(n.x / 8), Math.floor(n.z / 8)); (this.nodeGrid.get(k) || this.nodeGrid.set(k, []).get(k)).push(n); }
    /** short-lived things get their own sets, so their ticks skip the crowd */
    /** @type {Set<any>} */ this.projs = new Set();
    /** @type {Set<any>} */ this.traps = new Set();
    /** @type {Set<any>} */ this.caches = new Set();
    /** Houses to save at once (the server empties it each tick): gear left the House for the ground */
    /** @type {Set<any>} */ this.saveSoon = new Set();
    this.respawns = [];
    /** rev10: hand-lit fires (fires.js), pending rockfalls (hazards.js), fire-lit hooks */
    /** @type {any[]} */ this.fires = [];
    /** @type {any[]} */ this.rockfalls = [];
    /** @type {any[]} */ this.onFireLit = [];
    /** @type {Set<number>|null} coarse cells near players, refreshed each second */
    this.wake = null;
    /** monsters awake right now (the only ones that think) */
    /** @type {any[]} */ this.awake = [];
    /** @type {any[]} */
    this.lairs = [];
    /** burning ground and other lingering effects */
    /** @type {Set<any>} */ this.zones = new Set();
    lairs.initLairs(this);
    this.season = obj.newSeason(this, opts.seasonNumber ?? 1);
    this.shrines = this.world.shrines.map((s) => ({ ...s, t: 's', r: 6, prog: 0, owner: null, present: { witch: 0, hunter: 0 } }));
    this.bastions = this.world.bastions.map((b, i) => obj.makeBastion(this, b, i));
    mon.spawnAll(this);
    /** open delves and the instances parties are fighting through (sim/delves.js) */
    /** @type {Map<number, any>} */ this.delves = new Map();
    /** @type {Map<number, any>} */ this.instances = new Map();
    this.delveN = 1; this.instN = 1; this.delveVer = 1;
    /** @type {Map<number, number>} */ this.siteRest = new Map();
    delves.initDelves(this);
    caves.initCaves(this);
    bots.populate(this, this.opts.bots);
  }

  id() { return this.nextId++; }

  /** @param {any} ev */
  emit(ev) { this.events.push(ev); }
  toast(p, msg, kind = 'info') { if (p && !p.bot) this.emit({ e: 'toast', to: p.id, msg, kind }); }
  feedLine(msg, kind = 'feed') {
    const line = { t: Math.round(this.time), msg, kind };
    this.feed.push(line);
    if (this.feed.length > 40) this.feed.shift();
    this.emit({ e: 'feed', all: true, msg, kind });
  }
  takeEvents() { const e = this.events; this.events = []; return e; }

  // ── houses & heirs ───────────────────────────────────────────────
  /**
   * @param {{name:string, given:string, faction:'witch'|'hunter', look?:number, human?:boolean, persona?:string, id?:string, token?:string}} o
   */
  createHouse(o) {
    const id = o.id || 'h' + token(6);
    const house = {
      id,
      token: o.token || token(16),
      name: o.name,
      given: o.given,
      faction: o.faction,
      // how its heirs look: skin, hair and beard (data/looks.js)
      look: cleanLook(o.look, id),
      human: !!o.human,
      persona: o.persona || 'steady',
      gen: 1,
      renown: 0,
      perks: {},
      // a founding chest: enough for one first craft at the workbench (a weapon, or a fence and a bit)
      stash: { gold: 30, res: { timber: 6, herb: 3 }, items: [], draughts: 0, decor: {} },
      home: { tier: 1, decor: [] },
      plot: -1,
      heirloom: null,
      grudge: null,
      heirs: [],
      comfort: 0,
      created: Date.now(),
    };
    this.addHouse(house);
    return house;
  }

  /** Register an existing (possibly persisted) house. */
  addHouse(house) {
    house.stash ||= { gold: 0, res: {}, items: [], draughts: 0, decor: {} };
    house.stash.decor ||= {};
    house.stash.res ||= {};
    // a save from an older version: renamed content follows its new name, and
    // anything this version does not know goes to house.lost, not the bin
    upgradeHouse(house);
    house.stash.items = realItems(house.stash.items);
    house.home ||= { tier: 1, decor: [] };
    house.perks ||= {};
    house.heirs ||= [];
    house.look = cleanLook(house.look, house.id);
    house.loadout = cleanLoadout(house.faction, house.loadout);
    // relic pages found in delves: abilities either side can learn early
    house.relics = Array.isArray(house.relics) ? house.relics.filter((k) => RELIC_KEYS.includes(k)) : [];
    // waystones the House has found; the hearth is always known
    const hearth = this.world.ways.find((w) => w.faction === house.faction && w.hearth);
    house.ways ||= [];
    if (hearth && !house.ways.includes(hearth.id)) house.ways.push(hearth.id);
    this.houses.set(house.id, house);
    this.assignPlot(house);
    eco.recomputeComfort(house);
    return house;
  }

  assignPlot(house) {
    const town = this.world.towns[house.faction];
    const taken = new Set([...this.houses.values()].filter((h) => h !== house && h.faction === house.faction && h.plot >= 0).map((h) => h.plot));
    if (house.plot >= 0 && !taken.has(house.plot)) return;
    let free = town.plots.findIndex((_, i) => !taken.has(i));
    if (free < 0 && house.human) {
      // humans evict a bot house from its plot, then the longest-absent human
      const kin = [...this.houses.values()].filter((h) => h !== house && h.faction === house.faction && h.plot >= 0);
      const bot = kin.find((h) => !h.human);
      const gone = bot ? null : kin.filter((h) => h.offline).sort((a, b) => (a.offlineAt || 0) - (b.offlineAt || 0))[0];
      const out = bot || gone;
      if (out) { free = out.plot; out.plot = -1; }
    }
    house.plot = free;
  }

  /**
   * Spawn the House's current heir. `state` restores a persisted heir.
   * @param {any} house @param {{human?:boolean, bot?:boolean, state?:any}} o
   */
  spawnHeir(house, o = {}) {
    const town = this.world.towns[house.faction];
    const st = o.state;
    const startLevel = 1 + 2 * (house.perks.old_blood || 0);
    const p = {
      id: this.id(),
      t: 'p',
      human: !!o.human,
      bot: !!o.bot,
      houseId: house.id,
      house,
      faction: house.faction,
      given: house.given,
      gen: house.gen,
      name: heirName(house.given, house.gen),
      x: st?.x ?? town.hearth.x + this.rng.range(-3, 3),
      z: st?.z ?? town.hearth.z + this.rng.range(-3, 3),
      rot: house.faction === 'witch' ? 0 : Math.PI,
      r: 0.5,
      level: st?.level ?? startLevel,
      xp: st?.xp ?? 0,
      hp: 1,
      maxHp: 1,
      shield: 0, shieldT: 0,
      power: 0, armor: 0, crit: 0, speed: MOVE_SPEED, range: 7, kind: 'ranged', atkInterval: 1,
      atkCd: 0, cds: [0, 0, 0], spare: {}, dodgeCd: 0, dashT: 0, dashVx: 0, dashVz: 0, iframes: 0, rootT: 0,
      ap: AP_MAX, maxAp: AP_MAX, affinity: affinityFor(house.faction, st?.affinity), beguileT: 0, empowerUntil: 0, empowerDmg: 0, empowerHaste: 0,
      fury: 0, furyUntil: 0, furyDur: 0,
      draughtCd: 0, hot: null, dots: [],
      boons: st?.boons ? sortBoons(st.boons).boons : {},
      swUsed: st?.swUsed ?? false,
      pendingBoons: (st?.pendingBoons ?? 0) + (st?.boons ? sortBoons(st.boons).refund : 0),
      boonOffer: null,
      equip: st?.equip ?? {
        weapon: eco.makeItem(this, STARTER[house.faction].weapon, Math.max(1, startLevel - 1), 0),
        armor: eco.makeItem(this, STARTER[house.faction].armor, Math.max(1, startLevel - 1), 0),
        trinket: null,
        hat: null,
        boots: null,
      },
      bag: st?.bag ?? { gold: 0, res: {}, items: [], draughts: 3 },
      // the robe's colour if the player picked one; null wears the armor's own
      dye: cleanDye(st?.dye),
      target: null, manual: false, approach: null, moveTo: null, manualT: -9,
      aggressors: {}, dmgLog: {}, recentKills: [], recentPk: [],
      autoOn: st?.autoOn ?? true,
      gatherOn: st?.gatherOn ?? false, gatherSkip: new Map(), gatherSeek: null,
      lastAct: this.time, idle: false,
      input: { mx: 0, mz: 0 },
      gatherId: null, gatherT: 0, recallT: 0,
      partyId: null, invite: null,
      dead: false, raiseAt: 0, linger: 0, wounded: st?.wounded ?? 0,
      lastHit: -99, inCombat: -99,
      rel: 0, zone: 0,
      ledger: st?.ledger ?? newLedger(house, house.gen, this.season.n, this.time, startLevel),
      quests: st?.quests ?? quests.blank(),
      atCamp: false, travelTo: null,
      invDirty: true,
      brain: null,
    };
    // gear from an older version whose weapon no longer exists: keep the rest, hand them the plain weapon
    if (!p.equip.weapon) p.equip.weapon = eco.makeItem(this, STARTER[house.faction].weapon, Math.max(1, p.level - 1), 0);
    if (!st && house.heirloom) {
      for (const [slot, it] of Object.entries(house.heirloom)) {
        if (it && ITEMS[it.k]?.slot === slot) p.equip[slot] = it;
      }
      house.heirloom = null;
    }
    // a saved spot can sit inside a rock or giant trunk that a newer valley
    // grew there: step the heir out to its edge before they wake
    if (st) for (let i = 0; i < 3; i++) { const out = this.world.pushOut(p.x, p.z, p.r * 0.8); if (!out) break; p.x = out[0]; p.z = out[1]; }
    p.zone = zoneAt(p.z);
    p.rel = relZone(p.faction, p.z);
    combat.recalc(this, p);
    p.hp = st?.hp ? Math.min(st.hp, p.maxHp) : p.maxHp;
    if (p.ledger.born == null || st == null) p.ledger.born = this.time;
    this.ents.set(p.id, p);
    this.players.add(p);
    house.heirId = p.id;
    if (!p.bot) { quests.refreshOffers(this, p); if (!st) quests.starter(this, p); }
    return p;
  }

  /** Snapshot of an heir for persistence. */
  heirState(p) {
    if (p.dead) return null;
    return {
      gen: p.gen, level: p.level, xp: p.xp, hp: Math.round(p.hp), boons: p.boons, swUsed: p.swUsed,
      pendingBoons: p.pendingBoons + (p.boonOffer ? 0 : 0), equip: p.equip, bag: p.bag,
      ledger: { ...p.ledger, born: p.ledger.born - this.time },
      // an heir saved below ground wakes at the delve's mouth
      x: p.inst && p.instFrom ? p.instFrom.x : p.x, z: p.inst && p.instFrom ? p.instFrom.z : p.z, wounded: p.wounded, autoOn: p.autoOn, gatherOn: p.gatherOn, season: this.season.n,
      quests: p.quests, wg: WORLD_GEN, affinity: p.affinity || null, dye: p.dye ?? null,
      // rev10: which of the Deeps, for an heir who logs out below
      cave: caves.below(p) ? caves.netAt(this, p.x)?.id : undefined,
    };
  }

  /**
   * Re-anchor a persisted ledger's birth time to this sim's clock, and bring
   * the save up to date. Gear this version does not know goes to the House's
   * `lost` box when the House is given.
   */
  restoreHeirState(st, house = null) {
    if (!st) return null;
    const s = structuredClone(st);
    upgradeHeir(s, house, EQUIP_SLOTS);
    if (s.ledger) s.ledger.born = this.time + (s.ledger.born ?? 0);
    // a save from an older valley layout: keep the heir, wake them at the hearth
    if (s.wg !== WORLD_GEN) { delete s.x; delete s.z; }
    placeBelow(s, this.world.caves, house?.faction ?? null);
    // drop anything in the bag or gear slots that is not a real item (an older
    // server let a crafted message put a non-item there, and it broke the tick)
    if (s.bag) s.bag.items = realItems(s.bag.items);
    if (s.equip) {
      for (const k of Object.keys(s.equip)) if (!EQUIP_SLOTS.includes(k)) delete s.equip[k];
      for (const k of EQUIP_SLOTS) if (s.equip[k] && !isItem(s.equip[k])) s.equip[k] = null;
      // an heir always holds a weapon: spawnHeir hands them the plain one and keeps the rest
      if (!Object.values(s.equip).some(Boolean)) delete s.equip;
    }
    return s;
  }

  /**
   * An heir saved in an earlier season, whose player was away when it ended.
   * Online heirs retire at the season's end (renown, a place in the House's
   * line, the heirloom passed on); this gives an absent one the same, so
   * coming back after a season change never just loses them.
   * @param {any} house @param {any} st restored state (restoreHeirState)
   * @returns {any} the closed ledger, or null when there was nothing to retire
   */
  retireAbsentHeir(house, st) {
    if (!st || !st.ledger || typeof st.ledger !== 'object' || st.ledger.status !== 'alive') return null;
    const L = st.ledger;
    const level = Number.isFinite(st.level) ? st.level : L.level || 1;
    L.status = 'retired';
    L.died = this.time;
    L.level = level;
    L.peak = Math.max(L.peak || 0, level);
    L.epitaph = epitaph(L, this.time);
    const p = { house, name: L.heir || heirName(house.given, house.gen), level, equip: st.equip || {} };
    this.retireRecord(p, L);
    this.passHeirloom(p, 'retired');
    house.gen++;
    return L;
  }

  removePlayer(p) {
    this.leaveParty(p);
    this.ents.delete(p.id);
    this.players.delete(p);
  }

  /** Next heir of the line after a final death. */
  raiseHeir(p) {
    if (!p.dead) return p;
    const house = p.house;
    this.removePlayer(p);
    const np = this.spawnHeir(house, { human: p.human, bot: p.bot });
    np.brain = p.brain;
    np.autoOn = p.autoOn;
    np.gatherOn = p.gatherOn;
    if (p.human) this.emit({ e: 'newheir', to: p.id, id: np.id, name: np.name });
    talk.onNewHeir(this, p, np);
    return np;
  }

  breach(b, src) { obj.breach(this, b, src); }

  // ── queries ──────────────────────────────────────────────────────
  near(x, z, r) { return this.grid.query(x, z, r); }
  getEnt(id) {
    if (typeof id === 'string' && id[0] === 'b') return this.bastions[+id.slice(1)];
    return this.ents.get(id);
  }

  /** PvP is legal between factions, off warded ground (havens and hinterlands). */
  canPvp(a, b) {
    if (a.inst || b.inst) return false;
    return a.faction !== b.faction && !isWarded(a.x, a.z) && !isWarded(b.x, b.z);
  }

  /** Monster helpers for modules that should not import each other. */
  spawnMonster(sp, lvl, o) { return mon.spawnOne(this, sp, lvl, o); }
  despawnMonster(m) { mon.despawn(this, m); }

  partyOf(p) { return p.partyId ? this.parties.get(p.partyId) : null; }
  partyMembers(p) {
    const party = this.partyOf(p);
    if (!party) return [p];
    return party.members.map((id) => this.ents.get(id)).filter(Boolean);
  }

  // ── input & commands ─────────────────────────────────────────────
  /**
   * @param {any} p
   * @param {{mx?:number, mz?:number, to?:[number,number]|null, tgt?:any, cast?:number, key?:string, dodge?:boolean|number[], act?:boolean, fury?:any}} inp
   */
  setInput(p, inp) {
    if (!p || p.dead) return;
    const n = (v) => (typeof v === 'number' && Number.isFinite(v) ? Math.max(-1, Math.min(1, v)) : 0);
    // only a message that carries the stick moves it: a dodge, a cast or a tap
    // arrives on its own, and must not let go of the stick you are still holding
    if ('mx' in inp || 'mz' in inp) {
      p.input.mx = n(inp.mx);
      p.input.mz = n(inp.mz);
    }
    if (inp.act) p.lastAct = this.time;
    if (Array.isArray(inp.to) && inp.to.length === 2 && inp.to.every(Number.isFinite)) {
      p.moveTo = { x: inp.to[0], z: inp.to[1] };
      p.gatherId = null;
      p.lastAct = this.time;
    }
    if (inp.tgt !== undefined) {
      if (inp.tgt === null) { p.target = null; p.manual = false; }
      else {
        const e = this.getEnt(inp.tgt);
        if (e && e.t === 'node') { /* not reachable: nodes have own command */ }
        else if (e && combat.hostile(this, p, e)) { p.target = inp.tgt; p.manual = true; p.moveTo = null; }
      }
      p.lastAct = this.time;
    }
    if (typeof inp.cast === 'number') { combat.cast(this, p, inp.cast | 0); p.lastAct = this.time; }
    if (typeof inp.key === 'string') { combat.castKey(this, p, inp.key); p.lastAct = this.time; }
    if (inp.fury) { fury.unleash(this, p); p.lastAct = this.time; }
    // a dodge is `true` (the way you are moving) or [x, z]: the way a thumb flicked or the stick points
    if (inp.dodge) {
      const d = Array.isArray(inp.dodge) && inp.dodge.length === 2 ? [n(inp.dodge[0]), n(inp.dodge[1])] : null;
      combat.dodge(this, p, d && Math.hypot(d[0], d[1]) > 0.15 ? d : null);
      p.lastAct = this.time;
    }
  }

  /** Menu actions. Validated here; never trust the client. */
  command(p, cmd) {
    if (!p || !cmd || typeof cmd.c !== 'string') return { ok: false, msg: 'Bad command' };
    p.lastAct = this.time;
    if (p.dead && cmd.c !== 'raise') return { ok: false, msg: 'This heir is dead' };
    let res;
    switch (cmd.c) {
      case 'raise': return p.dead ? { ok: true, p: this.raiseHeir(p) } : { ok: false };
      case 'auto': p.autoOn = !!cmd.on; if (!p.autoOn && !p.manual) p.target = null; res = { ok: true }; break;
      case 'autogather': p.gatherOn = !!cmd.on; if (!p.gatherOn) { p.gatherId = null; p.gatherSeek = null; } res = { ok: true }; break;
      case 'gather': res = eco.startGather(this, p, cmd.id); break;
      case 'recall': res = this.startRecall(p); break;
      case 'travel': res = this.startTravel(p, cmd.id | 0); break;
      case 'rouse': res = lairs.rouse(this, p, cmd.id | 0); break;
      case 'delve': res = delves.enter(this, p, cmd.id | 0); break;
      case 'delve_exit': res = delves.leave(this, p); break;
      // rev10: light a fire stop or a brazier; the passes' and caves' own commands
      case 'fire': res = fires.light(this, p, cmd.id | 0); break;
      case 'area': res = specials.command(this, p, cmd); break;
      case 'qtake': res = quests.take(this, p, cmd.id | 0); break;
      case 'qdrop': res = quests.drop(this, p, cmd.id | 0); break;
      case 'qboard': if (quests.atBoard(p)) quests.refreshOffers(this, p); res = { ok: true }; break;
      case 'boon': res = eco.pickBoon(this, p, cmd.key); break;
      case 'affinity': res = this.chooseAffinity(p, String(cmd.key)); break;
      case 'equip': res = eco.equip(this, p, cmd.u); break;
      case 'unequip': res = eco.unequip(this, p, cmd.slot); break;
      case 'dye': p.dye = cleanDye(cmd.i); p.invDirty = true; res = { ok: true }; break;
      case 'use': res = eco.useDraught(this, p); break;
      case 'salvage': res = eco.salvage(this, p, cmd.u); break;
      case 'drop': res = eco.dropItem(this, p, cmd.u); break;
      case 'take': res = eco.takeCmd(this, p, cmd.id); break;
      case 'craft': res = eco.craft(this, p, cmd.id); break;
      case 'upgrade': res = eco.upgradeHome(this, p); break;
      case 'place': res = eco.placeDecor(this, p, cmd.k, cmd.cx | 0, cmd.cz | 0, +cmd.rot || 0); break;
      case 'turn': res = eco.rotateDecor(this, p, cmd.i | 0); break;
      case 'move': res = eco.moveDecor(this, p, cmd.i | 0, cmd.cx | 0, cmd.cz | 0); break;
      case 'unplace': res = eco.removeDecor(this, p, cmd.i | 0); break;
      case 'perk': res = eco.buyPerk(this, p, cmd.key); break;
      case 'well': res = well.draw(this, p); break;
      case 'rally': res = setRally(this, p, !!cmd.on); if (res.ok) p.invDirty = true; break;
      case 'invite': res = this.invite(p, cmd.id); break;
      case 'accept': res = this.acceptInvite(p); break;
      case 'decline': p.invite = null; res = { ok: true }; break;
      case 'leave': this.leaveParty(p); res = { ok: true, msg: 'You left the party' }; break;
      case 'loadout': res = combat.setLoadout(this, p, cmd.slot | 0, String(cmd.key)); break;
      default: res = { ok: false, msg: 'Unknown command' };
    }
    if (res && res.msg && !p.bot) this.toast(p, res.msg, res.ok ? 'info' : 'warn');
    return res;
  }

  /**
   * Choose the heir's calling (once they reach the level). Changing it later
   * is possible at home or camp, for gold: a new path is not walked lightly.
   */
  chooseAffinity(p, key) {
    const A = own(AFFINITIES, key);
    if (!A) return { ok: false, msg: 'No such calling' };
    if (A.faction !== p.faction) return { ok: false, msg: 'Not a path your kind walks' };
    if (p.level < AFFINITY_LVL) return { ok: false, msg: `Choose a calling at level ${AFFINITY_LVL}` };
    if (p.affinity === key) return { ok: true };
    if (p.affinity) {
      const cost = 60 + p.level * 6;
      if (!(p.rel === 0 || p.atCamp)) return { ok: false, msg: 'Change your calling at home or in camp' };
      if (p.house.stash.gold + p.bag.gold < cost) return { ok: false, msg: `It costs ${cost} gold to walk a new path` };
      const fromBag = Math.min(p.bag.gold, cost);
      p.bag.gold -= fromBag; p.house.stash.gold -= cost - fromBag;
      // the old path's boons fall away with it
      for (const k of Object.keys(p.boons)) if (eco.boonAffinity(k) && eco.boonAffinity(k) !== key) delete p.boons[k];
    }
    p.affinity = key;
    combat.recalc(this, p);
    p.invDirty = true;
    this.emit({ e: 'fx', k: 'affinity', id: p.id, x: p.x, z: p.z, aff: key, col: A.color });
    return { ok: true, msg: `You walk the path of the ${A.name}` };
  }

  /** A line of chat from a player. */
  chat(p, ch, text, hush = false) {
    if (!p) return { ok: false };
    p.lastAct = this.time;
    return chat.say(this, p, ch, text, hush);
  }

  startRecall(p) {
    if (p.rel === 0) return { ok: false, msg: 'You are already home' };
    if (this.time - p.lastHit < 3) return { ok: false, msg: 'Cannot recall while under attack' };
    p.recallT = 4;
    p.travelTo = null;
    p.moveTo = null;
    this.emit({ e: 'fx', k: 'recall', id: p.id, x: p.x, z: p.z });
    return { ok: true, msg: 'Recalling to the hearth…' };
  }

  /** The waystone (or hearth) the player is standing at, if any. */
  wayAt(p) {
    for (const w of this.world.ways) if (w.faction === p.faction && Math.abs(w.z - p.z) < 6 && dist(w, p) < (w.hearth ? 7 : 5)) return w;
    return null;
  }

  /** Fast travel between known waystones of your own country. */
  startTravel(p, id) {
    const to = this.world.ways[id];
    if (!to || to.faction !== p.faction) return { ok: false, msg: 'No such waystone' };
    if (!p.house.ways.includes(id)) return { ok: false, msg: 'Your House has not found that waystone yet' };
    const from = this.wayAt(p);
    if (!from) return { ok: false, msg: 'Stand at a waystone or your hearth to travel' };
    if (from.id === id) return { ok: false, msg: 'You are already here' };
    if (this.time - p.lastHit < 3) return { ok: false, msg: 'Not while you are under attack' };
    p.recallT = 2.5;
    p.travelTo = { x: to.x, z: to.z + (p.faction === 'witch' ? 2.5 : -2.5), name: to.name };
    p.moveTo = null;
    this.emit({ e: 'fx', k: 'recall', id: p.id, x: p.x, z: p.z });
    return { ok: true, msg: `Travelling to ${to.name}…` };
  }

  /** Landmarks and waystones: first sight is remembered on the ledger / House. */
  discover(p) {
    const L = p.ledger;
    const seen = (L.seen ||= []);
    for (const lm of this.world.landmarks) {
      if (Math.abs(lm.z - p.z) > 9 || Math.abs(lm.x - p.x) > 9 || seen.includes(lm.id)) continue;
      if (dist(lm, p) > 9) continue;
      seen.push(lm.id);
      L.found = seen.length;
      this.grantXp(p, xpToNext(Math.min(p.level, 24)) * 0.05);
      this.toast(p, `Discovered ${lm.name}`, 'good');
      this.emit({ e: 'discover', to: p.id, name: lm.name, x: lm.x, z: lm.z });
      quests.onVisit(this, p, lm);
      quests.onFound(this, p, lm);
    }
    const ways = p.house.ways;
    for (const w of this.world.ways) {
      if (w.faction !== p.faction || ways.includes(w.id) || Math.abs(w.z - p.z) > 6 || dist(w, p) > 6) continue;
      ways.push(w.id);
      p.invDirty = true;
      this.toast(p, `Waystone found: ${w.name}. Travel between waystones from the map.`, 'good');
      this.emit({ e: 'fx', k: 'waystone', x: w.x, z: w.z });
    }
  }

  // ── party ────────────────────────────────────────────────────────
  invite(p, id) {
    const o = this.ents.get(id);
    if (!o || o.t !== 'p' || o === p || o.dead) return { ok: false, msg: 'No one to invite' };
    if (o.faction !== p.faction) return { ok: false, msg: 'They are not of your kind' };
    if (o.partyId && o.partyId === p.partyId) return { ok: false, msg: 'Already in your party' };
    if (o.partyId) return { ok: false, msg: `${o.name} is already in a party` };
    let party = this.partyOf(p);
    if (party && party.members.length >= PARTY_MAX) return { ok: false, msg: 'Party is full' };
    if (!party) {
      party = { id: this.id(), leader: p.id, members: [p.id] };
      this.parties.set(party.id, party);
      p.partyId = party.id;
    }
    if (o.bot) {
      if (Math.abs(o.level - p.level) > 10 && this.rng.chance(0.6)) return { ok: false, msg: `${o.name} declines` };
      this.joinParty(o, party);
      return { ok: true, msg: `${o.name} joins your party` };
    }
    o.invite = { from: p.id, name: p.name, party: party.id, until: this.time + 30 };
    this.emit({ e: 'invite', to: o.id, from: p.name });
    return { ok: true, msg: `Invited ${o.name}` };
  }

  acceptInvite(p) {
    const inv = p.invite;
    p.invite = null;
    if (!inv || inv.until < this.time) return { ok: false, msg: 'The invite has lapsed' };
    const party = this.parties.get(inv.party);
    if (!party || party.members.length >= PARTY_MAX) return { ok: false, msg: 'That party is gone or full' };
    this.leaveParty(p);
    this.joinParty(p, party);
    return { ok: true, msg: 'You joined the party' };
  }

  joinParty(p, party) {
    p.partyId = party.id;
    if (!party.members.includes(p.id)) party.members.push(p.id);
    for (const m of this.partyMembers(p)) if (m !== p) this.toast(m, `${p.name} joined the party`);
  }

  leaveParty(p) {
    const party = this.partyOf(p);
    p.partyId = null;
    if (!party) return;
    party.members = party.members.filter((id) => id !== p.id);
    for (const m of party.members.map((id) => this.ents.get(id)).filter(Boolean)) this.toast(m, `${p.name} left the party`);
    if (party.members.length <= 1) {
      for (const id of party.members) { const m = this.ents.get(id); if (m) m.partyId = null; }
      this.parties.delete(party.id);
    } else if (party.leader === p.id) party.leader = party.members[0];
  }

  // ── the tick ─────────────────────────────────────────────────────
  step() {
    this.tickN++;
    this.time += DT;
    const g = this.grid;
    g.clear();
    // sleeping monsters are far from everyone, so nothing nearby needs to find them
    for (const p of this.players) if (!p.dead) g.add(p);
    for (const m of this.awake) if (!m.dead && !m.asleep) g.add(m);

    if (this.tickN % 5 === 0) for (const p of this.players) if (p.bot) { bots.think(this, p); if (!p.dead) chat.botChatter(this, p); }
    for (const p of this.players) this.tickPlayer(p);
    mon.tickWake(this);
    for (const m of this.awake) mon.think(this, m);
    lairs.tick(this);
    delves.tick(this);
    if (this.tickN % 2 === 0) mon.separate(this);
    combat.tickProjectiles(this);
    combat.tickZones(this);
    combat.tickTraps(this);
    eco.tickCaches(this);
    eco.tickNodes(this);
    mon.tickRespawns(this);
    revenants.tick(this);
    specials.tick(this);
    obj.tick(this);
    if (this.tickN % TICK_HZ === 0) tickCalendar(this);
    if (this.tickN % 20 === 0) daily.today(this);
  }

  tickPlayer(p) {
    if (p.dead) return;
    const t = this.time;
    p.atkCd -= DT; p.dodgeCd -= DT; p.iframes -= DT; p.rootT -= DT; p.draughtCd -= DT;
    if (p.beguileT > 0) p.beguileT -= DT;
    tickHeir(this, p);
    combat.tickAp(this, p);
    fury.tick(this, p);
    specials.tickPlayer(this, p);
    if (p.dead) return;
    for (let i = 0; i < 3; i++) p.cds[i] = Math.max(0, p.cds[i] - DT);
    for (const k in p.spare) if ((p.spare[k] -= DT) <= 0) delete p.spare[k];
    if (p.shieldT > 0) { p.shieldT -= DT; if (p.shieldT <= 0) p.shield = 0; }
    if (p.wounded > 0) { p.wounded -= DT; if (p.wounded <= 0) { combat.recalc(this, p); this.toast(p, 'Your wounds have healed'); } }
    if (p.invite && p.invite.until < t) p.invite = null;
    if (p.linger > 0) { p.linger -= DT; if (p.linger <= 0) this.lingerExpire(p); }
    combat.tickHot(this, p);
    combat.tickDots(this, p);
    if (p.dead) return;

    p.idle = p.human && t - p.lastAct > 90 && p.linger <= 0;
    if (p.pendingBoons > 0 && !p.boonOffer) eco.offerBoons(this, p);

    combat.autobattle(this, p);
    combat.tickAim(this, p);
    if (p.dead) return;
    this.movePlayer(p);
    combat.autoAttack(this, p);

    // zone transitions (below ground, the rules of the band above hold)
    const rel = this.relOf(p);
    if (rel !== p.rel) this.onZoneChange(p, p.rel, rel);
    // the ruling can change inside one zone (a pass's snowline, a cave mouth)
    else if ((this.tickN + p.id) % 10 === 0 && !p.bot) {
      const ruling = this.rulingOf(p);
      if (p.ruling && ruling !== p.ruling) this.emit({ e: 'zone', to: p.id, zone: p.zone, ruling });
      p.ruling = ruling;
    }
    // hinterland camps bank your bag and heal you like home
    if (this.tickN % 5 === p.id % 5) {
      const camp = p.rel === 1 ? this.world.camps.find((c) => c.faction === p.faction) : null;
      const at = !!camp && Math.abs(camp.z - p.z) < camp.r && dist(camp, p) < camp.r;
      if (at && !p.atCamp) { eco.bank(this, p, 'camp'); quests.refreshOffers(this, p); }
      if (at !== p.atCamp) p.invDirty = true;
      p.atCamp = at;
    }
    if (this.tickN % 10 === p.id % 10 && !p.inst) this.discover(p);

    // first sight of an enemy player (for "Never Saw Them Coming")
    if (this.tickN % 10 === p.id % 10 && p.ledger.firstSight == null && rel >= 1) {
      for (const e of this.near(p.x, p.z, SIGHT_RANGE)) {
        if (e.t === 'p' && e.faction !== p.faction && !e.dead) { p.ledger.firstSight = p.level; break; }
      }
    }

    eco.tickGather(this, p);
    eco.tickTake(this, p);
    if (p.recallT > 0) {
      p.recallT -= DT;
      if (p.recallT <= 0) {
        if (p.travelTo) this.arrive(p, p.travelTo);
        else this.toHearth(p, 'You arrive at the hearth');
      }
    }

    // regen
    const since = t - p.lastHit;
    if (since > 5 && p.hp < p.maxHp) {
      const rate = p.rel === 0 || p.atCamp ? 0.1 : 0.025;
      p.hp = Math.min(p.maxHp, p.hp + p.maxHp * rate * DT);
    }
    // drop stale aggression
    if (this.tickN % 20 === 0) {
      for (const k in p.aggressors) if (t - p.aggressors[k] > 12) delete p.aggressors[k];
      for (const k in p.dmgLog) if (t - p.dmgLog[k].t > 20) delete p.dmgLog[k];
      p.recentKills = p.recentKills.filter((x) => t - x < 60);
      p.recentPk = p.recentPk.filter((x) => t - x.t < 60);
      if (!p.bot) this.grudgeWatch(p);
    }
  }

  /** The heir of the House your House holds a grudge against, if one walks the valley now. */
  grudgeHeir(p) {
    const gid = p.house.grudge;
    if (gid == null) return null;
    const h = this.houses.get(gid);
    const o = h ? this.ents.get(h.heirId) : null;
    return o && o.t === 'p' && !o.dead && o.houseId === gid ? o : null;
  }

  /** Warn once in a while when the grudge's heir comes near. */
  grudgeWatch(p) {
    const o = this.grudgeHeir(p);
    if (!o || o.inst || p.inst || p.rel === 0) return;
    if (dist(o, p) > GRUDGE_NEAR || this.time < (p.grudgeToldAt || -99) + 90) return;
    p.grudgeToldAt = this.time;
    this.toast(p, `${o.name} of House ${o.house.name} is near. Their House took your last heir.`, 'warn');
  }

  movePlayer(p) {
    const ox = p.x, oz = p.z;
    if (p.dashT > 0) {
      p.dashT -= DT;
      p.x += p.dashVx * DT;
      p.z += p.dashVz * DT;
      this.clampPlayer(p, ox, oz);
      return;
    }
    if (p.rootT > 0 || p.recallT > 0) {
      if (p.recallT > 0 && Math.hypot(p.input.mx, p.input.mz) > 0.3) { p.recallT = 0; p.travelTo = null; this.toast(p, 'Recall interrupted', 'warn'); }
      return;
    }
    // trackers range ahead: quicker on the move while no one is fighting them
    const sp = p.speed * (p.affinity === 'tracker' && this.time - p.inCombat > 4 ? 1.12 : 1)
      * (p.broomUntil > this.time ? p.broomK || 1.9 : 1) * combat.slowK(this, p)
      // rev16 omen, Fair Winds
      * (omenIs(this, 'fairwinds') ? OMEN_K.wind : 1);
    // holding a Deadeye aim: you go nowhere unless you move yourself (which spoils it)
    if (p.aimShot) { p.moveTo = null; p.approach = null; }
    const mag = Math.hypot(p.input.mx, p.input.mz);
    let dx = 0, dz = 0, moving = false;
    if (mag > 0.15) {
      const s = Math.min(1, mag);
      dx = (p.input.mx / mag) * s; dz = (p.input.mz / mag) * s;
      p.moveTo = null; p.gatherId = null; p.manualT = this.time;
      moving = true;
    } else if (p.moveTo) {
      const vx = p.moveTo.x - p.x, vz = p.moveTo.z - p.z, d = Math.hypot(vx, vz);
      if (d < 0.35) p.moveTo = null;
      else {
        const w = p.inst ? delves.steer(this, p, p.moveTo.x, p.moveTo.z) : caves.below(p) ? caves.steer(this, p, p.moveTo.x, p.moveTo.z) : null;
        const sx = w ? w.x - p.x : vx, sz = w ? w.z - p.z : vz, sd = Math.hypot(sx, sz) || 1;
        dx = sx / sd; dz = sz / sd; moving = true; p.manualT = this.time;
      }
    } else if (p.approach) {
      const vx = p.approach.x - p.x, vz = p.approach.z - p.z, d = Math.hypot(vx, vz);
      if (d > p.approach.stop) {
        const w = p.inst ? delves.steer(this, p, p.approach.x, p.approach.z) : caves.below(p) ? caves.steer(this, p, p.approach.x, p.approach.z) : null;
        const sx = w ? w.x - p.x : vx, sz = w ? w.z - p.z : vz, sd = Math.hypot(sx, sz) || 1;
        dx = sx / sd; dz = sz / sd; moving = true;
      }
    }
    if (moving) {
      // a broom flies over the stream
      const w = p.broomUntil > this.time ? 1 : this.wade(p);
      p.wading = w < 0.99;
      p.x += dx * sp * w * DT;
      p.z += dz * sp * w * DT;
      this.clampPlayer(p, ox, oz);
    }
    // eyes on the fight while there is one, else on where you are going
    const foe = combat.facing(this, p);
    if (foe) p.rot = Math.atan2(foe.x - p.x, foe.z - p.z);
    else if (moving) p.rot = Math.atan2(dx, dz);
    p.moving = moving;
  }

  /** Is (x, z) inside the other faction's Hinterland? */
  inEnemyHinterland(p, x, z) {
    for (const H of HINTERLANDS) {
      if (H.faction === p.faction || z < H.z0 - 0.5 || z > H.z1 + 0.5) continue;
      const wx = wardX(H, z);
      if (H.side < 0 ? x < wx : x > wx) return true;
    }
    return false;
  }

  /** Keep a player inside the valley walls and out of enemy wards. */
  clampPlayer(p, ox = p.x, oz = p.z) {
    if (p.inst) { delves.clamp(this, p, ox, oz); return; }
    if (caves.below(p)) { caves.clamp(this, p, ox, oz); return; }
    const lim = VALLEY.half - 2;
    // Enemy havens are warded: you cannot walk in.
    if (p.faction === 'witch') p.z = Math.max(-lim, Math.min(VALLEY.havenEdge - 0.5, p.z));
    else p.z = Math.max(-VALLEY.havenEdge + 0.5, Math.min(lim, p.z));
    // the valley and its flanks hold you between their walls; a pass trail
    // holds you on the trail (slide along its edge, as along a wall)
    const onTrail = (x, z) => { const P = passAt(x, z); return !!P && P.d <= -0.6; };
    if (!onTrail(p.x, p.z)) {
      const P0 = passAt(ox, oz);
      if (outsideWide(p.x, p.z) > -0.6 && P0 && P0.d <= 0.5) {
        if (onTrail(p.x, oz)) p.z = oz;
        else if (onTrail(ox, p.z)) p.x = ox;
        else { p.x = ox; p.z = oz; }
      } else {
        const [l, r] = edgesWide(p.z);
        p.x = Math.max(l + 0.6, Math.min(r - 0.6, p.x));
      }
    }
    // So are enemy hinterlands: slide along the ward line instead of crossing it.
    if (this.inEnemyHinterland(p, p.x, p.z)) {
      if (!this.inEnemyHinterland(p, p.x, oz)) p.z = oz;
      else if (!this.inEnemyHinterland(p, ox, p.z)) p.x = ox;
      else { p.x = ox; p.z = oz; }
    }
    for (const b of this.bastions) {
      const dx = p.x - b.x, dz = p.z - b.z, d = Math.hypot(dx, dz);
      if (d < b.r && d > 0.001) { p.x = b.x + (dx / d) * b.r; p.z = b.z + (dz / d) * b.r; }
    }
    this.unblock(p, ox, oz);
  }

  /** Slide anything out of (and around) the rock outcrops and spires it walked into. */
  unblock(e, ox = e.x, oz = e.z) {
    if (e.inst) { delves.clamp(this, e, ox, oz); return; }
    if (caves.below(e)) { caves.clamp(this, e, ox, oz); return; }
    const out = this.world.pushOut(e.x, e.z, (e.r || 0.5) * 0.8, e.x - ox, e.z - oz);
    if (out) { e.x = out[0]; e.z = out[1]; }
  }

  /**
   * Movement factor for wading: rivers and marsh pools slow everyone (deep
   * water most), except on a bridge. Sampled a few times a second per entity.
   */
  wade(e) {
    if (e.inst) return 1;
    if ((this.tickN + e.id) % 4 === 0 || e.wadeK == null) {
      // rev10: below ground the black water of the flooded Deeps (shared/sim/caves.js)
      const d = caves.below(e) ? caves.wetAt(this, e) : this.world.waterAt(e.x, e.z);
      let k = 1;
      if (d > 0.02 && !this.onBridge(e.x, e.z)) k = 1 - 0.2 - 0.35 * d;
      e.wadeK = k;
    }
    return e.wadeK;
  }

  onBridge(x, z) {
    for (const b of this.world.bridges) if (Math.abs(z - b.z) < b.len / 2 + 0.5 && Math.abs(x - b.x) < 2.4) return true;
    return Math.abs(z) > VALLEY.havenEdge && onBeckBridge(x, z);
  }

  /** Where the rules come from: the delve's mouth while below, else your feet. */
  effZ(p) {
    if (!p.inst) return p.z;
    const inst = this.instances.get(p.inst);
    return inst ? inst.ez : p.z;
  }
  relOf(p) { return relZone(p.faction, this.effZ(p)); }
  /** How a death here would be ruled (rev10: passes and caves add to the bands). */
  rulingOf(p) { return deathRulingAt(p.faction, p.inst ? 0 : p.x, this.effZ(p)); }

  onZoneChange(p, from, to) {
    p.rel = to;
    p.zone = zoneAt(this.effZ(p));
    if (!p.bot) {
      const z = ZONES[p.zone];
      const ruling = this.rulingOf(p);
      p.ruling = ruling;
      this.emit({ e: 'zone', to: p.id, zone: p.zone, ruling });
      void z;
    }
    if (to === 0) { eco.bank(this, p); quests.refreshOffers(this, p); talk.onComeHome(this, p); }
    else if (from === 0) talk.onLeaveHome(this, p);
    void from;
  }

  toHearth(p, msg) {
    const town = this.world.towns[p.faction];
    this.arrive(p, { x: town.hearth.x + this.rng.range(-2.5, 2.5), z: town.hearth.z + this.rng.range(-2.5, 2.5) }, msg);
  }

  /** Teleport arrival (recall, waystone travel, being knocked out). */
  arrive(p, to, msg) {
    // every teleport lands in the valley: leaving a delve is just arriving
    if (p.inst) { p.inst = null; p.instFrom = null; p.invDirty = true; }
    // wake the monsters where they land straight away
    this.wake = null;
    p.x = to.x;
    p.z = to.z;
    if (msg === undefined && to.name) msg = `You arrive at ${to.name}`;
    p.moveTo = null; p.target = null; p.manual = false; p.recallT = 0; p.approach = null; p.travelTo = null;
    p.dashT = 0;
    const rel = this.relOf(p);
    if (rel !== p.rel) this.onZoneChange(p, p.rel, rel);
    this.emit({ e: 'fx', k: 'arrive', id: p.id, x: p.x, z: p.z });
    if (msg) this.toast(p, msg);
  }

  /** Disconnect handling: linger protected for a short window, then pulled home. */
  setLinger(p, secs) {
    if (p.dead) return;
    if (p.rel === 0) { p.linger = 0.01; return; }
    p.linger = secs;
  }
  lingerExpire(p) {
    if (p.dead) return;
    if (p.rel !== 0) this.toHearth(p, null);
    p.gone = true; // server removes after persisting
  }

  // ── xp / levels ──────────────────────────────────────────────────
  /** Shard XP multiplier; defaults to season-length scaling, clamped to [0.1, 1]. */
  xpRate() {
    const c = this.seasonCfg;
    // on the calendar a season is 1 to 3 days; pace it like a 2-day one (the 0.1 floor, as 12 h seasons were)
    const len = c.calendar ? (2 * this.calendarCfg.dayMs) / 1000 : c.length;
    return c.xpRate > 0 ? c.xpRate : Math.min(1, Math.max(0.1, (45 * 60) / len));
  }

  grantXp(p, amt) {
    if (p.dead || amt <= 0) return;
    if (p.level >= LEVEL_CAP) { p.house.renown += amt / 400; return; }
    p.xp += amt * this.xpRate();
    while (p.level < LEVEL_CAP && p.xp >= xpToNext(p.level)) {
      p.xp -= xpToNext(p.level);
      p.level++;
      p.ledger.level = p.level;
      p.ledger.peak = Math.max(p.ledger.peak, p.level);
      p.pendingBoons++;
      if (p.level === AFFINITY_LVL && !p.affinity) {
        if (p.bot) p.affinity = this.rng.pick(affinityKeys(p.faction));
        else this.emit({ e: 'affinity', to: p.id });
      }
      combat.recalc(this, p);
      p.hp = Math.min(p.maxHp, p.hp + p.maxHp * 0.3);
      this.emit({ e: 'fx', k: 'levelup', id: p.id, x: p.x, z: p.z });
    }
    if (p.level >= LEVEL_CAP) p.xp = 0;
    if (p.pendingBoons && !p.bot) quests.onLevel(this, p);
  }

  // ── death ────────────────────────────────────────────────────────
  /** @param {any} victim @param {any} killer entity (player, monster) or null */
  kill(victim, killer) {
    if (victim.dead) return;
    if (victim.t === 'm') return mon.onDeath(this, victim, killer);
    if (victim.t !== 'p') return;

    if (victim.boons.second_wind && !victim.swUsed) {
      victim.swUsed = true;
      victim.hp = victim.maxHp * 0.3;
      victim.iframes = 1;
      this.emit({ e: 'fx', k: 'secondwind', id: victim.id, x: victim.x, z: victim.z });
      this.toast(victim, 'Second Wind! You refuse to fall.', 'good');
      return;
    }
    combat.onKill(this, victim, killer?.t === 'p' ? killer : null);
    victim.veilUntil = 0; victim.ambushUntil = 0; victim.broomUntil = 0; victim.aimShot = null;
    victim.oathUntil = 0; victim.weakUntil = 0; victim.slowUntil = 0; victim.waystep = null;
    clearArts(victim);

    const ruling = this.rulingOf(victim);
    const t = this.time;
    // everyone who bloodied the victim recently shares the credit
    const contrib = Object.entries(victim.dmgLog)
      .filter(([, v]) => t - v.t < 15)
      .map(([id, v]) => ({ p: this.ents.get(+id), amt: v.amt }))
      .filter((c) => c.p && c.p.t === 'p' && c.p.faction !== victim.faction);
    const total = contrib.reduce((s, c) => s + c.amt, 0) || 1;
    const killerP = killer?.t === 'p' ? killer : contrib.sort((a, b) => b.amt - a.amt)[0]?.p || null;
    const killerInfo = killerP
      ? { kind: 'player', name: killerP.name, level: killerP.level, house: killerP.house.name, houseId: killerP.houseId }
      : killer?.t === 'm'
        ? { kind: 'monster', name: killer.rname || MONSTERS[killer.type].name, level: killer.level, type: killer.type }
        : killer?.t === 'b'
          ? { kind: 'ward', name: killer.name, level: killer.level }
          : null;

    victim.dmgLog = {};
    victim.aggressors = {};
    victim.target = null;
    victim.hot = null; victim.dots = [];

    if (ruling === 'safe') {
      victim.hp = victim.maxHp * 0.5;
      this.toHearth(victim, 'Knocked out. You wake at the hearth, nothing lost.');
      return;
    }

    // PvP credit (fallen or slain both count as a win for the attacker)
    if (killerP) {
      const valor = valorFor(killerP.level, victim.level);
      for (const c of contrib) {
        const share = c.amt / total;
        c.p.ledger.valor += valor * share;
      }
      killerP.ledger.pk++;
      // a grudge settled: the House that took your last heir pays for it
      if (killerP.house.grudge === victim.houseId) {
        killerP.house.grudge = null;
        killerP.house.renown += 5;
        killerP.ledger.grudges = (killerP.ledger.grudges || 0) + 1;
        killerP.invDirty = true;
        this.feedLine(`${killerP.name} settled House ${killerP.house.name}’s grudge with House ${victim.house.name}`, 'pvp');
        this.toast(killerP, `Grudge settled with House ${victim.house.name}. +5 renown`, 'good');
      }
      markKill(killerP.equip.weapon, killerP.name, ruling === 'slain' ? `slew ${victim.name} of House ${victim.house.name}` : null);
      quests.onPk(this, killerP, victim);
      daily.onPk(this, killerP, victim);
      killerP.recentPk.push({ t, name: victim.name, level: victim.level });
      killerP.recentKills.push(t);
      const gap = victim.level - killerP.level;
      if (!killerP.ledger.bestKill || gap > killerP.ledger.bestKill.gap) killerP.ledger.bestKill = { name: victim.name, level: victim.level, gap };
      this.season.score[killerP.faction] += Math.round(10 * valor);
      if (killerP.boons.bloodlust) combat.heal(this, killerP, killerP.maxHp * 0.1 * killerP.boons.bloodlust);
      this.emit({ e: 'fx', k: 'pk', id: killerP.id, x: killerP.x, z: killerP.z });
    }

    const inst = victim.inst ? this.instances.get(victim.inst) : null;
    const where = inst ? `the ${inst.name}` : ZONES[zoneAt(victim.z)].name;
    eco.dropCache(this, victim, ruling === 'slain');

    if (ruling === 'fallen') {
      victim.ledger.falls++;
      victim.wounded = 60;
      combat.recalc(this, victim);
      victim.hp = victim.maxHp * 0.6;
      if (killerP) this.feedLine(`${killerP.name} knocked ${victim.name} down in ${where}`, 'pvp');
      this.toast(victim, 'You have fallen. Your bag lies where you fell. Wounded for a minute.', 'warn');
      // up a pass you wake at the Bothy, below at your home mouth; else the hearth
      const wake = specials.wakeAt(this, victim);
      if (wake) this.arrive(victim, { x: wake.x, z: wake.z }, null);
      else this.toHearth(victim, null);
      return;
    }

    // slain: the heir's chapter closes
    victim.dead = true;
    victim.hp = 0;
    victim.raiseAt = t + 4;
    const L = victim.ledger;
    L.status = 'slain';
    L.died = t;
    L.level = victim.level;
    L.zone = zoneAt(this.effZ(victim));
    if (inst) L.delve = inst.name;
    L.killer = killerInfo;
    L.pile = victim.recentKills.filter((x) => t - x < 60).length;
    L.lastStand = victim.recentPk.filter((x) => t - x.t < 45).map((x) => ({ name: x.name, level: x.level }));
    L.cause = killerInfo ? (killerInfo.kind === 'player' ? 'pvp' : 'monster') : 'unknown';
    L.epitaph = epitaph(L, t);
    this.retireRecord(victim, L);

    const house = victim.house;
    this.passHeirloom(victim, 'slain');
    if (killerInfo?.kind === 'player') house.grudge = killerInfo.houseId;
    house.gen++;
    this.leaveParty(victim);

    const by = killerP ? `was slain by ${killerP.name} (lvl ${killerP.level})` : killerInfo ? `fell to ${killerInfo.kind === 'ward' ? 'the ' + killerInfo.name : killerInfo.name.startsWith('The ') ? killerInfo.name : 'a ' + killerInfo.name}` : 'was lost to the valley';
    this.feedLine(`${victim.name} (lvl ${victim.level}) ${by}`, killerP ? 'pvp' : 'death');
    this.emit({ e: 'fx', k: 'death', id: victim.id, x: victim.x, z: victim.z });
    revenants.onSlain(this, victim);
    this.emit({ e: 'epitaph', to: victim.id, record: L, next: heirName(house.given, house.gen) });
  }

  /**
   * With the Heirloom perk, the heir's weapon (and armor at rank 2) passes to
   * the next of the line. The first carrier names it; every carrier is kept.
   */
  passHeirloom(p, fate) {
    const house = p.house;
    if (!house.perks.heirloom) return;
    const keep = { weapon: p.equip.weapon };
    if (house.perks.heirloom >= 2) keep.armor = p.equip.armor;
    for (const it of Object.values(keep)) {
      if (!it) continue;
      it.il = Math.max(1, it.il - 2);
      it.hl = (it.hl || 0) + 1;
      it.hn ||= heirloomName(p.name, ITEMS[it.k].name);
      (it.hh ||= []).push({ n: p.name, f: fate, l: p.level, k: it.ck || 0 });
      it.ck = 0;
      if (it.hh.length > 12) it.hh.shift();
    }
    house.heirloom = keep;
  }

  /** Close an heir's ledger and hand renown to the House. */
  retireRecord(p, L) {
    const house = p.house;
    const renown = renownFor(L);
    house.renown += renown;
    L.renown = renown;
    const rec = structuredClone(L);
    // the calling the heir walked, so roster cards can show it (older records have none)
    rec.affinity = p.affinity || null;
    this.memorial.push(rec);
    if (this.memorial.length > 300) this.memorial.shift();
    house.heirs.push({ heir: rec.heir, gen: rec.gen, season: rec.season, level: rec.peak, status: rec.status, epitaph: rec.epitaph, pk: rec.pk, renown, aff: rec.affinity });
    if (house.heirs.length > 60) house.heirs.shift();
    this.emit({ e: 'memorial', all: true, record: rec });
  }

  /** All records of the current season, finished and living. */
  seasonRecords() {
    const live = [...this.players].filter((p) => !p.dead).map((p) => p.ledger);
    return [...this.memorial.filter((r) => r.season === this.season.n), ...live.filter((l) => l.season === this.season.n)];
  }

  honors() { return computeHonors(this.seasonRecords()); }

  /** Whether an event should be delivered to a given player. */
  visibleTo(ev, p) {
    if (ev.to !== undefined) return ev.to === p.id;
    if (ev.only && ev.only !== p.faction) return false;
    if (ev.all) return true;
    if (ev.x === undefined) return true;
    return Math.abs(ev.x - p.x) < INTEREST_RADIUS && Math.abs(ev.z - p.z) < INTEREST_RADIUS;
  }
}

export { TICK_HZ, FACTION_INFO, enemyOf, BAG_SLOTS };
