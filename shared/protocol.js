// @ts-check
// Wire protocol shared by the local (in-browser) and WebSocket transports.
// buildSnapshot says what a client may know, whole, every time. The local
// transport hands that straight to the client; the shard sends only what
// changed, packed (shared/wire.js), and the client puts the whole together.
// Sign-in, commands and their replies are JSON text.
import { INTEREST_RADIUS, SIGHT_RANGE, GRUDGE_NEAR } from './constants.js';
import { xpToNext, DODGE, apCost, AFFINITY_LVL } from './data/progression.js';
import { loadoutOf, spareAbilities, facing } from './sim/combat.js';
import { heirName } from './sim/lineage.js';
import { nearby as lairsNear, lairAt } from './sim/lairs.js';
import { list as delveList, mine as delveMine, delveAt } from './sim/delves.js';
import { standingFor } from './sim/standings.js';
import { dailyLine, dailyView, ribbonsOf } from './sim/daily.js';
import { risenList } from './sim/revenants.js';
import { wellView } from './sim/well.js';
import { calendarWire } from './sim/calendar.js';
import { dyeOf } from './data/looks.js';
import { seasonLeft } from './sim/objectives.js';
import { rallyView } from './sim/raids.js';
import { furyView } from './sim/fury.js';
import { view as areaView } from './sim/specials.js';
import { artsView } from './sim/arts.js';
import { mayTake } from './sim/economy.js';

/** Bumped when the wire shapes change: 2 = the pill valley, lairs, errands, waystones; 3 = ability loadouts; 4 = the big valley, delves, AP, affinities, chat; 5 = hunter callings, player names; 6 = the quick button and auto-gather; 7 = passwords and device keys; 8 = the long road abilities and relic pages; 9 = rev9; 10 = rev10's passes and caves (me.fi, me.lg, me.ch, me.gu, me.cv, me.dk, F.LIT); 11 = snapshots, homes, long answers and the stick are packed bytes (wire.js); 12 = rev18's abilities and calling specials (new ability keys, zones and creatures, me.ir, me.qk, me.lc, me.bk, me.se, me.st, F.ASLEEP). */
export const PROTOCOL = 12;

/** Client → server message types. */
export const C = { HELLO: 'hello', INPUT: 'in', CMD: 'cmd', QUERY: 'q', PING: 'ping', CHAT: 'chat', SIGNOUT: 'signout', PASSWD: 'passwd' };
/** Server → client message types. */
export const S = { WELCOME: 'welcome', SNAP: 'snap', TOWN: 'town', REPLY: 'reply', ERROR: 'err', PONG: 'pong', AUTH: 'auth' };

export const F = {
  MOVING: 1, ROOTED: 4, SHIELD: 8, DEAD: 16, DASH: 32, GATHER: 64, RECALL: 128,
  PARTY: 256, TARGETED: 512, ENRAGED: 1024, WINDUP: 2048, LINGER: 4096, WOUNDED: 8192, MARKED: 16384,
  ALLY: 32768, MINE: 65536, BEGUILED: 131072, EMPOWERED: 262144, WADING: 524288,
  VEILED: 1048576, BROOM: 2097152, OATH: 4194304, AIMING: 8388608, FURY: 16777216,
  // rev10: carrying a lit lantern below ground (the caves)
  LIT: 33554432,
  // rev18: sung to sleep (Lullaby), and running from the Evil Eye
  ASLEEP: 67108864, AFRAID: 134217728,
  // rev26: flown off as crows or smoke by a Crow Step or Smoke Step (the body is not there)
  FORM: 268435456,
};

const r1 = (v) => Math.round(v * 10) / 10;
const r2 = (v) => Math.round(v * 100) / 100;

function flagsOf(e, viewer, now) {
  let f = 0;
  if (e.moving) f |= F.MOVING;
  if (e.rootT > 0) f |= F.ROOTED;
  if (e.shield > 0) f |= F.SHIELD;
  if (e.dead) f |= F.DEAD;
  if (e.dashT > 0) f |= F.DASH;
  if (e.gatherT > 0) f |= F.GATHER;
  if (e.recallT > 0) f |= F.RECALL;
  if (e.partyId && e.partyId === viewer.partyId) f |= F.PARTY;
  if (viewer.target === e.id) f |= F.TARGETED;
  if (e.enraged) f |= F.ENRAGED;
  if (e.wind > 0) f |= F.WINDUP;
  if (e.linger > 0) f |= F.LINGER;
  if (e.wounded > 0) f |= F.WOUNDED;
  if (e.markUntil > now) f |= F.MARKED;
  // a Wither or a Bounty Brand shows as a mark to the one who laid it and their side
  if ((e.witherUntil > now || e.brandUntil > now) && viewer.faction !== e.faction) f |= F.MARKED;
  if (e.veilUntil > now) f |= F.VEILED;
  if (e.broomUntil > now) f |= F.BROOM;
  if (e.oathUntil > now) f |= F.OATH;
  if (e.formUntil > now) f |= F.FORM;
  if (e.aimShot) f |= F.AIMING;
  if (e.ally) { f |= F.ALLY; if (e.ally.ownerId === viewer.id) f |= F.MINE; }
  if (e.lit) f |= F.LIT;
  if (e.beguileT > 0 || e.beguiled > now) f |= F.BEGUILED;
  if (e.empowerUntil > now) f |= F.EMPOWERED;
  if (e.wading) f |= F.WADING;
  if (e.furyUntil > now) f |= F.FURY;
  if (e.sleepUntil > now) f |= F.ASLEEP;
  if (e.fearUntil > now) f |= F.AFRAID;
  return f;
}

/**
 * Per-session replication state: which entity metadata the client already
 * has, so names and houses are sent once.
 */
export function newSession() {
  return { known: new Set(), lastInv: -1, snapN: 0, dvVer: -1, dySig: '' };
}

/**
 * Build one snapshot for a player.
 * @param {import('./sim/sim.js').Sim} sim
 */
export function buildSnapshot(sim, p, session, events) {
  session.snapN++;
  const ents = [];
  const meta = {};
  const R = INTEREST_RADIUS;
  // the spatial grid already knows who is near (players and waking monsters);
  // the short-lived things have small sets of their own
  const cand = sim.grid.box(p.x, p.z, R + 4);
  if (p.dead) cand.push(p);
  for (const set of [sim.projs, sim.traps, sim.caches, sim.zones]) for (const e of set) cand.push(e);
  const seen = new Set();
  for (const e of cand) {
    if (seen.has(e) || !sim.ents.has(e.id)) continue;
    seen.add(e);
    if (Math.abs(e.x - p.x) > R || Math.abs(e.z - p.z) > R) continue;
    if (e.t === 'p') {
      if (e.dead && e !== p) continue;
      // the other side cannot see you under the veil unless they are on top of you
      if (e.faction !== p.faction && e.veilUntil > sim.time && Math.hypot(e.x - p.x, e.z - p.z) > 2) continue;
      ents.push([e.id, 'p', r2(e.x), r2(e.z), r2(e.rot), Math.round((e.hp / e.maxHp) * 100), flagsOf(e, p, sim.time), e.level, e.faction, e.equip.weapon ? e.equip.weapon.k : '', gearLook(e)]);
      if (!session.known.has(e.id)) {
        session.known.add(e.id);
        meta[e.id] = { n: e.name, h: e.house.name, f: e.faction, bot: e.bot, lk: e.house.look ?? 0 };
      }
    } else if (e.t === 'm') {
      ents.push([e.id, 'm', r2(e.x), r2(e.z), r2(e.rot), Math.round((e.hp / e.maxHp) * 100), flagsOf(e, p, sim.time), e.level, e.type, e.ally ? e.ally.faction : '']);
      // a revenant carries the name of the heir it was (older clients just ignore it)
      if (e.rname && !session.known.has(e.id)) {
        session.known.add(e.id);
        meta[e.id] = { n: e.rname, h: e.rhouse };
      }
    } else if (e.t === 'proj') {
      ents.push([e.id, 'j', r2(e.x), r2(e.z), 0, 0, 0, 0, e.kind]);
    } else if (e.t === 'trap') {
      // enemy traps are hidden, unless a Flare or a familiar found them
      if (e.faction !== p.faction && !(e.shownTo === p.faction && e.shownUntil > sim.time)) continue;
      ents.push([e.id, 't', r2(e.x), r2(e.z), 0, 0, e.arm > 0 ? 0 : 1, 0, '']);
    } else if (e.t === 'zone') {
      ents.push([e.id, 'z', r2(e.x), r2(e.z), 0, r1(e.r), 0, 0, e.k]);
    } else if (e.t === 'cache') {
      // the pile's kind (0 a fallen heir's cache, 1 a kill's loot, 2 dropped gear), and 1 if you may take it now
      ents.push([e.id, 'c', r2(e.x), r2(e.z), 0, e.kind || 0, mayTake(sim, p, e) ? 1 : 0, 0, e.from]);
    }
  }

  const s = sim.season;
  const ab = loadoutOf(p);
  const party = sim.partyMembers(p)
    .filter((m) => m !== p)
    .map((m) => ({ id: m.id, n: m.name, hp: Math.round(m.hp), mh: m.maxHp, l: m.level, x: r1(m.x), z: r1(m.z), dead: m.dead, h: m.house?.name, ...rosterOf(sim, m) }));

  const snap = {
    t: S.SNAP,
    tick: sim.tickN,
    time: r2(sim.time),
    you: p.id,
    me: {
      hp: Math.max(0, Math.round(p.hp)), mh: p.maxHp, sh: Math.round(p.shield), l: p.level, xp: Math.round(p.xp), need: xpToNext(p.level),
      cds: p.cds.map(r1), cdm: ab.map((a) => r1(a.cd / (1 + 0.12 * (p.boons.focus || 0)))), ab: ab.map((a) => a.key),
      ap: Math.floor(p.ap), mx: p.maxAp, apc: ab.map(apCost), aff: p.affinity || null, affOffer: !p.affinity && p.level >= AFFINITY_LVL && !p.bot,
      sp: spareAbilities(p).map((a) => [a.key, r1(p.spare[a.key] || 0), r1(a.cd / (1 + 0.12 * (p.boons.focus || 0))), apCost(a)]),
      ag: p.gatherOn,
      bg: r1(Math.max(0, p.beguileT || 0)), vl: r1(Math.max(0, (p.veilUntil || 0) - sim.time)), aim: p.aimShot ? r1(Math.max(0, p.aimShot.at - sim.time)) : 0,
      ws: p.waystep && p.waystep.until > sim.time ? r1(p.waystep.until - sim.time) : 0, oa: r1(Math.max(0, (p.oathUntil || 0) - sim.time)), emp: r1(Math.max(0, (p.empowerUntil || 0) - sim.time)), mn: r1(Math.max(0, (p.mantleUntil || 0) - sim.time)),
      // rev18: Cold Iron (seconds, blows left), Quickdraw, Leechcraft, Bell Book and Candle, Sin-Eater, a standard close by
      ...artsView(sim, p), wd: !!p.wading,
      dg: r1(Math.max(0, p.dodgeCd)), dgm: r1(p.dodgeMax || DODGE.cd), auto: p.autoOn, tgt: p.target, fc: facing(sim, p) ? 1 : 0, gat: r2(p.gatherT), gtd: r2(p.gatherDur || 1.4), rec: r1(p.recallT),
      rel: p.rel, zone: p.zone, dr: p.bag.draughts, drc: r1(Math.max(0, p.draughtCd)), pb: p.pendingBoons, bo: p.boonOffer,
      wnd: Math.round(Math.max(0, p.wounded)), idle: p.idle, dead: p.dead, inv: p.invite ? { n: p.invite.name } : null,
      party: !!p.partyId, lead: p.partyId ? sim.parties.get(p.partyId)?.leader === p.id : false,
      x: r2(p.x), z: r2(p.z), gold: p.bag.gold, ic: p.iframes > 0,
      camp: !!p.atCamp, way: p.inst ? -1 : sim.wayAt(p)?.id ?? -1, lair: p.inst ? -1 : lairAt(sim, p.x, p.z)?.id ?? -1, tr: !!p.travelTo,
      dl: delveMine(sim, p), dv: delveAt(sim, p)?.id ?? -1,
      ...furyView(sim, p),
      // rev10: fires, the pass's cold, the caves' dark (shared/sim/specials.js)
      ...areaView(sim, p),
    },
    ents,
    meta,
    party,
    obj: {
      sh: sim.shrines.map((x) => [Math.round(x.prog), x.owner, x.present.witch, x.present.hunter]),
      bs: sim.bastions.map((b) => [Math.round((b.hp / b.maxHp) * 100), b.vuln, b.ruined]),
      lr: lairsNear(sim, p),
      se: { n: s.n, name: s.name, left: seasonLeft(sim), cm: sim.seasonCfg.calendar ? 1 : 0, raid: s.raid, rl: s.raid ? Math.round(s.raidEnd - sim.time) : Math.round(s.nextRaid - sim.time), sc: s.score,
        // where you stand: [mode, score, place, of, ahead, aheadScore, behind, behindScore]
        st: standingFor(sim, p),
        // the valley's year (calendar.js): [year, key, day, days, freeze, secondsLeft, nextKey]
        cal: calendarWire(sim.calendar),
        // Raid Night at set times: seconds to the next two, and how long one lasts
        ...(sim.seasonCfg.raidAt ? { rn: [Math.round(s.nextRaid - sim.time), Math.round((s.after ?? s.nextRaid) - sim.time)], rlen: sim.seasonCfg.raidLength } : {}) },
    },
    nodes: Array.from(sim.nodesDown, (n) => n.id),
    ev: events,
  };
  // open delves: only when the list changed since this client last heard it
  if (session.dvVer !== sim.delveVer) { session.dvVer = sim.delveVer; snap.dvs = delveList(sim); }
  // today's events and your place in each: only when that changed (and now and then, for the countdown)
  if (session.snapN % 2 === 0) {
    const dy = dailyLine(sim, p);
    const sig = JSON.stringify(dy.ev);
    if (sig !== session.dySig || session.snapN % 100 === 0) { session.dySig = sig; snap.dy = dy; }
  }
  if (p.invDirty || session.snapN % 20 === 1) {
    p.invDirty = false;
    snap.inv = invData(sim, p);
  }
  return snap;
}

/**
 * What an heir's gear looks like to others: [hat, boots, robe dye, trinket,
 * trinket item level]. Keys are '' for an empty slot.
 * @returns {[string, string, number, string, number]}
 */
export function gearLook(p) {
  const q = p.equip || {};
  return [q.hat ? q.hat.k : '', q.boots ? q.boots.k : '', dyeOf(p.faction, p.dye, q.armor?.k), q.trinket ? q.trinket.k : '', q.trinket ? q.trinket.il : 0];
}

/** Private inventory, house and ledger state for the HUD and sheets. */
export function invData(sim, p) {
  const h = p.house;
  return {
    name: p.name,
    equip: p.equip,
    dye: p.dye ?? null,
    bag: p.bag,
    stash: h.stash,
    boons: p.boons,
    stats: { power: r1(p.power), armor: r1(p.armor), crit: r2(p.crit), speed: r2(p.speed), range: r1(p.range), kind: p.kind, aps: r2(1 / p.atkInterval), apr: r2(p.apRegen || 1), dgm: r1(p.dodgeMax || DODGE.cd) },
    ledger: p.ledger,
    // the Raid Night build-up (raids.js): who answered the rally, and how the last one went
    raid: sim.seasonCfg.raidAt ? { rally: rallyView(sim, p), last: sim.season.lastRaid || null } : null,
    quests: p.quests ? { active: p.quests.active, offers: p.quests.offers, done: p.quests.done } : null,
    ways: h.ways || [],
    loadout: h.loadout,
    relics: h.relics || [],
    house: {
      id: h.id, name: h.name, given: h.given, gen: h.gen, faction: h.faction, look: h.look ?? 0, renown: Math.floor(h.renown), dt: ribbonsOf(sim, h.id) || null,
      perks: h.perks, well: wellView(sim, h), home: h.home, comfort: h.comfort, warmth: h.warmth, heirs: h.heirs.slice(-30), plot: h.plot, grudge: h.grudge, grudgeName: h.grudge != null ? sim.houses.get(h.grudge)?.name ?? null : null,
    },
  };
}

/** Everyone's homes, for drawing the two towns. */
export function townData(sim) {
  const homes = [];
  for (const h of sim.houses.values()) {
    if (h.plot < 0) continue;
    homes.push({ id: h.id, f: h.faction, plot: h.plot, tier: h.home.tier, decor: h.home.decor, n: h.name, g: h.given, gen: h.gen, human: h.human });
  }
  return { t: S.TOWN, homes };
}

/**
 * What a roster card needs to draw another heir: side, the House's look (for
 * the portrait), calling, whether they lead their party, and their House's
 * daily event ribbons (dt: [firsts, seconds, thirds], when they have any).
 * @returns {{ f: string, lk: number, a: string|null, lead: boolean, dt?: number[] }}
 */
export function rosterOf(sim, o) {
  /** @type {{ f: string, lk: number, a: string|null, lead: boolean, dt?: number[] }} */
  const r = { f: o.faction, lk: o.house?.look ?? 0, a: o.affinity || null, lead: !!o.partyId && sim.parties.get(o.partyId)?.leader === o.id };
  const dt = o.bot ? undefined : ribbonsOf(sim, o.house?.id);
  if (dt) r.dt = dt;
  return r;
}

/**
 * One character slot on the Login tab: who lives there, for a roster card.
 * `house` and `heir` are a saved House and its heir state (or a live heir:
 * name, level, affinity and gen are read the same way). Empty slot: { n }.
 * `dt` is the House's daily event ribbons, [firsts, seconds, thirds].
 * @param {number} n @param {any} house @param {any} heir @param {number|null} [seen] ms time last played @param {number[]|null} [dt]
 * @returns {Record<string, any>}
 */
export function slotSummary(n, house, heir, seen = null, dt = null) {
  if (!house || typeof house !== 'object') return { n };
  const gen = Number.isInteger(heir?.gen) ? heir.gen : Number.isInteger(house.gen) ? house.gen : 1;
  const given = typeof house.given === 'string' ? house.given : '';
  return {
    n, house: String(house.name || ''), given, f: house.faction === 'hunter' ? 'hunter' : 'witch', lk: Number.isInteger(house.look) ? house.look : 0,
    heir: typeof heir?.name === 'string' ? heir.name : typeof heir?.ledger?.heir === 'string' ? heir.ledger.heir : given ? heirName(given, gen) : '',
    l: Number.isFinite(heir?.level) ? heir.level : null, a: typeof heir?.affinity === 'string' ? heir.affinity : null,
    gen, renown: Math.floor(+house.renown || 0), seen: Number.isFinite(seen) ? seen : null,
    // ribbons only when the House has some, so a slot without them stays as it was
    ...(Array.isArray(dt) && dt.some((x) => x > 0) ? { dt: dt.slice(0, 3) } : {}),
  };
}

/** Answers for the Ledger, Party and Map sheets. */
export function answerQuery(sim, p, q) {
  switch (q) {
    case 'memorial':
      // each record wears its House's look for the roster portrait; the stored
      // record itself is left as it is
      return { q, records: sim.memorial.slice(-80).reverse().map((r) => ({ ...r, lk: sim.houses.get(r.houseId)?.look ?? 0 })), honors: sim.honors(), last: sim.lastSeason || null, feed: sim.feed.slice(-20) };
    case 'nearby': {
      const out = [];
      for (const o of sim.players) {
        if (o === p || o.dead || o.faction !== p.faction) continue;
        const d = Math.hypot(o.x - p.x, o.z - p.z);
        if (d < 40) out.push({ id: o.id, n: o.name, h: o.house.name, l: o.level, d: Math.round(d), party: !!o.partyId, same: o.partyId && o.partyId === p.partyId, bot: o.bot, hp: Math.round(o.hp), mh: o.maxHp, ...rosterOf(sim, o) });
      }
      out.sort((a, b) => a.d - b.d);
      return { q, list: out.slice(0, 12) };
    }
    case 'map': {
      const allies = [];
      const foes = [];
      for (const o of sim.players) {
        if (o.dead || o === p) continue;
        if (o.faction === p.faction) allies.push([r1(o.x), r1(o.z)]);
        else if (Math.hypot(o.x - p.x, o.z - p.z) < SIGHT_RANGE * 1.6) foes.push([r1(o.x), r1(o.z)]);
      }
      const boss = [...sim.monsters].find((m) => m.boss);
      // the House that took your last heir: shown when its heir is near
      const g = sim.grudgeHeir(p);
      const grudge = g && !g.inst && !p.inst && Math.hypot(g.x - p.x, g.z - p.z) < GRUDGE_NEAR ? { x: r1(g.x), z: r1(g.z), n: g.name, h: g.house.name, l: g.level } : null;
      return { q, allies, foes, boss: !!boss, grudge, risen: risenList(sim) };
    }
    case 'daily':
      return dailyView(sim, p);
    default:
      return { q, error: 'unknown' };
  }
}
