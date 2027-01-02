// @ts-check
// Bot Houses keep the valley alive: they level, gather, craft, decorate, party
// up, hold shrines, raid, die and raise heirs, through the same input and
// command paths as human players. On a server they backfill empty shards.
import { loadoutOf, cast, heirKnows } from './combat.js';
import { unleash, FURY_MAX } from './fury.js';
import { VALLEY, FACTIONS } from '../constants.js';
import { depthForLevel, wardAt } from '../zones.js';
import { randomX, hinterlandOf, wardX, coreHalf, centerX } from '../shape.js';
import { canRouse } from './lairs.js';
import { ENTER_R } from './delves.js';
import { relZone } from '../zones.js';
import { GIVEN, HOUSES, PERSONAS } from '../data/names.js';
import { ITEMS, RECIPES, TIER_CAP, DECOR, HOME_TIERS, gearStats, recipeAllowed } from '../data/items.js';
import { PERKS, AFFINITY_OF, abilityPool } from '../data/progression.js';
import { EQUIP_SLOTS } from './guard.js';
import { makeItem, houseFootprint, recomputeComfort, have, bagCap, worthTaking, PILE } from './economy.js';
import { newLedger } from './lineage.js';
import * as specials from './specials.js';
import { PLOT_W, PLOT_D } from '../world.js';

/** Ability kinds a bot would only misuse. */
const FIDDLY = new Set(['blink', 'broom', 'waystep', 'familiar', 'deadeye', 'bloodprice', 'raise', 'veil', 'oath', 'grapple', 'lodestone']);
/** What a bot keeps for when it is hurt. */
const GUARD = new Set(['heal', 'shield', 'mend', 'parry', 'sineater', 'bell', 'leechcraft', 'taunt', 'mantle', 'fear']);
/** What only makes sense with the foe close by. */
const CLOSE = new Set(['aoe_self', 'shove', 'fear', 'lullaby', 'cone', 'reckoning']);
/** What does no harm by itself: fine in an arc, poor as the only blow in it. */
const SOFT = new Set(['mark', 'wither', 'brand', 'bolas', 'flare', 'reveal', 'buff', 'charm', 'decoy', 'standard', 'poppet', 'quickdraw', 'trap', 'cauldron', 'lullaby']);

/**
 * A bot readies its arc as it grows, the way a player does in Bag, Skills: a
 * blow, something of its calling's (or its side's), and something to live
 * by. Through the same command a player's tap sends, with the same cost: out
 * in the field a newly readied ability starts on its full cooldown.
 */
function readyArc(sim, p) {
  const pool = abilityPool(p.faction, p.affinity).filter((a) => !a.relic && !FIDDLY.has(a.kind) && heirKnows(p, a));
  const pick = (ok, not) => { const l = pool.filter((a) => ok(a) && !not.includes(a.key)); return l.length ? sim.rng.pick(l).key : null; };
  const blow = pick((a) => !GUARD.has(a.kind) && !SOFT.has(a.kind) && !AFFINITY_OF[a.key], []);
  const own = pick((a) => !!AFFINITY_OF[a.key], [blow]) || pick((a) => !GUARD.has(a.kind), [blow]);
  const guard = pick((a) => GUARD.has(a.kind), [blow, own]) || pick(() => true, [blow, own]);
  [blow, own, guard].forEach((key, slot) => { if (key) sim.command(p, { c: 'loadout', slot, key }); });
}

const dist = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);

/** A walkable spot at z that this faction may stand on. */
function spotAt(sim, f, z, inset = 8) {
  for (let i = 0; i < 12; i++) {
    const x = randomX(sim.rng, z, inset);
    const w = wardAt(x, z);
    if (!w || w === f) return { x, z };
  }
  return { x: centerX(z), z };
}

/** A spot inside the faction's own Hinterland near a given |z|. */
function hinterlandSpot(sim, f, depth) {
  const H = hinterlandOf(f);
  if (!H) return null;
  const z = Math.max(H.z0 + 4, Math.min(H.z1 - 4, (f === 'witch' ? -1 : 1) * depth));
  const w0 = wardX(H, z);
  const deep = Math.max(4, Math.abs(w0 - (centerX(z) + H.side * coreHalf(z))) + 30);
  return { x: w0 + H.side * sim.rng.range(4, deep), z };
}

const PERSONA = {
  cautious: { push: -2, retreat: 0.5, hunt: false },
  steady: { push: 0, retreat: 0.4, hunt: 'contested' },
  bold: { push: 1, retreat: 0.3, hunt: true },
  raider: { push: 2, retreat: 0.25, hunt: true },
};

export function populate(sim, n) {
  const used = new Set();
  for (let i = 0; i < n; i++) addBot(sim, FACTIONS[i % 2], used);
}

/** Create a bot House with a lived-in look and spawn its heir in the field. */
export function addBot(sim, faction, used = new Set()) {
  const rng = sim.rng;
  let given, name;
  for (let k = 0; k < 30; k++) {
    given = rng.pick(GIVEN[faction]);
    name = rng.pick(HOUSES[faction]);
    if (!used.has(given + name)) break;
  }
  used.add(given + name);
  const house = sim.createHouse({ name, given, faction, persona: rng.pick(PERSONAS) });
  house.gen = rng.int(1, 9);
  house.renown = rng.int(0, 60);
  house.home.tier = rng.chance(0.5) ? 1 : rng.chance(0.7) ? 2 : 3;
  const decorKeys = Object.keys(DECOR).filter((k) => (!DECOR[k].fac || DECOR[k].fac === faction) && DECOR[k].cost);
  const foot = houseFootprint(house.home.tier);
  const want = rng.int(1, HOME_TIERS[house.home.tier].slots);
  for (let t = 0; t < 40 && house.home.decor.length < want; t++) {
    const cx = rng.int(0, PLOT_W - 1), cz = rng.int(0, PLOT_D - 1);
    if (foot.has(cx + ',' + cz) || house.home.decor.some((d) => d.cx === cx && d.cz === cz)) continue;
    house.home.decor.push({ k: rng.pick(decorKeys), cx, cz, rot: rng.int(0, 3) * (Math.PI / 2) });
  }
  recomputeComfort(house);
  // an established House knows its own roads
  house.ways = sim.world.ways.filter((w) => w.faction === faction).map((w) => w.id);

  const level = rng.chance(0.3) ? rng.int(1, 6) : rng.int(4, 19);
  const tier = level <= TIER_CAP[1] ? 1 : level <= TIER_CAP[2] ? 2 : 3;
  const weapons = Object.entries(ITEMS).filter(([, d]) => d.slot === 'weapon' && d.fac === faction && d.tier === tier);
  const armors = Object.entries(ITEMS).filter(([, d]) => d.slot === 'armor' && d.fac === faction && d.tier === tier);
  const side = faction === 'witch' ? -1 : 1;
  const depth = Math.min(VALLEY.half - 30, depthForLevel(level));
  const state = {
    level, xp: 0,
    equip: {
      weapon: makeItem(sim, rng.pick(weapons)[0], level - 1, rng.int(0, 1)),
      armor: makeItem(sim, rng.pick(armors)[0], level - 1, rng.int(0, 1)),
      trinket: level > 8 && rng.chance(0.5) ? makeItem(sim, 'hag_stone', level - 2, 0) : null,
      hat: null,
      boots: null,
    },
    bag: { gold: rng.int(0, 40), res: {}, items: [], draughts: rng.int(1, 4) },
    boons: {},
    ...spotAt(sim, faction, side * depth),
    ledger: newLedger(house, house.gen, sim.season.n, -rng.range(60, 1500), level),
  };
  // a few boons for the levels already earned
  const pool = ['vigor', 'fury', 'haste', 'swift', 'keen', 'leech', 'stonehide', 'focus'];
  for (let l = 1; l < level; l += 2) { const k = rng.pick(pool); state.boons[k] = (state.boons[k] || 0) + 1; }
  state.ledger.kills.gorb = rng.int(0, level * 8);
  state.ledger.kills.beast = rng.int(0, level * 3);
  state.ledger.kills.undead = level > 13 ? rng.int(0, level * 2) : 0;
  const p = sim.spawnHeir(house, { bot: true, state });
  p.hp = p.maxHp;
  return p;
}

export function think(sim, p) {
  const rng = sim.rng;
  const t = sim.time;
  const B = (p.brain ||= { goal: null, until: 0, hunt: false, retreat: false, nextCraft: t + rng.range(2, 20), nextParty: t + rng.range(20, 120), nextGather: 0, lair: null });
  const P = PERSONA[p.house.persona] || PERSONA.steady;

  if (p.dead) {
    if (t >= p.raiseAt + 3) {
      const np = sim.raiseHeir(p);
      np.brain = { goal: null, until: 0, hunt: false, retreat: false, nextCraft: t + 2, nextParty: t + rng.range(30, 120), nextGather: 0, lair: null };
    }
    return;
  }
  if (p.boonOffer) sim.command(p, { c: 'boon', key: rng.pick(p.boonOffer) });
  // bots use their abilities in a fight (heals and shields when hurt), leaving
  // the ones that need a plan (movement, aims, prices) alone
  if (p.target != null && t - p.inCombat < 3 && rng.chance(0.35)) {
    const ab = loadoutOf(p);
    const hurt = p.hp / p.maxHp < 0.6;
    const foe = sim.getEnt(p.target);
    const by = foe ? dist(p, foe) - (foe.r || 0.5) : 99;
    const ready = [0, 1, 2].filter((i) => p.cds[i] <= 0 && (GUARD.has(ab[i].kind) ? hurt : true) && (!CLOSE.has(ab[i].kind) || by <= (ab[i].r || ab[i].len || 4)) && !FIDDLY.has(ab[i].kind));
    if (ready.length) cast(sim, p, rng.pick(ready));
    // a full Wrath or Zeal is spent in the thick of it
    if (p.fury >= FURY_MAX) unleash(sim, p);
  }
  // every other level, once the fighting stops, see what there is to carry now
  if (B.arc !== p.level >> 1 && t - p.inCombat > 5) { B.arc = p.level >> 1; readyArc(sim, p); }
  // rev10: on a pass or below ground the area's own brain may take over
  if (specials.botBrain(sim, p, B)) return;

  B.hunt = P.hunt === true || (P.hunt === 'contested' && p.rel >= 2);

  const hpFrac = p.hp / p.maxHp;
  if (hpFrac < P.retreat) {
    if (p.bag.draughts > 0 && !p.hot && p.draughtCd <= 0) sim.command(p, { c: 'use' });
    else if (hpFrac < P.retreat * 0.8) B.retreat = true;
  }
  const loaded = p.bag.items.length >= bagCap(p) - 2 || Object.values(p.bag.res).reduce((a, b) => a + b, 0) > 70;
  if (loaded && p.rel > 0) B.retreat = true;
  if (B.retreat && (p.rel === 0 || p.atCamp) && hpFrac > 0.95) { B.retreat = false; B.goal = null; }

  // what it killed left loot on the ground: go and pick it up, as a player would
  if (p.target == null && !B.retreat) {
    const c = ownLoot(sim, p, B);
    if (c) { p.moveTo = { x: c.x, z: c.z }; return; }
  }

  // below ground the world is rooms and passages: a brain of its own
  if (p.inst) { delveThink(sim, p, B, hpFrac); return; }

  if ((p.rel === 0 || p.atCamp) && t > B.nextCraft) { botCraft(sim, p); B.nextCraft = t + rng.range(15, 40); }

  const town = sim.world.towns[p.faction];
  if (B.retreat) {
    B.lair = null;
    p.target = p.target != null && t - p.lastHit < 2 ? p.target : null;
    const camp = sim.world.camps.find((c) => c.faction === p.faction);
    const home = camp && dist(camp, p) < dist(town.hearth, p) * 0.5 && wardAt(p.x, p.z) !== null ? camp : town.hearth;
    p.moveTo = { x: home.x + rng.range(-3, 3), z: home.z };
    if (p.rel >= 1 && t - p.lastHit > 4 && p.recallT <= 0 && rng.chance(0.2)) sim.command(p, { c: 'recall' });
    return;
  }

  // follow the party leader
  const party = sim.partyOf(p);
  if (party && party.leader !== p.id) {
    const lead = sim.ents.get(party.leader);
    if (lead && !lead.dead) {
      // the leader went below: follow them down the same mouth
      if (lead.inst) {
        const inst = sim.instances.get(lead.inst);
        const d = inst && sim.delves.get(inst.delve);
        if (d) {
          if (dist(p, d) < ENTER_R - 1) { if (!sim.command(p, { c: 'delve', id: d.id }).ok) p.moveTo = null; }
          else p.moveTo = { x: d.x, z: d.z };
          return;
        }
      }
      if (p.target != null && dist(p, lead) < 14) { p.moveTo = null; return; }
      if (dist(p, lead) > 4.5) p.moveTo = { x: lead.x + rng.range(-2, 2), z: lead.z + rng.range(-2, 2) };
      else p.moveTo = null;
      return;
    }
  }

  if (p.target != null) { p.moveTo = null; return; }

  // a delve run: walk to its mouth and go in (the party follows)
  if (B.delve != null) {
    const d = sim.delves.get(B.delve);
    if (!d || t > B.until) B.delve = null;
    else if (dist(p, d) < ENTER_R - 1) {
      const r = sim.command(p, { c: 'delve', id: d.id });
      if (r.ok) { B.delveT = t; return; }
      B.delve = null;
    } else { p.moveTo = { x: d.x, z: d.z }; return; }
  }

  // a lair run: walk in, rouse it, hold the ring until it is done
  if (B.lair != null) {
    const L = sim.lairs[B.lair];
    if (L.state === 'active' && L.owners?.has(p.houseId)) {
      if (dist(p, L) > L.r - 2) p.moveTo = { x: L.x + rng.range(-2, 2), z: L.z + rng.range(-2, 2) };
      return;
    }
    if (dist(p, L) < L.r && !canRouse(sim, p, L)) { sim.command(p, { c: 'rouse', id: L.id }); return; }
    if (dist(p, L) < L.r || t > B.until) B.lair = null;
    else { p.moveTo = { x: L.x, z: L.z }; return; }
  }

  if (!B.goal || dist(p, B.goal) < 3 || t > B.until) chooseGoal(sim, p, B, P);
  if (p.recallT > 0) return;
  // long trips go by waystone, like anyone sensible
  if (!B.via && dist(p, B.goal) > 150) B.via = planTravel(sim, p, B.goal);
  if (B.via) {
    const w = sim.world.ways[B.via.from];
    if (dist(w, p) < 4) { sim.command(p, { c: 'travel', id: B.via.to }); B.via = null; B.until = t + 60; return; }
    p.moveTo = { x: w.x, z: w.z };
    return;
  }
  p.moveTo = { x: B.goal.x, z: B.goal.z };

  if (t > B.nextGather && rng.chance(0.25)) {
    B.nextGather = t + rng.range(4, 12);
    const n = sim.nodes.find((nd) => nd.ready && Math.abs(nd.z - p.z) < 7 && dist(nd, p) < 7);
    if (n) { sim.command(p, { c: 'gather', id: n.id }); p.moveTo = null; }
  }

  if (!p.partyId && t > B.nextParty) {
    B.nextParty = t + rng.range(60, 200);
    if (rng.chance(0.4)) {
      const mate = [...sim.players].find((o) => o.bot && o !== p && !o.dead && !o.partyId && o.faction === p.faction && Math.abs(o.level - p.level) <= 4 && dist(o, p) < 30);
      if (mate) sim.invite(p, mate.id);
    }
  }
}

/** Walk to a nearby known waystone and travel to the one nearest the goal, if that saves real distance. */
function planTravel(sim, p, goal) {
  const known = sim.world.ways.filter((w) => w.faction === p.faction && p.house.ways.includes(w.id));
  if (known.length < 2) return null;
  const near = known.filter((w) => dist(w, p) < 45).sort((a, b) => dist(a, p) - dist(b, p))[0];
  if (!near) return null;
  const best = known.reduce((a, b) => (dist(b, goal) < dist(a, goal) ? b : a));
  if (best === near || dist(best, goal) + dist(near, p) + 60 > dist(p, goal)) return null;
  return { from: near.id, to: best.id };
}

function chooseGoal(sim, p, B, P) {
  B.via = null;
  const rng = sim.rng;
  const s = sim.season;
  const side = p.faction === 'witch' ? -1 : 1;
  B.until = sim.time + rng.range(25, 70);
  const persona = p.house.persona;
  if (s.raid && p.level >= 10 && (persona === 'raider' || (persona === 'bold' && rng.chance(0.6)) || (persona === 'steady' && rng.chance(0.3)))) {
    const enemyB = sim.bastions.find((b) => b.faction !== p.faction);
    if (enemyB && enemyB.vuln === p.faction) { B.goal = { x: enemyB.x + rng.range(-3, 3), z: enemyB.z - side * 3 }; return; }
    const sh = sim.shrines.filter((x) => x.owner !== p.faction).sort((a, b) => dist(a, p) - dist(b, p))[0];
    if (sh) { B.goal = { x: sh.x + rng.range(-2, 2), z: sh.z + rng.range(-2, 2) }; return; }
  }
  if ((p.level >= 14 && (persona === 'raider' || persona === 'bold') && rng.chance(0.5)) || (p.level >= 18 && persona === 'steady' && rng.chance(0.3))) {
    const opts = sim.shrines.filter((x) => x.owner !== p.faction);
    const sh = opts.length ? rng.pick(opts) : rng.pick(sim.shrines);
    B.goal = { x: sh.x + rng.range(-2, 2), z: sh.z + rng.range(-2, 2) };
    return;
  }
  if (p.level >= 21 && persona !== 'cautious' && rng.chance(0.12)) {
    const w = sim.world.warren;
    B.goal = { x: w.x + 6, z: w.z };
    return;
  }
  const L = Math.max(1, p.level + P.push + rng.range(-1, 1));
  const depth = Math.max(8, Math.min(VALLEY.half - 6, depthForLevel(L)));
  // now and then, a delve near your level (parties go down together)
  const leads = !p.partyId || sim.partyOf(p)?.leader === p.id;
  if (leads && rng.chance(persona === 'cautious' ? 0.12 : p.partyId ? 0.3 : 0.16)) {
    const d = pickDelve(sim, p);
    if (d) { B.delve = d.id; B.until = sim.time + 120; B.goal = { x: d.x, z: d.z }; return; }
  }
  // now and then, a lair near your level in your own country
  if (!p.partyId && rng.chance(persona === 'cautious' ? 0.2 : 0.14)) {
    const L2 = sim.lairs.filter((x) => (x.faction === p.faction) && x.lvl <= p.level + 2 && x.lvl >= p.level - 4 && dist(x, p) < 160 && !canRouseBlocked(sim, p, x))
      .sort((a, b) => dist(a, p) - dist(b, p))[0];
    if (L2) { B.lair = L2.id; B.until = sim.time + 90; B.goal = { x: L2.x, z: L2.z }; return; }
  }
  // the safer way to grow: your own hinterland, if the level fits
  if (p.level >= 6 && p.level <= 16 && rng.chance(persona === 'cautious' ? 0.6 : persona === 'steady' ? 0.4 : 0.15)) {
    const h = hinterlandSpot(sim, p.faction, depth);
    if (h) { B.goal = h; return; }
  }
  B.goal = spotAt(sim, p.faction, side * depth);
}

/** An open delve this bot could sensibly run: near its level, not behind the enemy's lines. */
export function pickDelve(sim, p) {
  const solo = !p.partyId;
  const opts = [...sim.delves.values()].filter((d) => {
    if (d.lvl > p.level + (solo ? 1 : 3) || d.lvl < p.level - 4) return false;
    if (sim.time > d.closes - 150) return false;
    const w = wardAt(d.x, d.z);
    if (w && w !== p.faction) return false;
    if (relZone(p.faction, d.z) >= 3) return false;
    return dist(d, p) < 220;
  });
  if (!opts.length) return null;
  return opts.sort((a, b) => dist(a, p) - dist(b, p))[0];
}

/**
 * Below ground: room by room toward the nearest living foe (the fight takes
 * care of itself once one is in sight), then the keeper; out by the hall
 * portal once it falls, or back by the way in if it goes badly.
 */
function delveThink(sim, p, B, hpFrac) {
  const inst = sim.instances.get(p.inst);
  if (!inst) return;
  const t = sim.time;
  B.delveT ??= t;
  const start = { x: inst.ox + inst.layout.start.x, z: inst.oz + inst.layout.start.z };
  const hall = { x: inst.ox + inst.layout.hall.x, z: inst.oz + inst.layout.hall.z };
  const out = (to) => {
    p.target = p.target != null && t - p.lastHit < 2 ? p.target : null;
    if (dist(p, to) < 2.5) { if (sim.command(p, { c: 'delve_exit' }).ok) { B.delve = null; B.delveT = null; B.goal = null; } }
    else p.moveTo = { x: to.x, z: to.z };
  };
  if (inst.cleared) { B.retreat = false; out(hall); return; }
  // give up: nearly dead with nothing to drink, the delve about to fall, or too long below
  const bad = (hpFrac < 0.25 && p.bag.draughts <= 0) || t > inst.closes - 20 || t - B.delveT > 9 * 60;
  const party = sim.partyOf(p);
  const lead = party && party.leader !== p.id ? sim.ents.get(party.leader) : null;
  if (bad || (lead && !lead.dead && lead.inst !== p.inst)) { out(start); return; }
  if (lead && !lead.dead && lead.inst === p.inst) {
    if (p.target != null && dist(p, lead) < 14) { p.moveTo = null; return; }
    p.moveTo = dist(p, lead) > 4 ? { x: lead.x, z: lead.z } : null;
    return;
  }
  if (p.target != null) { p.moveTo = null; return; }
  // wait for the party to catch up before pushing on
  for (const m of sim.partyMembers(p)) if (m !== p && !m.dead && m.inst === p.inst && dist(m, p) > 16) { p.moveTo = null; return; }
  let best = null, bd = Infinity;
  for (const m of sim.monsters) {
    if (m.inst !== inst.id || m.dead || MONSTERS_PET(m)) continue;
    const d = dist(m, p) + (m.keeper ? 40 : 0);
    if (d < bd) { bd = d; best = m; }
  }
  const to = best || hall;
  p.moveTo = { x: to.x, z: to.z };
}

const MONSTERS_PET = (m) => !!m.ally;

/** The bot's own kill loot close by (never gear someone dropped), giving up on one it cannot reach. */
function ownLoot(sim, p, B) {
  let best = null, bd = 12;
  for (const c of sim.caches) {
    if (c.kind !== PILE.KILL || (c.inst ?? null) !== (p.inst ?? null) || !sim.ents.has(c.id)) continue;
    if (c.owner !== p.id && !(c.party != null && p.partyId === c.party)) continue;
    if (B.lootSkip === c.id || !worthTaking(p, c)) continue;
    const d = dist(p, c);
    if (d < bd) { bd = d; best = c; }
  }
  if (!best) return null;
  if (!B.loot || B.loot.id !== best.id) B.loot = { id: best.id, at: sim.time };
  else if (sim.time - B.loot.at > 8) { B.lootSkip = best.id; B.loot = null; return null; }
  return best;
}

/** True when the lair cannot be roused by this bot for reasons other than distance. */
function canRouseBlocked(sim, p, L) {
  if (L.state === 'active') return true;
  if (sim.time < L.restUntil) return true;
  const cd = L.cd[p.houseId];
  return !!cd && sim.time < cd;
}

function better(cur, k, il) {
  if (!cur) return true;
  const a = gearStats(cur), b = gearStats({ k, il, q: 0 });
  const d = ITEMS[k];
  if (d.slot === 'weapon') return b.pow > a.pow * 1.15;
  return b.arm + b.hp / 6 > (a.arm + a.hp / 6) * 1.15;
}

/** Bots spend their stash the way a sensible player would. */
function botCraft(sim, p) {
  const rng = sim.rng;
  const h = p.house;
  if (p.bag.draughts < 3) sim.command(p, { c: 'craft', id: 'draught' });
  for (const slot of EQUIP_SLOTS) {
    const cur = p.equip[slot];
    const curKind = cur ? ITEMS[cur.k].kind : null;
    const options = RECIPES.filter((r) => r.out.item && ITEMS[r.out.item].slot === slot && recipeAllowed(r, p.faction))
      .filter((r) => !curKind || ITEMS[r.out.item].kind === curKind)
      .sort((a, b) => ITEMS[b.out.item].tier - ITEMS[a.out.item].tier);
    for (const r of options) {
      const d = ITEMS[r.out.item];
      const il = Math.min(p.level, TIER_CAP[d.tier]);
      if (!better(cur, r.out.item, il)) continue;
      if (!Object.entries(r.cost).every(([k, n]) => have(p, k) >= n)) continue;
      const res = sim.command(p, { c: 'craft', id: r.id });
      if (res.ok && res.item) sim.command(p, { c: 'equip', u: res.item.u });
      break;
    }
  }
  // stash gear upgrades
  for (const it of [...h.stash.items]) {
    const d = ITEMS[it.k];
    if (d.fac && d.fac !== p.faction) continue;
    const cur = p.equip[d.slot];
    if (!cur || better(cur, it.k, it.il)) sim.command(p, { c: 'equip', u: it.u });
  }
  // keep the stash tidy
  while (h.stash.items.length > 8) sim.command(p, { c: 'salvage', u: h.stash.items[0].u });

  const next = HOME_TIERS[h.home.tier + 1];
  if (next && Object.entries(next.cost).every(([k, n]) => have(p, k) >= n)) sim.command(p, { c: 'upgrade' });

  if (rng.chance(0.35) && h.stash.gold > 60) {
    const keys = Object.keys(DECOR).filter((k) => DECOR[k].cost && (!DECOR[k].fac || DECOR[k].fac === p.faction));
    const k = rng.pick(keys);
    if (sim.command(p, { c: 'craft', id: 'decor_' + k }).ok) {
      const foot = houseFootprint(h.home.tier);
      for (let i = 0; i < 30; i++) {
        const cx = rng.int(0, PLOT_W - 1), cz = rng.int(0, PLOT_D - 1);
        if (foot.has(cx + ',' + cz)) continue;
        if (sim.command(p, { c: 'place', k, cx, cz }).ok) break;
      }
    }
  }
  const perkKeys = Object.keys(PERKS);
  const pk = rng.pick(perkKeys);
  const rank = h.perks[pk] || 0;
  if (rank < PERKS[pk].max && h.renown >= PERKS[pk].cost(rank + 1)) sim.command(p, { c: 'perk', key: pk });
}
