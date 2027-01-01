// @ts-check
// rev10: the mountain passes: the cold, the fire stops, gusts and rockfall, ice
// and the becks, the keepers that sleep on the Tor, the pack and the goats, the
// beacon and the cairn, and the Lost Shepherd's deeds. Everything it needs
// about the ground comes from world.passKit (shared/passworld.js). Hooks in
// through shared/sim/specials.js (see there for what each export does).
// Snapshot fields in `me`: ch (chill 0..100), gu (gust telegraphs near you:
// [x, z, dx, dz, r, seconds]), bc (enemy heirs your beacon shows: [x, z]) and
// bcl (seconds it has left), pa (the pass action you can take here: [label, k, id]).
import { DT } from '../constants.js';
import { passAt, beckAt, onBeckBridge, PASSES } from '../shape.js';
import { KEEPERS } from '../passworld.js';
import { relZone } from '../zones.js';
import { MONSTERS } from '../data/monsters.js';
import { PASS_TEXT } from '../data/lines_pass.js';
import { xpToNext } from '../data/progression.js';
import { damage } from './combat.js';
import * as fires from './fires.js';
import * as hazards from './hazards.js';
import * as eco from './economy.js';
import * as quests from './quests.js';

/** Chill gained per second by stretch (the meter runs 0..1). */
export const CHILL_RATE = { foot: 0, scree: 0.004, snow: 0.01, crown: 0.018, lookout: 0.014 };
/** Stages of the meter. */
export const CHILLED = 0.4, NUMB = 0.7, FROSTBITTEN = 1;
/** Chill lost per second off the pass (a lit fire takes off its own `warm` per 100 s). */
export const OFF_THAW = 0.03;
export const BEACON_CHANNEL = 5, BEACON_TIME = 300, BEACON_CD = 600, BEACON_CD_RAID = 300;
/** How near a bothy you are out of the weather, and what it does: chill off per second, share of health back per second once the fight is over. */
export const BOTHY_R = 5.5, BOTHY_THAW = 0.06, BOTHY_HEAL = 0.015;
const SEARCH_R = 3, AREA_R = 3.5;
const NEST = 9;

/** The stretch of the climb a trail point is on. */
export function stretchOf(at) {
  if (at.spur) return 'lookout';
  if (at.climb < 0.15) return 'foot';
  if (at.climb < 0.45) return 'scree';
  if (at.climb < 0.85) return 'snow';
  return 'crown';
}

const kitOf = (sim, id) => sim.world.passKit?.[id];
/** The pass a heir stands on (on the trail or a landing), with its point, or null. */
function where(p) {
  if (p.inst) return null;
  const at = passAt(p.x, p.z);
  return at && at.d <= 0.5 ? at : null;
}
/** Cold multiplier for the time of year and the night. */
export function weather(sim) {
  let k = 1;
  if (sim.season?.raid) k *= 1.5;
  const c = sim.calendar;
  if (c?.k === 'winter') k *= c.freeze ? 1.3 * 1.6 : 1.3;
  else if (c?.k === 'summer') k *= 0.6;
  return k;
}
/** The two summit keepers (the Cailleach and the Grey Man). */
const PASS_KEEPERS = new Set(Object.values(KEEPERS).map((k) => k.type));

/** The keepers are up on Raid Night and through the winter. */
export const keepersAwake = (sim) => !!sim.season?.raid || sim.calendar?.k === 'winter';

function slowFor(sim, e, k, secs) {
  if (!(e.slowUntil > sim.time) || k < (e.slowK || 1)) e.slowK = k;
  e.slowUntil = Math.max(e.slowUntil || 0, sim.time + secs);
}

/** Move a heir by (dx, dz), keeping them on walkable ground. */
function shove(sim, p, dx, dz) {
  const ox = p.x, oz = p.z;
  p.x += dx; p.z += dz;
  sim.clampPlayer(p, ox, oz);
}

/** Down the trail from (x, z): against the way of the nearest segment. */
function downhillAt(P, x, z) {
  let best = null, bd = Infinity;
  for (const g of P.segs) {
    const vx = g.bx - g.ax, vz = g.bz - g.az;
    const t = Math.max(0, Math.min(1, ((x - g.ax) * vx + (z - g.az) * vz) / (g.len * g.len)));
    const d = Math.hypot(x - g.ax - vx * t, z - g.az - vz * t);
    if (d < bd) { bd = d; best = g; }
  }
  if (!best) return { dx: 0, dz: 0 };
  const l = best.len || 1;
  return { dx: -(best.bx - best.ax) / l, dz: -(best.bz - best.az) / l };
}

/** Ice: the Icefall's floor, the hunters' frozen pool, and every beck in winter. */
export function onIce(sim, P, x, z) {
  const K = kitOf(sim, P.id);
  if (!K) return false;
  if (K.ice.some((I) => Math.hypot(x - I.x, z - I.z) < I.r)) return true;
  return sim.calendar?.k === 'winter' && beckAt(x, z) > 0.2;
}

// ── set up: the fire stops, once per sim ──────────────────────────────
function init(sim) {
  if (sim._pass) return sim._pass;
  const S = (sim._pass = { beacons: {}, keepers: {}, gustAt: {}, laneAt: {}, gusts: [] });
  for (const P of PASSES) {
    const K = kitOf(sim, P.id);
    if (!K) continue;
    for (const f of K.fires) fires.add(sim, { x: f.x, z: f.z, kind: 'pass', name: f.name, warm: f.warm, burn: 300, tag: { pass: P.id, at: f.at } });
    S.beacons[P.id] = { until: 0, cd: 0, by: null };
  }
  (sim.onFireLit ||= []).push((sim2, p, f, was) => {
    if (was || !f.tag?.pass) return;
    const P = PASSES.find((x) => x.id === f.tag.pass);
    if (P && P.faction === p.faction) quests.onDeed(sim2, p, 'fires');
  });
  return S;
}

// ── once per tick ─────────────────────────────────────────────────────
export function tick(sim) {
  if (!sim.world.passKit) return;
  const S = init(sim);
  const t = sim.time;
  // the keepers sleep by day; Raid Night and winter wake them (the passes' own
  // keepers only: the Deeps' keepers in their halls are awake all year)
  if (sim.tickN % 20 === 7) {
    const wake = keepersAwake(sim);
    for (const m of sim.monsters) {
      if (!m.spawn?.keeper || !PASS_KEEPERS.has(m.type) || m.dead || m.ally) continue;
      m.dormant = !wake;
      if (S.keepers[m.type] === wake) continue;
      const first = S.keepers[m.type] === undefined;
      S.keepers[m.type] = wake;
      const line = (wake ? PASS_TEXT.wakes : PASS_TEXT.sleeps)[m.type];
      if (line && !first) sim.feedLine(line, 'boss');
    }
  }
  // gusts and rockfall where heirs are about
  for (const P of PASSES) {
    const K = kitOf(sim, P.id);
    if (!K) continue;
    const here = [];
    for (const p of sim.players) if (!p.dead && !p.inst && Math.abs(p.z - P.named.summit.z) < 200 && Math.abs(p.x - P.named.summit.x) < 200) here.push(p);
    if (!here.length) continue;
    K.gusts.forEach((G, i) => {
      const key = P.id + i;
      if (!here.some((p) => Math.hypot(p.x - G.x, p.z - G.z) < G.r + 6)) return;
      if (!(S.gustAt[key] > 0)) { S.gustAt[key] = t + sim.rng.range(4, 8); return; }
      if (t < S.gustAt[key]) return;
      S.gustAt[key] = t + sim.rng.range(8, 14);
      S.gusts.push({ G, at: t + 1.2, pass: P.id });
      sim.emit({ e: 'fx', k: 'gust', x: G.x, z: G.z, dx: G.dx, dz: G.dz, r: G.r });
    });
    K.lanes.forEach((L, i) => {
      const key = P.id + i;
      // the first time you come near one, a word about it
      for (const p of here) {
        if (Math.hypot(p.x - L.x, p.z - L.z) > 15 || p.rockTold) continue;
        p.rockTold = true;
        sim.toast(p, 'Loose rock hangs over the trail here. When a red ring shows, step out of it', 'warn');
      }
      if (!here.some((p) => Math.hypot(p.x - L.x, p.z - L.z) < 24)) return;
      if (!(S.laneAt[key] > 0)) { S.laneAt[key] = t + sim.rng.range(3, 7); return; }
      if (t < S.laneAt[key]) return;
      S.laneAt[key] = t + sim.rng.range(7, 12);
      hazards.rockfall(sim, L.x + sim.rng.range(-1.5, 1.5), L.z + sim.rng.range(-1.5, 1.5), L.r, 1.4, 0.18);
    });
  }
  // gusts land: a shove downhill, unless you hold on behind a lee stone
  if (S.gusts.length) {
    S.gusts = S.gusts.filter((g) => {
      if (g.at > t) return true;
      const G = g.G;
      for (const p of sim.players) {
        if (p.dead || p.inst || Math.hypot(p.x - G.x, p.z - G.z) > G.r) continue;
        if (p.rootT > 0 || p.iframes > 0) continue;
        if (G.lee.some(([x, z]) => Math.hypot(p.x - x, p.z - z) < 2.5)) continue;
        shove(sim, p, G.dx * 3.5, G.dz * 3.5);
        p.chill = Math.min(1, (p.chill || 0) + 0.1);
        sim.toast(p, 'The wind knocks you back down the trail. Stand behind a big flat stone to hold on', 'warn');
      }
      return false;
    });
  }
  // the beacon channel
  for (const p of sim.players) {
    const B = p.beaconing;
    if (!B) continue;
    if (p.dead || (p.lastHit ?? -1) > B.from || Math.hypot(p.x - B.x, p.z - B.z) > AREA_R + 1) {
      p.beaconing = null;
      if (!p.dead) sim.toast(p, 'The beacon did not catch', 'warn');
      continue;
    }
    if (t < B.at) continue;
    p.beaconing = null;
    const st = S.beacons[B.pass];
    st.until = t + BEACON_TIME; st.cd = t + (sim.season?.raid ? BEACON_CD_RAID : BEACON_CD); st.by = p.name;
    const P = PASSES.find((x) => x.id === B.pass);
    sim.feedLine(`${p.name}: ${PASS_TEXT.beacon(P?.name || 'pass')}`, 'objective');
    sim.emit({ e: 'fx', k: 'firelit', x: B.x, z: B.z, id: -1 });
  }
}

// ── once per live heir per tick ───────────────────────────────────────
export function tickPlayer(sim, p) {
  if (!sim.world.passKit) return;
  init(sim);
  let c = p.chill || 0;
  const at = where(p);
  const hut = at ? kitOf(sim, at.pass.id)?.bothies.find((b) => Math.hypot(b.x - p.x, b.z - p.z) < BOTHY_R) : null;
  if (hut) {
    c -= BOTHY_THAW * DT;
    if (!p.dead && p.hp < p.maxHp && sim.time - p.inCombat > 4) p.hp = Math.min(p.maxHp, p.hp + p.maxHp * BOTHY_HEAL * DT);
    if (p.hutAt !== hut) { p.hutAt = hut; sim.toast(p, 'The bothy: out of the wind. You warm up and mend while you stay', 'good'); }
  } else if (p.hutAt && !kitOf(sim, at?.pass.id)?.bothies.some((b) => Math.hypot(b.x - p.x, b.z - p.z) < BOTHY_R + 4)) p.hutAt = null;
  const warm = fires.near(sim, p.x, p.z, fires.FIRE_WARM_R);
  if (warm.length) c -= (Math.max(...warm.map((f) => f.warm)) / 100) * DT;
  else if (!at) c -= OFF_THAW * DT;
  else if (!hut) {
    // fury keeps the cold out while it burns
    if (!(p.furyUntil > sim.time)) {
      let rate = CHILL_RATE[stretchOf(at)] * weather(sim);
      // wading a beck soaks you (the footbridge keeps your feet dry; a frozen beck is ice)
      const wet = beckAt(p.x, p.z) > 0.2 && !onBeckBridge(p.x, p.z) && !onIce(sim, at.pass, p.x, p.z);
      if (wet) { rate *= 2; slowFor(sim, p, 0.7, 0.3); }
      c += rate * (1 - (p.gearWarm || 0)) * DT;
    }
    // ice wants grip
    if (!p.gearGrip && onIce(sim, at.pass, p.x, p.z)) slowFor(sim, p, 0.75, 0.3);
  }
  c = Math.max(0, Math.min(1, c));
  p.chill = c;
  if (c >= CHILLED && p.ap < p.maxAp) {
    // the AP refills a fifth slower
    const calm = sim.time - p.inCombat > 4;
    const rate = (calm ? 9 : 4) * (1 + 0.25 * (p.boons?.wellspring || 0)) * (p.apRegen || 1);
    p.ap = Math.max(0, p.ap - 0.2 * rate * DT);
  }
  if (c >= NUMB) {
    slowFor(sim, p, 0.85, 0.3);
    if (p.atkCd > 0) p.atkCd += 0.15 * DT;
  }
  if (c >= FROSTBITTEN) {
    const amt = p.maxHp * 0.015 * DT;
    if (p.hp > amt + 1) p.hp -= amt;
    else damage(sim, null, p, amt + 1, { raw: true, cold: true });
  }
}

// ── blows ─────────────────────────────────────────────────────────────
export function onBlow(sim, src, byP, tgt, amt, o) {
  void sim; void byP; void amt; void o;
  if (!src || src.t !== 'm' || !tgt || tgt.t !== 'p' || tgt.dead) return;
  const ch = MONSTERS[src.type]?.chill;
  if (ch) tgt.chill = Math.min(1, (tgt.chill || 0) + ch * (1 - (tgt.gearWarm || 0)));
}

// ── monster behaviours ────────────────────────────────────────────────
/** @type {Record<string, any>} */
export const SPECIAL = {
  // goats graze; struck, they butt you downhill
  neutral: {
    onHit(sim, m, tgt) {
      void m;
      if (tgt.t !== 'p' || tgt.rootT > 0) return;
      const at = passAt(tgt.x, tgt.z);
      if (!at || at.d > 0.5) return;
      const dir = downhillAt(at.pass, tgt.x, tgt.z);
      shove(sim, tgt, dir.dx * 3, dir.dz * 3);
    },
  },
  // one wolf finds you, the pack comes
  pack: {
    think(sim, m) {
      if (m.spawn?.hpMul && !m.mulDone) { m.mulDone = true; m.maxHp = Math.round(m.maxHp * m.spawn.hpMul); m.hp = m.maxHp; m.rname = m.spawn.named; }
      if (m.target != null && !m.howled) {
        m.howled = true;
        for (const o of sim.near(m.x, m.z, 15)) {
          if (o === m || o.t !== 'm' || o.type !== 'frost_wolf' || o.dead || o.ally || o.target != null) continue;
          o.target = m.target; o.threat = { ...m.threat }; o.howled = true;
        }
        sim.emit({ e: 'fx', k: 'howl', x: m.x, z: m.z });
      }
      if (m.target == null) m.howled = false;
      return false;
    },
    onKill(sim, m, p) {
      if (m.spawn?.named === 'Old Greymuzzle' && p) {
        quests.onDeed(sim, p, 'crook');
        sim.toast(p, "Under the old wolf's bedding: a shepherd's crook", 'good');
      }
    },
  },
  // the Tor's keeper: a stone by day; awake, the Grey Man's dread throws you back
  sleeper: {
    think(sim, m, d) {
      if (!d.dread || m.dead) return false;
      const f = m.hp / m.maxHp;
      const step = f <= 0.3 ? 2 : f <= 0.6 ? 1 : 0;
      if (step > (m.dreadStep || 0)) {
        m.dreadStep = step;
        for (const e of sim.near(m.x, m.z, 12)) {
          if (e.t !== 'p' || e.dead) continue;
          const dx = e.x - m.x, dz = e.z - m.z, l = Math.hypot(dx, dz) || 1;
          shove(sim, e, (dx / l) * 4, (dz / l) * 4);
          slowFor(sim, e, 0.6, 2);
          sim.toast(e, 'Dread takes your legs out from under you', 'warn');
        }
        sim.emit({ e: 'fx', k: 'slam', x: m.x, z: m.z, r: 12 });
      }
      if (f > 0.99) m.dreadStep = 0;
      return false;
    },
    onKill(sim, m, p) {
      if (!p) return;
      eco.keeperTrophy(sim, p, m.type, m.level, 0.12);
      sim.feedLine(`${p.name} brought down ${MONSTERS[m.type].name}`, 'boss');
    },
  },
};

// ── where a fallen heir wakes ─────────────────────────────────────────
/**
 * A heir knocked down on their own pass (above the snowline, where the fall
 * is "fallen, not slain") wakes at the Bothy fire at the foot, wounded; the
 * bag stays up on the snow. Elsewhere: null (the sim's own rule).
 * @returns {{x:number, z:number, name:string}|null}
 */
export function wakeAt(sim, p) {
  if (p.inst) return null;
  const at = passAt(p.x, p.z);
  if (!at || at.d > 20 || at.pass.faction !== p.faction) return null;
  const bothy = kitOf(sim, at.pass.id)?.fires.find((f) => f.at === 'foot');
  if (!bothy) return null;
  return { x: bothy.x + sim.rng.range(-1.2, 1.2), z: bothy.z + sim.rng.range(1.5, 2.5), name: bothy.name };
}

// ── what a heir can do here ───────────────────────────────────────────
/** The pass action a heir standing at p can take: [label, k, id] or null. */
export function actionHere(sim, p) {
  const at = where(p);
  if (!at) return null;
  const K = kitOf(sim, at.pass.id);
  if (!K) return null;
  const own = at.pass.faction === p.faction;
  const dist = (o) => (o ? Math.hypot(o.x - p.x, o.z - p.z) : Infinity);
  if (own && dist(K.places.beacon) < AREA_R) return ['Light the beacon', 'beacon', 0];
  if (dist(K.places.cairn) < AREA_R) return ['Raise a stone', 'cairn', 0];
  if (own && dist(K.places.gate) < AREA_R) return ['Shut the gate', 'gate', 0];
  for (const c of K.climbers) if (dist(c) < SEARCH_R) return ['Search the climber', 'search', c.id];
  if (dist(K.places.nest) < SEARCH_R) return ['Search the nest', 'search', NEST];
  return null;
}

/** @returns {Record<string, any>} */
export function view(sim, p) {
  if (!sim.world.passKit) return {};
  const S = init(sim);
  /** @type {Record<string, any>} */
  const o = {};
  if (p.chill > 0.005) o.ch = Math.round(p.chill * 100);
  const gu = S.gusts.filter((g) => Math.hypot(g.G.x - p.x, g.G.z - p.z) < 40).map((g) => [g.G.x, g.G.z, g.G.dx, g.G.dz, g.G.r, Math.max(0, Math.round((g.at - sim.time) * 10) / 10)]);
  if (gu.length) o.gu = gu;
  const pa = actionHere(sim, p);
  if (pa) o.pa = pa;
  if (p.beaconing) o.lg = Math.min(1, (sim.time - p.beaconing.from) / BEACON_CHANNEL);
  // the beacon of your own pass, while it burns: enemy heirs on your side's ground
  const P = PASSES.find((x) => x.faction === p.faction);
  const B = P && S.beacons[P.id];
  if (B && B.until > sim.time) {
    o.bcl = Math.ceil(B.until - sim.time);
    o.bc = [];
    for (const e of sim.players) {
      if (e.dead || e.faction === p.faction || e.inst) continue;
      if (relZone(p.faction, e.z) <= 1) o.bc.push([Math.round(e.x), Math.round(e.z)]);
    }
  }
  return o;
}

/** The 'area' command. @returns {any} */
export function command(sim, p, cmd) {
  const k = cmd?.k;
  if (!['beacon', 'cairn', 'gate', 'search'].includes(k)) return null;
  if (!sim.world.passKit) return { ok: false, msg: 'Nothing to do here' };
  const S = init(sim);
  const pa = actionHere(sim, p);
  if (!pa || pa[1] !== k || (k === 'search' && cmd.id != null && pa[2] !== cmd.id)) return { ok: false, msg: 'Nothing to do here' };
  const at = /** @type {any} */ (where(p));
  const P = at.pass, K = kitOf(sim, P.id);
  const done = (p.passDone ||= {});
  const season = sim.season?.n ?? 0;
  if (k === 'beacon') {
    const B = S.beacons[P.id];
    if (B.until > sim.time) return { ok: false, msg: 'The beacon is already burning' };
    if (B.cd > sim.time) return { ok: false, msg: `The pyre is still being rebuilt (${Math.ceil((B.cd - sim.time) / 60)} min)` };
    p.beaconing = { pass: P.id, x: K.places.beacon.x, z: K.places.beacon.z, from: sim.time, at: sim.time + BEACON_CHANNEL };
    return { ok: true, msg: 'Lighting the beacon…' };
  }
  if (k === 'cairn') {
    quests.onDeed(sim, p, 'stone');
    const key = `cairn:${P.id}:${season}`;
    if (done[key]) return { ok: false, msg: 'You already raised a stone here this season' };
    done[key] = 1;
    if (p.ledger) p.ledger.summits = (p.ledger.summits || 0) + 1;
    sim.grantXp(p, xpToNext(Math.min(p.level, 24)) * 0.1);
    sim.emit({ e: 'fx', k: 'cairn', x: K.places.cairn.x, z: K.places.cairn.z });
    return { ok: true, msg: `You raise a stone on the summit cairn of ${P.name}` };
  }
  if (k === 'gate') {
    quests.onDeed(sim, p, 'gate');
    return { ok: true, msg: 'The fold gate creaks shut. Hoofprints lead up toward the scree.' };
  }
  // search: the raven's nest, or a frozen climber
  if (pa[2] === NEST) {
    const key = `nest:${P.id}:${season}`;
    if (done[key]) return { ok: false, msg: 'The ravens have nothing more for you this season' };
    done[key] = 1;
    eco.rewardGear(sim, p, p.level, 1);
    return { ok: true, msg: PASS_TEXT.nest };
  }
  const who = PASS_TEXT.climbers[pa[2]] || PASS_TEXT.climbers[2];
  if (pa[2] === 0) quests.onDeed(sim, p, 'ned');
  return { ok: true, msg: who.line };
}

/** Bots: go and stand by a fire when the cold bites. @returns {boolean} */
export function botBrain(sim, p, B) {
  void B;
  if (!((p.chill || 0) > 0.6) || p.target != null) return false;
  const f = fires.closest(sim, p.x, p.z, 80);
  if (!f) return false;
  const d = Math.hypot(f.x - p.x, f.z - p.z);
  if (fires.isLit(sim, f) ? d < 3 : d <= fires.FIRE_REACH) {
    p.moveTo = null;
    if (!fires.isLit(sim, f) && !p.lighting) fires.light(sim, p, f.id);
    return true;
  }
  p.moveTo = { x: f.x, z: f.z };
  return true;
}
