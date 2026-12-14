// @ts-check
// Lineage and the Ledger: heir naming, valor, epitaphs and honors.
// Pure functions so they are trivially testable and reusable server-side.
import { FACTION_INFO, enemyOf, ZONES } from '../constants.js';
import { MONSTERS, FAMILY_NAMES } from '../data/monsters.js';

/** @type {[number, string][]} */
const ROMAN = [
  [1000, 'M'], [900, 'CM'], [500, 'D'], [400, 'CD'], [100, 'C'], [90, 'XC'],
  [50, 'L'], [40, 'XL'], [10, 'X'], [9, 'IX'], [5, 'V'], [4, 'IV'], [1, 'I'],
];

export function roman(n) {
  let out = '';
  let v = Math.max(1, Math.floor(n));
  for (const [k, s] of ROMAN) while (v >= k) { out += s; v -= k; }
  return out;
}

export const heirName = (given, gen) => `${given} ${roman(gen)}`;

/**
 * Valor of a player kill: rewards punching up, makes farming low levels
 * nearly worthless. 1.0 for an even fight.
 */
export function valorFor(killerLvl, victimLvl) {
  const gap = victimLvl - killerLvl;
  if (gap <= -8) return 0.1;
  return Math.max(0.1, Math.min(4, 1 + gap / 5));
}

/** Fresh ledger record for a new heir. */
export function newLedger(house, gen, season, time, level) {
  return {
    heir: heirName(house.given, gen),
    given: house.given,
    gen,
    house: house.name,
    houseId: house.id,
    faction: house.faction,
    season,
    born: time,
    died: null,
    level,
    peak: level,
    kills: { gorb: 0, beast: 0, undead: 0, boss: 0 },
    pk: 0,
    valor: 0,
    falls: 0,
    pile: 0,
    /** Player victims in the final 60s before death: [{name, level}] */
    lastStand: [],
    cause: null,
    killer: null,
    zone: null,
    bestKill: null,
    firstSight: null,
    shrineTime: 0,
    caps: 0,
    bastions: 0,
    bossKills: 0,
    gold: 0,
    crafted: 0,
    // rev10: fires lit, summits reached, deepest monster level met below, fell in a cave's deep hall with fury burning
    fires: 0,
    summits: 0,
    deepest: 0,
    deepBlaze: 0,
    status: 'alive',
    epitaph: '',
  };
}

export const monsterKills = (L) => L.kills.gorb + L.kills.beast + L.kills.undead + L.kills.boss;

function fmtLife(sec) {
  if (sec < 90) { const n = Math.max(1, Math.round(sec)); return `${n} second${n === 1 ? '' : 's'}`; }
  const m = Math.round(sec / 60);
  if (m < 90) return `${m} minute${m === 1 ? '' : 's'}`;
  const h = Math.floor(m / 60);
  return `${h}h ${m % 60}m`;
}

const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;

/** "550 gorbs, 31 beasts and 9 wights" */
function monsterPhrase(L) {
  const parts = [];
  for (const fam of ['gorb', 'beast', 'undead']) {
    const n = L.kills[fam];
    if (n > 0) parts.push(plural(n, FAMILY_NAMES[fam][0], FAMILY_NAMES[fam][1]));
  }
  if (L.kills.boss) parts.push(L.kills.boss === 1 ? 'the Gorb Mother herself' : `the Gorb Mother ${L.kills.boss} times`);
  if (!parts.length) return '';
  if (parts.length === 1) return parts[0];
  return parts.slice(0, -1).join(', ') + ' and ' + parts[parts.length - 1];
}

/**
 * Writes the line the memorial carries. Death is the end of a chapter, not of
 * the story, so the epitaph says how the heir lived as much as how they fell.
 */
export function epitaph(L, now) {
  const foes = FACTION_INFO[enemyOf(L.faction)].plural;
  const lived = fmtLife(((L.died ?? now) - L.born));
  const s = [];
  const mk = monsterPhrase(L);
  const pkStr = L.pk ? plural(L.pk, FACTION_INFO[enemyOf(L.faction)].single.toLowerCase(), foes) : '';
  if (mk && pkStr) s.push(`Slew ${mk}, and ${pkStr}, in ${lived}.`);
  else if (mk) s.push(`Slew ${mk} in ${lived}${L.status === 'retired' ? '' : ', and never drew enemy blood'}.`);
  else if (pkStr) s.push(`Slew ${pkStr} in ${lived}.`);
  else s.push(`Walked the valley for ${lived}.`);

  if (L.pk) {
    const deaths = L.status === 'slain' ? 1 : 0;
    s.push(deaths ? `${L.pk} to one.` : `${L.pk} to none.`);
  }

  if (L.status === 'retired') {
    s.push(L.pk ? 'Lived to fight another day.' : 'Lived to fight another day, and never saw a ' + FACTION_INFO[enemyOf(L.faction)].single + '.');
    return s.join(' ');
  }
  // rev10: the mountain and the deep
  if (L.summits) s.push(L.summits > 1 ? `Raised ${L.summits} stones on the summit cairn.` : 'Raised a stone on the summit cairn.');
  if (L.deepest >= 20) s.push('Went down to the deep halls.');
  if ((L.fires || 0) >= 5) s.push('Kept the mountain fires.');
  if (L.status !== 'slain') return s.join(' ');

  const where = L.zone != null ? ZONES[L.zone].name : 'the valley';
  const k = L.killer;
  const stand = L.lastStand || [];
  let death = '';
  if (k && k.kind === 'player') {
    const nobody = k.level <= L.level - 7;
    if (stand.length >= 2) {
      const lv = stand.map((v) => v.level);
      const same = lv.every((x) => x === lv[0]);
      const who = same ? `${plural(stand.length, 'level-' + lv[0], 'level-' + lv[0] + 's')}` : `${stand.length} ${foes} (levels ${lv.join(', ')})`;
      death = `Killed by ${nobody ? 'a level-' + k.level + ' nobody' : k.name + ', level ' + k.level}, after cutting down ${who} who came at once.`;
    } else if (nobody) {
      death = `Felled by ${k.name}, a level-${k.level} nobody, in ${where}.`;
    } else {
      death = `Fell to ${k.name} (level ${k.level}) in ${where}.`;
    }
  } else if (k && k.kind === 'monster') {
    death = `Taken by ${k.name.startsWith('The') ? k.name.replace('The', 'the') : 'a ' + k.name} (level ${k.level}) in ${where}.`;
  } else if (k && k.kind === 'ward') {
    death = `Struck down by the ${k.name} in ${where}.`;
  } else {
    death = `Lost in ${where}.`;
  }
  if (L.pile >= 5) s.unshift(`Died atop a pile of ${L.pile}.`);
  s.push(death);
  if (L.deepBlaze && L.blaze) s.push(`Went down into the dark in a blaze of ${L.blaze}.`);
  else if (L.blaze) s.push(`Went out in a blaze of ${L.blaze}.`);
  return s.join(' ');
}

/**
 * Honors: named titles instead of a #1. Computed from every record of the
 * season. Each returns the winning record (or null) and the value shown.
 */
export const HONORS = [
  { key: 'pile', name: 'Atop the Pile', desc: 'Largest last stand', val: (L) => (L.status === 'slain' ? L.pile : 0), fmt: (v) => `${v} in the final fight` },
  { key: 'line', name: 'Held the Line', desc: 'Longest time holding shrines', val: (L) => L.shrineTime, fmt: (v) => `${Math.round(v / 60)} min on the stones` },
  { key: 'giant', name: 'Giant Slayer', desc: 'Felled a foe the most levels above them', val: (L) => L.bestKill?.gap ?? 0, fmt: (v) => `${v} levels up` },
  { key: 'ledger', name: 'The Long Ledger', desc: 'Best kills-to-deaths (3+ kills)', val: (L) => (L.pk >= 3 ? L.pk / (L.status === 'slain' ? 1 : 0.5) : 0), fmt: (v, L) => `${L.pk} to ${L.status === 'slain' ? 'one' : 'none'}` },
  { key: 'lived', name: 'Lived to Fight Another Day', desc: 'Most player kills without dying', val: (L) => (L.status !== 'slain' ? L.pk : 0), fmt: (v) => `${v} kills, still breathing` },
  { key: 'quiet', name: 'Never Saw Them Coming', desc: 'Highest level before first seeing the enemy', val: (L) => L.firstSight ?? (L.peak >= 6 ? L.peak : 0), fmt: (v) => `level ${v} before first contact` },
  { key: 'breach', name: 'Breaker of Bastions', desc: 'Most bastion breaches', val: (L) => L.bastions, fmt: (v) => `${v} breach${v === 1 ? '' : 'es'}` },
  { key: 'mother', name: 'Motherbane', desc: 'Struck the Gorb Mother down', val: (L) => L.bossKills, fmt: (v) => `${v} kill${v === 1 ? '' : 's'}` },
  { key: 'reaper', name: 'Gorb-Reaper', desc: 'Most monsters slain', val: (L) => monsterKills(L), fmt: (v) => `${v} slain` },
];

/** @param {any[]} records */
export function computeHonors(records) {
  return HONORS.map((h) => {
    let best = null, bestV = 0;
    for (const L of records) {
      const v = h.val(L);
      if (v > bestV) { bestV = v; best = L; }
    }
    return best
      ? { key: h.key, name: h.name, desc: h.desc, heir: best.heir, house: best.house, faction: best.faction, status: best.status, value: h.fmt(bestV, best) }
      : { key: h.key, name: h.name, desc: h.desc, heir: null };
  });
}

/** Renown a House earns from an heir's finished life. */
export function renownFor(L) {
  return Math.round(L.peak * 2 + monsterKills(L) / 8 + L.valor * 6 + L.caps * 3 + L.bastions * 15 + L.bossKills * 20 + (L.status === 'retired' ? 20 : 0) + (L.deepBlaze ? 5 : 0));
}

export const monsterLabel = (type) => MONSTERS[type]?.name ?? type;

/**
 * An item's own history: every kill made with it, and the great ones by name
 * for items that carry a name (heirlooms and chain prizes). `ck` counts the
 * current carrier's kills and is folded into the carrier list when it passes.
 */
export function markKill(it, carrier, deed = null) {
  if (!it) return;
  it.kc = (it.kc || 0) + 1;
  it.ck = (it.ck || 0) + 1;
  if (deed && it.hn) {
    (it.hd ||= []).push({ n: carrier, d: deed });
    if (it.hd.length > 8) it.hd.shift();
  }
}
