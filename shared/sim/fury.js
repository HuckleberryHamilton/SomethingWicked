// @ts-check
// Fury: Wrath for witches, Zeal for hunters.
//
// A second ribbon on the vial card fills as the heir fights: every blow they
// land, every kill, and every hit they take. Once it is full the heir can
// unleash it for twenty seconds of mayhem (thirty in the blaze of glory, at
// level 24 and 25): harder and faster blows, cooldowns that run quicker, AP
// that refills, and each side's own gift.
//
// - Wrath opens with a ring of witchfire that roots everything near; then
//   every blow sets the foe burning and drinks a little life back.
// - Zeal opens with a volley of silver at every foe in sight and shakes off
//   roots, rot and beguiling; then every shot is echoed by a second bolt at
//   another foe nearby, and blows land on you a little softer.
//
// The ribbon wakes at level 5. It cools off slowly once the fighting stops,
// and it does not fill while it is being spent. An heir who falls in the
// blaze of glory with Wrath or Zeal burning is remembered for it.
import { DT } from '../constants.js';
import { damage, outgoing, hostile, fire, heal, addDot } from './combat.js';

export const FURY_MAX = 100;
/** The level the ribbon wakes at. */
export const FURY_LVL = 5;
/** The blaze of glory: the last two levels of a season's heir. */
export const BLAZE_LVL = 24;
/** Seconds of mayhem, and in the blaze of glory. */
export const FURY_DUR = 20;
export const BLAZE_DUR = 30;
/** Seconds without a fight before the ribbon starts to cool, and how fast it cools (per second). */
export const CALM = 6;
export const COOL = 2;
/**
 * What fills the ribbon. About a minute of steady fighting fills it.
 * hit/crit: a blow you land; kill/elite/keeper/heir: the blow that kills;
 * taken: per whole health bar of hits taken; pet: your creatures' blows count this much.
 */
export const GAIN = { hit: 0.6, crit: 0.4, kill: 3, elite: 8, keeper: 15, heir: 15, taken: 20, pet: 0.5, blaze: 1.5 };

/** Each side's fury. dmg against monsters, pvp against heirs; haste on attacks; cd: extra cooldown speed. */
export const FURY = {
  witch: { key: 'wrath', name: 'Wrath', dmg: 0.3, pvp: 0.15, haste: 0.25, cd: 0.5, ap: 6, burn: 0.25, leech: 0.08, ring: { r: 5.5, mult: 2.2, root: 1 } },
  hunter: { key: 'zeal', name: 'Zeal', dmg: 0.3, pvp: 0.15, haste: 0.25, cd: 0.5, ap: 6, ward: 0.15, echo: 0.6, volley: { r: 9, n: 6, mult: 1.8 } },
};

/** @param {any} p */
export const furyOf = (p) => FURY[p.faction] || FURY.witch;
/** Is the heir's fury burning right now? */
export const furious = (sim, p) => !!p && p.t === 'p' && p.furyUntil > sim.time;
/** Seconds of mayhem this heir gets. */
export const furyDur = (p) => (p.level >= BLAZE_LVL ? BLAZE_DUR : FURY_DUR);

/** Add to the ribbon (nothing while it is asleep, burning, or the heir is dead). */
export function gain(sim, p, amt) {
  if (!p || p.t !== 'p' || p.dead || !(amt > 0) || p.level < FURY_LVL || furious(sim, p)) return;
  p.fury = Math.min(FURY_MAX, (p.fury || 0) + amt * (p.level >= BLAZE_LVL ? GAIN.blaze : 1));
}

/** Every tick: the mayhem runs its course, or a ribbon left alone cools. */
export function tick(sim, p) {
  if (p.level < FURY_LVL) { p.fury = 0; return; }
  const t = sim.time;
  if (p.furyUntil > t) {
    const F = furyOf(p);
    // cooldowns run quicker and AP keeps coming
    const k = F.cd * DT;
    for (let i = 0; i < p.cds.length; i++) p.cds[i] = Math.max(0, p.cds[i] - k);
    for (const key in p.spare) p.spare[key] -= k;
    p.ap = Math.min(p.maxAp, p.ap + F.ap * DT);
    return;
  }
  if (p.furyUntil) { p.furyUntil = 0; p.furyDur = 0; }
  if (p.fury > 0 && t - Math.max(p.inCombat, p.lastHit) > CALM) {
    p.fury = Math.max(0, p.fury - COOL * (p.level >= BLAZE_LVL ? 0.5 : 1) * DT);
  }
}

/** Foes in a circle the heir may hurt, bastions included. */
function foesNear(sim, p, x, z, r) {
  const out = sim.near(x, z, r + 1).filter((e) => e !== p && hostile(sim, p, e) && Math.hypot(e.x - x, e.z - z) <= r + (e.r || 0.5));
  for (const b of sim.bastions) if (hostile(sim, p, b) && Math.hypot(b.x - x, b.z - z) <= r + b.r) out.push(b);
  return out;
}

/** Spend a full ribbon. */
export function unleash(sim, p) {
  if (!p || p.dead || p.level < FURY_LVL || furious(sim, p)) return { ok: false };
  if ((p.fury || 0) < FURY_MAX) return { ok: false };
  const F = furyOf(p);
  const t = sim.time;
  const dur = furyDur(p);
  p.fury = 0;
  p.furyUntil = t + dur;
  p.furyDur = dur;
  p.inCombat = t;
  p.lastAct = t;
  p.ledger.furies = (p.ledger.furies || 0) + 1;
  // the blaze of glory opens with full AP
  if (p.level >= BLAZE_LVL) p.ap = p.maxAp;
  if (F.ring) {
    // Wrath: a ring of witchfire that roots everything caught in it
    for (const e of foesNear(sim, p, p.x, p.z, F.ring.r)) {
      const o = outgoing(sim, p, e, p.power * F.ring.mult, true);
      damage(sim, p, e, o.amt, { crit: o.crit });
      if (e.t !== 'b') e.rootT = Math.max(e.rootT || 0, F.ring.root);
    }
    sim.emit({ e: 'fx', k: F.key, id: p.id, x: p.x, z: p.z, r: F.ring.r });
  } else {
    // Zeal: shake off what holds you, then silver for every foe in sight
    p.rootT = 0; p.beguileT = 0; p.dots = [];
    const foes = foesNear(sim, p, p.x, p.z, F.volley.r).sort((a, b) => Math.hypot(a.x - p.x, a.z - p.z) - Math.hypot(b.x - p.x, b.z - p.z));
    for (const e of foes.slice(0, F.volley.n)) fire(sim, p, e, p.power * F.volley.mult, 'silver', { ability: true });
    sim.emit({ e: 'fx', k: F.key, id: p.id, x: p.x, z: p.z, r: F.volley.r });
  }
  return { ok: true };
}

/** Attacker side: how much harder a furious heir hits. */
export function outMul(sim, p, tgt) {
  if (!furious(sim, p)) return 1;
  const F = furyOf(p);
  return 1 + (tgt && tgt.t === 'p' ? F.pvp : F.dmg);
}

/** How much quicker a furious heir swings or fires. */
export function hasteMul(sim, p) {
  return furious(sim, p) ? 1 + furyOf(p).haste : 1;
}

/** Target side: Zeal takes blows a little softer. */
export function takenMul(sim, tgt) {
  if (!furious(sim, tgt)) return 1;
  return 1 - (furyOf(tgt).ward || 0);
}

/** Zeal: each shot is echoed by a second bolt at another foe near the first. */
export function echo(sim, p, tgt, base) {
  if (!furious(sim, p)) return;
  const F = furyOf(p);
  if (!F.echo) return;
  let best = null, bd = 6;
  for (const e of foesNear(sim, p, tgt.x, tgt.z, 5)) {
    if (e === tgt || e.t === 'b') continue;
    const d = Math.hypot(e.x - tgt.x, e.z - tgt.z);
    if (d < bd) { bd = d; best = e; }
  }
  if (best) fire(sim, p, best, base * F.echo, 'silver');
}

/**
 * A blow has landed (called from damage(), after the health is taken and
 * before a killing blow is dealt with). Fills the ribbons of whoever landed
 * it and whoever took it, lets Wrath burn and drink, and settles what a
 * killing blow does to the victim's own ribbon.
 * @param {any} sim @param {any} src what struck @param {any} byP the heir it counts for, or null
 * @param {any} tgt @param {number} dealt health and shield taken @param {any} o damage options
 */
export function onBlow(sim, src, byP, tgt, dealt, o) {
  if (o.dot || o.thorns) return;
  const lethal = tgt.hp <= 0;
  if (byP && byP !== tgt) {
    if (furious(sim, byP) && byP.faction === 'witch' && tgt.t !== 'b' && dealt > 0) {
      const F = furyOf(byP);
      addDot(tgt, dealt * F.burn, 3, byP);
      heal(sim, byP, dealt * F.leech);
    }
    let amt = GAIN.hit * (src === byP ? 1 : GAIN.pet) + (o.crit ? GAIN.crit : 0);
    if (lethal) amt += tgt.t === 'p' ? GAIN.heir : tgt.boss || tgt.keeper ? GAIN.keeper : tgt.elite ? GAIN.elite : GAIN.kill;
    gain(sim, byP, amt);
  }
  if (tgt.t === 'p' && src && src !== tgt && dealt > 0) {
    if (lethal && !(tgt.boons.second_wind && !tgt.swUsed)) {
      // the blow that fells an heir in the blaze of glory, fury burning, is remembered
      if (furious(sim, tgt) && tgt.level >= BLAZE_LVL) tgt.ledger.blaze = furyOf(tgt).name;
      tgt.fury = 0; tgt.furyUntil = 0; tgt.furyDur = 0;
    } else gain(sim, tgt, (dealt / tgt.maxHp) * GAIN.taken);
  }
}

/** After a killing blow: an heir who lived through it keeps no blaze line. */
export function afterKill(tgt) {
  if (tgt.t === 'p' && !tgt.dead && tgt.ledger?.blaze) delete tgt.ledger.blaze;
}

/**
 * The heir's own fury for the snapshot: fu is how full the ribbon is (0-100),
 * fut the seconds of mayhem left and fud how long it lasts. Nothing at all
 * until the ribbon wakes, so older clients and young heirs carry no extra bytes.
 */
export function furyView(sim, p) {
  if (p.level < FURY_LVL || p.dead) return {};
  const left = Math.max(0, (p.furyUntil || 0) - sim.time);
  const r1 = (v) => Math.round(v * 10) / 10;
  return left > 0 ? { fu: 0, fut: r1(left), fud: p.furyDur || furyDur(p) } : { fu: Math.floor(p.fury || 0) };
}
