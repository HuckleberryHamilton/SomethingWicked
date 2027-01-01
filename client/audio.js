// @ts-check
// Synthesized sound effects: no audio files to download.

let ctx = null;
let enabled = true;
let last = {};

export function setSound(on) { enabled = on; }

/** Must be called from a user gesture once (mobile autoplay rules). */
export function unlockAudio() {
  if (ctx) { if (ctx.state === 'suspended') ctx.resume().catch(() => {}); return; }
  try {
    const AC = window.AudioContext || /** @type {any} */ (window).webkitAudioContext;
    ctx = new AC();
  } catch { ctx = null; }
}

function tone(freq, dur, type = 'sine', vol = 0.12, slide = 0, delay = 0) {
  if (!ctx || !enabled) return;
  const t = ctx.currentTime + delay;
  const o = ctx.createOscillator();
  const g = ctx.createGain();
  o.type = type;
  o.frequency.setValueAtTime(freq, t);
  if (slide) o.frequency.exponentialRampToValueAtTime(Math.max(30, freq + slide), t + dur);
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(vol, t + 0.01);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(g).connect(ctx.destination);
  o.start(t);
  o.stop(t + dur + 0.02);
}

function noise(dur, vol = 0.1, hp = 800) {
  if (!ctx || !enabled) return;
  const n = Math.floor(ctx.sampleRate * dur);
  const buf = ctx.createBuffer(1, n, ctx.sampleRate);
  const d = buf.getChannelData(0);
  for (let i = 0; i < n; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / n);
  const s = ctx.createBufferSource();
  s.buffer = buf;
  const f = ctx.createBiquadFilter();
  f.type = 'highpass';
  f.frequency.value = hp;
  const g = ctx.createGain();
  g.gain.value = vol;
  s.connect(f).connect(g).connect(ctx.destination);
  s.start();
}

/** Throttled so a big fight doesn't become a wall of noise. */
export function sfx(name) {
  if (!ctx || !enabled) return;
  const now = performance.now();
  if (now - (last[name] || 0) < 70) return;
  last[name] = now;
  switch (name) {
    case 'hit': noise(0.06, 0.06, 1400); tone(180, 0.07, 'square', 0.03, -80); break;
    case 'crit': noise(0.1, 0.09, 900); tone(520, 0.12, 'triangle', 0.06, 300); break;
    case 'hurt': tone(140, 0.14, 'sawtooth', 0.05, -60); break;
    case 'cast': tone(440, 0.18, 'triangle', 0.06, 440); break;
    case 'dodge': noise(0.12, 0.05, 2400); break;
    case 'level': [523, 659, 784, 1046].forEach((f, i) => tone(f, 0.22, 'triangle', 0.07, 0, i * 0.08)); break;
    case 'death': tone(220, 0.8, 'sawtooth', 0.07, -170); tone(110, 1.0, 'sine', 0.08, -50, 0.1); break;
    case 'loot': tone(880, 0.08, 'sine', 0.05, 200); tone(1320, 0.1, 'sine', 0.04, 0, 0.06); break;
    case 'ui': tone(660, 0.05, 'sine', 0.035); break;
    case 'raid': [196, 233, 196, 175].forEach((f, i) => tone(f, 0.4, 'sawtooth', 0.05, 0, i * 0.25)); break;
    case 'shrine': tone(392, 0.3, 'triangle', 0.06, 0); tone(587, 0.4, 'triangle', 0.05, 0, 0.12); break;
    case 'gurgle': gurgle(); break;
    case 'chat': tone(740, 0.06, 'sine', 0.025, 120); break;
    case 'portal': tone(330, 0.5, 'sine', 0.05, 330); tone(495, 0.6, 'sine', 0.04, 495, 0.1); break;
    case 'summon': tone(220, 0.25, 'triangle', 0.05, 220); noise(0.2, 0.03, 600); break;
    // rev10: firedamp going up in the Deeps
    case 'blast': noise(0.6, 0.14, 120); tone(70, 0.7, 'sawtooth', 0.08, -30); break;
    // rev23: stones working loose above, then landing
    case 'rumble': noise(1.1, 0.05, 60); tone(58, 1.2, 'sawtooth', 0.035, 14); break;
    case 'rockfall': noise(0.45, 0.13, 90); tone(82, 0.4, 'square', 0.05, -40); noise(0.25, 0.06, 700); break;
    // rev18: a hand bell, struck once and left to ring; a slow song
    case 'bell': tone(659, 1.4, 'sine', 0.07); tone(1318, 0.9, 'sine', 0.035); tone(1772, 0.5, 'sine', 0.02); break;
    case 'lull': [523, 440, 392, 349].forEach((f, i) => tone(f, 0.6, 'sine', 0.05, 0, i * 0.24)); break;
    // rev16: a fallen heir rises: a low breath of earth, then a hollow falling call
    case 'risen': noise(0.5, 0.06, 300); tone(196, 0.9, 'sine', 0.06, -40, 0.15); tone(233, 1.1, 'triangle', 0.04, -70, 0.35); break;
  }
}

/** A potion going down: a run of low bubbly blips, each sliding up. */
function gurgle() {
  if (!ctx) return;
  const n = 5 + Math.floor(Math.random() * 3);
  for (let i = 0; i < n; i++) {
    const f = 150 + Math.random() * 120;
    tone(f, 0.07 + Math.random() * 0.05, 'sine', 0.05 + Math.random() * 0.03, 160 + Math.random() * 220, i * (0.045 + Math.random() * 0.03));
  }
}

// ── ambience and music ──────────────────────────────────────────────
// A bed of wind, a slow drone whose chord darkens toward the middle of the
// valley, crickets at night, drips below ground, and now and then a soft
// plucked phrase. Everything is synthesized and crossfades as you move.

/** Drone chords (Hz) and the scale the plucks draw from, per mood. */
const MOODS = {
  haven: { drone: [73.42, 110, 146.83], scale: [293.66, 329.63, 369.99, 440, 493.88, 587.33], wind: 0.5, pluck: 1 },
  frontier: { drone: [73.42, 110, 130.81], scale: [293.66, 349.23, 392, 440, 523.25], wind: 0.75, pluck: 0.7 },
  contested: { drone: [55, 77.78, 110], scale: [220, 233.08, 277.18, 329.63, 349.23], wind: 1, pluck: 0.4 },
  hinter: { drone: [65.41, 98, 155.56], scale: [261.63, 311.13, 349.23, 392, 466.16], wind: 0.6, pluck: 0.8 },
  delve: { drone: [41.2, 61.74, 82.41], scale: [164.81, 196, 220, 246.94], wind: 0, pluck: 0.35 },
};

let amb = null;
let musicOn = true;
export function setMusic(on) { musicOn = on; if (amb) amb.music.gain.setTargetAtTime(on && enabled ? 1 : 0, ctx.currentTime, 0.5); }

function buildAmbience() {
  const master = ctx.createGain();
  master.gain.value = 0;
  master.connect(ctx.destination);
  // wind: looping noise through a lowpass that breathes
  const len = ctx.sampleRate * 4;
  const buf = ctx.createBuffer(1, len, ctx.sampleRate);
  const d = buf.getChannelData(0);
  let b = 0;
  for (let i = 0; i < len; i++) { b = 0.985 * b + 0.015 * (Math.random() * 2 - 1); d[i] = b * 6; }
  const src = ctx.createBufferSource();
  src.buffer = buf; src.loop = true;
  const wf = ctx.createBiquadFilter(); wf.type = 'lowpass'; wf.frequency.value = 500; wf.Q.value = 0.7;
  const lfo = ctx.createOscillator(); lfo.frequency.value = 0.07;
  const lfoG = ctx.createGain(); lfoG.gain.value = 260;
  lfo.connect(lfoG).connect(wf.frequency);
  const wind = ctx.createGain(); wind.gain.value = 0;
  src.connect(wf).connect(wind).connect(master);
  src.start(); lfo.start();
  // drone: three voices, each a pair of slightly detuned oscillators
  const dlp = ctx.createBiquadFilter(); dlp.type = 'lowpass'; dlp.frequency.value = 420;
  const drone = ctx.createGain(); drone.gain.value = 0;
  dlp.connect(drone).connect(master);
  const voices = [0, 1, 2].map((i) => {
    const g = ctx.createGain(); g.gain.value = [0.05, 0.035, 0.025][i];
    const os = [-3, 3].map((cents) => { const o = ctx.createOscillator(); o.type = i ? 'triangle' : 'sine'; o.detune.value = cents; o.frequency.value = 110; o.connect(g); o.start(); return o; });
    g.connect(dlp);
    return os;
  });
  // music: plucks into a soft echo
  const music = ctx.createGain(); music.gain.value = musicOn ? 1 : 0;
  const delay = ctx.createDelay(1); delay.delayTime.value = 0.42;
  const fb = ctx.createGain(); fb.gain.value = 0.35;
  const dl = ctx.createBiquadFilter(); dl.type = 'lowpass'; dl.frequency.value = 1800;
  music.connect(master); music.connect(delay); delay.connect(dl).connect(fb).connect(delay); dl.connect(master);
  return { master, wind, drone, voices, music, mood: '', night: 0, nextPluck: 0, nextChirp: 0, nextDrip: 0, delve: false };
}

/**
 * Called a few times a second with where the heir is.
 * @param {{band: number, hinter?: boolean, delve?: boolean, night?: number, raid?: boolean, dead?: boolean}} o
 */
export function ambience(o) {
  if (!ctx || ctx.state !== 'running') return;
  if (!amb) amb = buildAmbience();
  const t = ctx.currentTime;
  const mood = o.delve ? 'delve' : o.hinter ? 'hinter' : o.band >= 2 ? 'contested' : o.band === 1 ? 'frontier' : 'haven';
  const M = MOODS[mood];
  amb.master.gain.setTargetAtTime(enabled && !o.dead ? 0.9 : 0, t, 0.8);
  amb.music.gain.setTargetAtTime(musicOn && enabled ? 1 : 0, t, 0.5);
  if (mood !== amb.mood) {
    amb.mood = mood;
    amb.voices.forEach((pair, i) => pair.forEach((osc) => osc.frequency.setTargetAtTime(M.drone[i], t, 2.5)));
  }
  amb.wind.gain.setTargetAtTime(0.05 * M.wind * (o.raid ? 1.4 : 1), t, 1.5);
  amb.drone.gain.setTargetAtTime(o.raid ? 1.4 : 1, t, 2);
  // a phrase every so often: two to four notes, rising or falling
  if (t > amb.nextPluck) {
    amb.nextPluck = t + (6 + Math.random() * 10) / M.pluck;
    let i = Math.floor(Math.random() * M.scale.length);
    const n = 2 + Math.floor(Math.random() * 3), dir = Math.random() < 0.5 ? -1 : 1;
    for (let k = 0; k < n; k++) {
      pluck(M.scale[(i + M.scale.length * 4) % M.scale.length], t + k * (0.32 + Math.random() * 0.12), 0.05);
      i += dir * (1 + (Math.random() < 0.3 ? 1 : 0));
    }
  }
  // crickets at night, above ground
  if ((o.night || 0) > 0.4 && !o.delve && t > amb.nextChirp) {
    amb.nextChirp = t + 0.6 + Math.random() * 1.8;
    const f = 4200 + Math.random() * 900;
    for (let k = 0; k < 3; k++) blip(f, t + k * 0.06, 0.025, 0.012 * o.night);
  }
  // drips below
  if (o.delve && t > amb.nextDrip) {
    amb.nextDrip = t + 1 + Math.random() * 3.5;
    const o2 = ctx.createOscillator(), g = ctx.createGain();
    o2.frequency.setValueAtTime(1400 + Math.random() * 600, t);
    o2.frequency.exponentialRampToValueAtTime(500, t + 0.09);
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.03, t + 0.005); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.12);
    o2.connect(g).connect(amb.music); o2.start(t); o2.stop(t + 0.15);
  }
}

function pluck(f, at, vol) {
  const o = ctx.createOscillator(), g = ctx.createGain(), lp = ctx.createBiquadFilter();
  o.type = 'triangle'; o.frequency.value = f;
  lp.type = 'lowpass'; lp.frequency.setValueAtTime(2400, at); lp.frequency.exponentialRampToValueAtTime(500, at + 1.2);
  g.gain.setValueAtTime(0.0001, at); g.gain.exponentialRampToValueAtTime(vol, at + 0.01); g.gain.exponentialRampToValueAtTime(0.0001, at + 1.6);
  o.connect(lp).connect(g).connect(amb.music); o.start(at); o.stop(at + 1.7);
}

function blip(f, at, dur, vol) {
  const o = ctx.createOscillator(), g = ctx.createGain();
  o.frequency.value = f;
  g.gain.setValueAtTime(0.0001, at); g.gain.exponentialRampToValueAtTime(vol, at + 0.004); g.gain.exponentialRampToValueAtTime(0.0001, at + dur);
  o.connect(g).connect(amb.master); o.start(at); o.stop(at + dur + 0.01);
}
