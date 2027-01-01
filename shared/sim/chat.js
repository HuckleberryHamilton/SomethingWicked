// @ts-check
// Chat: Say (those near you, either side), Kin (your whole faction), Party
// and Valley (everyone, Witch or Hunter; bots never use it, so an answer there
// is a real player). Text is cleaned, word-filtered and rate-limited here, in the sim, so
// the server and the offline valley behave the same. Bot Houses chatter in
// character.
import { INTEREST_RADIUS } from '../constants.js';
import { maskBadWords } from './chatfilter.js';

export const CHANNELS = ['say', 'kin', 'party', 'valley'];
const MAX_LEN = 140;
/** a small token bucket per heir: 4 lines at once, one more every 2.5 s */
const BURST = 4, REFILL = 2.5;

/**
 * Clean a line: no control or invisible formatting characters (bidi
 * overrides, zero-widths), single spaces, at most 140 characters.
 * @param {any} s
 */
export function cleanText(s) {
  if (typeof s !== 'string') return '';
  return s.normalize('NFC')
    .replace(/\s+/g, ' ')
    .replace(/[\p{Cc}\p{Cf}\p{Co}\p{Cn}]/gu, '')
    .replace(/ {2,}/g, ' ')
    .trim()
    .slice(0, MAX_LEN);
}

/** Say something. Returns a reply for the sender. `hush`: only the speaker hears it (a shadow mute, server/strikes.js). */
export function say(sim, p, ch, text, hush = false) {
  if (!CHANNELS.includes(ch)) return { ok: false, msg: 'No such channel' };
  // listed words are masked before the line reaches anyone (see chatfilter.js)
  const msg = maskBadWords(cleanText(text));
  if (!msg) return { ok: false };
  const t = sim.time;
  const b = (p.chatB ||= { tokens: BURST, at: t, last: '', lastAt: -99 });
  b.tokens = Math.min(BURST, b.tokens + (t - b.at) / REFILL);
  b.at = t;
  if (b.tokens < 1) return { ok: false, msg: 'Slow down: the valley is listening' };
  if (msg === b.last && t - b.lastAt < 10) return { ok: false, msg: 'You just said that' };
  b.tokens -= 1; b.last = msg; b.lastAt = t;
  const ev = { e: 'chat', ch, from: p.name, fid: p.id, fac: p.faction, house: p.house.name, msg };
  if (hush && (ch !== 'party' || sim.partyMembers(p).length > 1)) sim.emit({ ...ev, to: p.id });
  else if (ch === 'say') sim.emit({ ...ev, x: p.x, z: p.z, r: INTEREST_RADIUS });
  else if (ch === 'kin') sim.emit({ ...ev, all: true, only: p.faction });
  else if (ch === 'valley') sim.emit({ ...ev, all: true });
  else {
    const party = sim.partyMembers(p);
    if (party.length < 2) return { ok: false, msg: 'You are not in a party' };
    for (const m of party) sim.emit({ ...ev, to: m.id });
  }
  return { ok: true };
}

// ── bot chatter ────────────────────────────────────────────────────────
const LINES = {
  greet: ['Well met, {n}.', 'Walk safe out there.', 'Mind the frontier, {n}.', 'Good hunting.', 'The hearth is warm if you need it.', 'Bless your line.'],
  contested: ['Eyes up. This is where heirs die.', 'Hold the stones!', 'They’re coming over the ridge.', 'For the House!', 'Stay together, stay alive.', 'I can smell silver. Hunters close.', 'I can smell hexes. Witches close.'],
  raid: ['Raid Night! To the shrines!', 'Two shrines and the bastion falls. Move!', 'Light the fires, it’s Raid Night.', 'Don’t fight alone tonight.'],
  delve: ['There’s a delve open nearby. Anyone?', 'Went below. Came back. Mostly.', 'The crypts are cold this season.', 'Glade’s open. Bring a lantern.'],
  idle: ['Anyone selling moonshard?', 'Need ore for the forge.', 'My grandmother died in the Ashen Waste. So did her mother.', 'Who keeps leaving gorb gel on the well?', 'The Mother stirs. I can feel it in my teeth.', 'Heather’s in bloom on Gibbet Moor.', 'The Mirefen took my boots again.', 'Three heirs this season. Three.', 'Watch the rivers, they slow you right down.', 'Anyone found the Nine Maidens yet?'],
  witch: ['Hexfire solves most problems.', 'The coven remembers.', 'Moon’s high. Good night for it.'],
  hunter: ['Keep your bolts silvered.', 'The Lodge pays for witch-hats.', 'Steady hands, steady aim.'],
};

/** Now and then, a bot says something fitting. Cheap: one roll per bot every few seconds. */
export function botChatter(sim, p) {
  const t = sim.time;
  if (t < (sim.chatQuiet || 0) || t - (p.chatAt || -999) < 90) return;
  if (!sim.rng.chance(0.004)) return;
  let pool, ch = 'kin';
  const se = sim.season;
  if (se.raid && p.rel >= 1) pool = LINES.raid;
  else if (p.rel >= 2) { pool = LINES.contested; ch = sim.rng.chance(0.5) ? 'say' : 'kin'; }
  else {
    const near = [...sim.players].find((o) => o !== p && o.human && !o.dead && o.faction === p.faction && Math.hypot(o.x - p.x, o.z - p.z) < 12);
    if (near && sim.rng.chance(0.5)) { pool = LINES.greet.map((l) => l.replace('{n}', near.name)); ch = 'say'; }
    else if (sim.delves && sim.delves.size && sim.rng.chance(0.15)) pool = LINES.delve;
    else pool = sim.rng.chance(0.3) ? LINES[p.faction] : LINES.idle;
  }
  p.chatAt = t;
  // keep the whole valley from talking over itself
  sim.chatQuiet = t + sim.rng.range(12, 30);
  say(sim, p, ch, sim.rng.pick(pool));
}
