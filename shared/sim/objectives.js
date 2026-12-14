// @ts-check
// Shrines (contested control points), Bastions (each side's ward/watchfire),
// Raid Night events and the Season clock.
import { DT, TICK_HZ, FACTION_INFO, enemyOf } from '../constants.js';
import { fire, recalc } from './combat.js';
import { epitaph, computeHonors, heirName } from './lineage.js';
import { seasonLine } from './calendar.js';
import { syncRaid, raidBegins, raidEnds } from './raids.js';
import { board } from './standings.js';

const SEASON_NAMES = ['The Thinning Veil', 'Ash and Silver', 'The Long Moon', 'Gorbfall', 'The Hollow Harvest', 'Wardbreak'];

export function newSeason(sim, n) {
  const c = sim.seasonCfg;
  const cal = sim.calendar;
  return {
    n,
    name: c.calendar ? `${cal.name}, year ${cal.year}` : SEASON_NAMES[(n - 1) % SEASON_NAMES.length],
    start: sim.time,
    len: c.length,
    /** on the calendar: which part of the year this season is (it ends when that changes) */
    cy: c.calendar ? cal.year : 0,
    ck: c.calendar ? cal.k : '',
    nextRaid: sim.time + c.firstRaid,
    raidEnd: 0,
    raid: false,
    /** counts this season's raids, so Raid Night standings start fresh each time */
    raidN: 0,
    score: { witch: 0, hunter: 0 },
    over: false,
  };
}

export function makeBastion(sim, b, idx) {
  return {
    id: 'b' + idx, idx, t: 'b', faction: b.faction, name: b.name,
    x: b.x, z: b.z, r: 2.2, level: 22,
    hp: 6500, maxHp: 6500, vuln: null, contrib: {}, shootCd: 0, ruined: false, armor: 0,
  };
}

export function tick(sim) {
  const s = sim.season;
  const t = sim.time;

  // ── shrines ──
  if (sim.tickN % 2 === 0) {
    for (const sh of sim.shrines) {
      const n = { witch: 0, hunter: 0 };
      for (const e of sim.near(sh.x, sh.z, sh.r)) if (e.t === 'p' && !e.dead) n[e.faction]++;
      sh.present = n;
      const net = Math.max(-3, Math.min(3, n.witch - n.hunter));
      const step = DT * 2;
      if (net !== 0) sh.prog = Math.max(-100, Math.min(100, sh.prog + net * 9 * step));
      else if (!n.witch && !n.hunter) {
        const goal = sh.owner === 'witch' ? 100 : sh.owner === 'hunter' ? -100 : 0;
        sh.prog += Math.sign(goal - sh.prog) * Math.min(Math.abs(goal - sh.prog), 4 * step);
      }
      for (const e of sim.near(sh.x, sh.z, sh.r)) {
        if (e.t !== 'p' || e.dead) continue;
        if (sh.owner === e.faction) e.ledger.shrineTime += step;
      }
      let owner = sh.owner;
      if (sh.prog >= 100) owner = 'witch';
      else if (sh.prog <= -100) owner = 'hunter';
      else if (owner === 'witch' && sh.prog <= 0) owner = null;
      else if (owner === 'hunter' && sh.prog >= 0) owner = null;
      if (owner !== sh.owner) {
        const prev = sh.owner;
        sh.owner = owner;
        if (owner) {
          for (const e of sim.near(sh.x, sh.z, sh.r)) if (e.t === 'p' && e.faction === owner && !e.dead) e.ledger.caps++;
          sim.feedLine(owner === 'witch' ? `The Witches raised a ward at ${sh.name}` : `The Hunters lit a watchfire at ${sh.name}`, owner);
        } else if (prev) {
          sim.feedLine(`${sh.name} has been wrested from the ${FACTION_INFO[prev].name}`, 'neutral');
        }
        sim.emit({ e: 'fx', k: 'shrine', x: sh.x, z: sh.z, owner });
      }
    }
  }

  // ── score from held shrines every 5s ──
  if (sim.tickN % 100 === 0 && !s.over) {
    for (const sh of sim.shrines) if (sh.owner) s.score[sh.owner] += s.raid ? 2 : 1;
  }

  // ── raid night ──
  if (sim.seasonCfg.raidAt) {
    // at set times of day (raids.js), checked once a second
    if (sim.tickN % TICK_HZ === 1) syncRaid(sim, { start: startRaid, end: endRaid });
  } else if (!s.raid && t >= s.nextRaid && !s.over) {
    startRaid(sim);
  } else if (s.raid && t >= s.raidEnd) {
    endRaid(sim);
  }

  // ── bastions ──
  for (const b of sim.bastions) {
    const enemy = enemyOf(b.faction);
    const held = sim.shrines.filter((sh) => sh.owner === enemy).length;
    b.vuln = s.raid && held >= 2 && !b.ruined ? enemy : null;
    if (b.ruined) continue;
    b.shootCd -= DT;
    if (b.shootCd <= 0) {
      let best = null, bd = 11;
      for (const e of sim.near(b.x, b.z, 11)) {
        if (e.t !== 'p' || e.dead || e.faction === b.faction) continue;
        const d = Math.hypot(e.x - b.x, e.z - b.z);
        if (d < bd) { bd = d; best = e; }
      }
      if (best) {
        fire(sim, b, best, 34 + 2 * best.level, 'bastion');
        b.shootCd = b.vuln ? 2.2 : 1.6;
      }
    }
  }

  // ── season end ──
  if (!s.over && (sim.seasonCfg.calendar ? seasonTurned(sim) : t - s.start >= s.len)) endSeason(sim);
}

/** On the calendar, a season ends when its part of the year does. */
export function seasonTurned(sim) {
  const s = sim.season, c = sim.calendar;
  return c.year !== s.cy || c.k !== s.ck;
}

/** Seconds left in the season, by its own clock. */
export function seasonLeft(sim) {
  const s = sim.season;
  return sim.seasonCfg.calendar ? sim.calendar.left : Math.max(0, Math.round(s.len - (sim.time - s.start)));
}

function startRaid(sim) {
  const s = sim.season;
  s.raid = true;
  s.raidN = (s.raidN || 0) + 1;
  if (!sim.seasonCfg.raidAt) s.raidEnd = sim.time + sim.seasonCfg.raidLength;
  raidBegins(sim);
  sim.feedLine('Raid Night! Hold two shrines to breach the enemy bastion.', 'raid');
  sim.emit({ e: 'raid', all: true, on: true });
}

function endRaid(sim) {
  const s = sim.season;
  const rows = board(sim).rows;
  s.raid = false;
  if (!sim.seasonCfg.raidAt) s.nextRaid = sim.time + sim.seasonCfg.raidEvery;
  for (const b of sim.bastions) { b.hp = b.maxHp; b.ruined = false; b.contrib = {}; }
  sim.feedLine(sim.seasonCfg.raidAt ? raidEnds(sim, rows) : 'Dawn breaks. The bastions are rebuilt.', 'raid');
  sim.emit({ e: 'raid', all: true, on: false });
}

export function breach(sim, b, src) {
  b.hp = 0;
  b.ruined = true;
  b.vuln = null;
  const attackers = Object.keys(b.contrib).map((id) => sim.ents.get(+id)).filter((p) => p && p.t === 'p');
  for (const p of attackers) p.ledger.bastions++;
  sim.season.score[src.faction] += 150;
  if (sim.season.raidBreach) sim.season.raidBreach.push([src.faction, b.name]);
  sim.feedLine(`${src.name} breached the ${b.name}! The ${FACTION_INFO[src.faction].name} claim the night.`, 'raid');
  sim.emit({ e: 'fx', k: 'breach', x: b.x, z: b.z });
}

/**
 * Season end: every living heir retires with "lived to fight another day",
 * honors are named, and a fresh season begins with the next heirs.
 */
export function endSeason(sim) {
  const s = sim.season;
  s.over = true;
  const winner = s.score.witch === s.score.hunter ? null : s.score.witch > s.score.hunter ? 'witch' : 'hunter';
  const t = sim.time;
  for (const p of [...sim.players]) {
    if (p.dead) continue;
    const L = p.ledger;
    L.status = 'retired';
    L.died = t;
    L.level = p.level;
    L.epitaph = epitaph(L, t);
  }
  const honors = computeHonors(sim.seasonRecords());
  const summary = { n: s.n, name: s.name, score: { ...s.score }, winner, honors };
  sim.lastSeason = summary;
  for (const p of [...sim.players]) {
    if (p.dead) continue;
    sim.retireRecord(p, p.ledger);
    sim.passHeirloom(p, 'retired');
    sim.emit({ e: 'season_end', to: p.id, summary, record: p.ledger, next: heirName(p.house.given, p.house.gen + 1) });
  }
  sim.feedLine(winner ? `Season ${s.n} ends. The ${FACTION_INFO[winner].name} carry the valley.` : `Season ${s.n} ends in a draw.`, 'season');
  // on the calendar, the new part of the year is the new season, and the feed says so after the old one closes
  if (sim.seasonCfg.calendar) sim.feedLine(seasonLine(sim.calendar), 'season');

  // new season: fresh heirs for everyone, the Houses carry on
  sim.season = newSeason(sim, s.n + 1);
  for (const sh of sim.shrines) { sh.prog = 0; sh.owner = null; }
  for (const b of sim.bastions) { b.hp = b.maxHp; b.ruined = false; b.contrib = {}; }
  for (const p of [...sim.players]) {
    if (!p.dead) { p.house.gen++; p.dead = true; }
    sim.raiseHeir(p);
  }
  void recalc;
}
