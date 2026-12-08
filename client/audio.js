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
