// @ts-check
// The fury ribbon: Wrath (witches) or Zeal (hunters), a second ribbon tied at
// the vial's neck beside the XP ribbon. It fills as the heir fights (see
// shared/sim/fury.js), flutters on every hit landed or taken, and burns once
// it is full. Then a seal turns up in the bend of the ability arc: tap it (or
// press X) to unleash. While the mayhem runs the ribbon burns down from the
// tail, so it doubles as the clock.
//
// The ribbon hangs on the opposite side of the glass from the XP ribbon, so
// the two never cover each other: when the XP ribbon flutters to a new spot,
// this one moves out of its way.
//
// Everything here is its own: its canvas over the vial, its seal in the arc
// and its own styles, so the HUD and the ability bar carry no fury code.
import { sfx } from '../audio.js';
import { store } from '../store.js';
import { F } from '../../shared/protocol.js';

/** Colours per side: cloth back and edge, the burning fill (lit, deep), and its glow. */
const LOOK = {
  witch: { name: 'Wrath', icon: 'fire', back: '#2e0b12', edge: '#c8443a', fill: '#ff5a3a', deep: '#a3161c', glow: 'rgba(255, 90, 40, .9)', spark: [1, 0.42, 0.2], spark2: [0.75, 0.25, 1] },
  hunter: { name: 'Zeal', icon: 'star', back: '#1c2433', edge: '#b8d4ff', fill: '#f4f8ff', deep: '#7d9fd6', glow: 'rgba(200, 225, 255, .95)', spark: [0.85, 0.92, 1], spark2: [1, 0.86, 0.5] },
};
/** How hard a hit you land, a hit you take and a kill flutter the ribbon (0..1). */
const KICK = { hit: 0.45, taken: 0.55, kill: 0.9 };

const CSS = `
#fury { position: absolute; z-index: 4; left: var(--vx); top: 0; width: var(--vsw); height: var(--vsh); display: block; pointer-events: none; }
#fury[hidden] { display: none; }
#controls .fury-seal { right: 98px; bottom: 72px; width: 48px; height: 48px; border-radius: 50%; display: grid; place-items: center; align-content: center; gap: 0; color: #fff6ee;
  background: radial-gradient(circle at 50% 32%, var(--f1), var(--f2) 72%); box-shadow: inset 0 0 0 2px var(--f3), inset 0 0 0 4px rgba(0,0,0,.45), 0 0 0 1.5px #160f1a, 0 0 0 3px var(--brass2, #c9a463), 0 0 18px var(--f3), 0 5px 12px rgba(0,0,0,.55);
  animation: furyseal 1.1s ease-in-out infinite, furyin .35s cubic-bezier(.2, 1.5, .4, 1); }
#controls .fury-seal svg { width: 18px; height: 18px; filter: drop-shadow(0 0 5px var(--f3)); }
#controls .fury-seal b { font: 800 11px/1 var(--ui); letter-spacing: .3px; text-shadow: 0 1px 2px #000; margin-top: 1px; }
#controls .fury-seal:active { transform: scale(.92); }
body.lefty #controls .fury-seal { animation-name: furyseal, furyinl; }
body.lefty #controls .fury-seal:active { transform: scale(-.92, .92); }
body.witch .fury-seal, .fury-seal.witch { --f1: #ff7a4a; --f2: #5a0d16; --f3: #ff4a2a; }
.fury-seal.hunter { --f1: #ffffff; --f2: #33425e; --f3: #bfe0ff; }
@keyframes furyseal { 50% { box-shadow: inset 0 0 0 2px var(--f3), inset 0 0 0 4px rgba(0,0,0,.45), 0 0 0 1.5px #160f1a, 0 0 0 3px var(--brass2, #c9a463), 0 0 30px var(--f3), 0 5px 12px rgba(0,0,0,.55); } }
@keyframes furyin { from { transform: scale(.3) rotate(-40deg); opacity: 0; } }
@keyframes furyinl { from { transform: scale(-.3, .3) rotate(40deg); opacity: 0; } }
`;

export class FuryRibbon {
  /**
   * @param {import('./vessel.js').Vessel} vessel the vial the ribbon hangs from
   * @param {{ unleash: () => void, toast: (msg: string, kind?: string, icon?: string) => void }} o
   */
  constructor(vessel, o) {
    this.vessel = vessel;
    this.o = o;
    if (!document.getElementById('fury-css')) {
      const st = document.createElement('style');
      st.id = 'fury-css'; st.textContent = CSS;
      document.head.appendChild(st);
    }
    const c = document.createElement('canvas');
    c.id = 'fury'; c.hidden = true; c.setAttribute('aria-hidden', 'true');
    vessel.c.after(c);
    this.c = c;
    this.g = /** @type {CanvasRenderingContext2D} */ (c.getContext('2d'));
    const b = document.createElement('button');
    b.id = 'btn-fury'; b.className = 'fury-seal witch'; b.hidden = true;
    b.innerHTML = '<svg><use href="#i-fire"/></svg><b>Wrath</b>';
    b.addEventListener('click', (e) => { e.stopPropagation(); this.o.unleash(); });
    document.getElementById('controls')?.appendChild(b);
    this.btn = b;
    this.faction = 'witch';
    /** shown on the ribbon: how full (0..1), and what it is easing to */
    this.fill = 0; this.fillShown = 0;
    /** seconds of mayhem left and how long it lasts; 0 when not burning */
    this.left = 0; this.dur = 0;
    /** the ribbon is awake (the server sends it from level 5) */
    this.on = false;
    this.full = false;
    /** where it hangs (fraction of the vial's width), and where it is going */
    this.x = 0.3; this.side = 0.3;
    this.flutter = 0; this.kick = 0;
    this.swayPh = Math.random() * 10; this.twistPh = 1.3;
    /** sparks drifting off a full or burning ribbon, in canvas pixels */
    /** @type {{x:number, y:number, vx:number, vy:number, life:number, r:number}[]} */
    this.sparks = [];
    this.w = 0; this.h = 0; this.dpr = 1;
    this.lastLevel = 0;
    this.t = 0;
  }

  setFaction(f) {
    this.faction = f === 'hunter' ? 'hunter' : 'witch';
    const L = LOOK[this.faction];
    this.btn.className = 'fury-seal ' + this.faction;
    this.btn.innerHTML = `<svg><use href="#i-${L.icon}"/></svg><b>${L.name}</b>`;
    this.btn.setAttribute('aria-label', `Unleash your ${L.name}`);
  }

  /** Per snapshot. `me` is the snapshot's own block. */
  update(me) {
    const awake = me.fu != null && !me.dead;
    if (awake !== this.on) { this.on = awake; this.c.hidden = !awake; }
    const L = LOOK[this.faction];
    // the ribbon wakes at level 5: say so as each heir gets there
    if (awake && this.lastLevel && this.lastLevel < 5 && me.l >= 5) {
      this.o.toast(`${L.name} stirs in you. Fight and its ribbon fills`, 'good', L.icon);
    }
    this.lastLevel = me.l;
    if (!awake) { this.btn.hidden = true; this.full = false; this.left = 0; return; }
    this.left = me.fut || 0;
    this.dur = me.fud || 0;
    this.fill = this.left > 0 ? Math.min(1, this.left / (this.dur || 20)) : Math.min(1, (me.fu || 0) / 100);
    const full = this.left <= 0 && me.fu >= 100;
    if (full && !this.full) {
      this.kick = Math.max(this.kick, 1);
      sfx('shrine');
      if (!store.get('fury.told')) { store.set('fury.told', 1); this.o.toast(`Your ${L.name} is full. Tap its seal to unleash it`, 'good', L.icon); }
    }
    this.full = full;
    this.btn.hidden = !full;
  }

  /**
   * Hits flutter the ribbon; the unleash lights the world around the heir.
   * @param {any} ev @param {number} you @param {any} scene
   */
  onEvent(ev, you, scene) {
    if (ev.e === 'hit' && !ev.dot) {
      if (ev.by === you && ev.id !== you) this.kick = Math.max(this.kick, ev.k ? KICK.kill : KICK.hit);
      else if (ev.id === you) this.kick = Math.max(this.kick, KICK.taken);
      return;
    }
    if (ev.e !== 'fx' || (ev.k !== 'wrath' && ev.k !== 'zeal') || !scene) return;
    const L = LOOK[ev.k === 'zeal' ? 'hunter' : 'witch'];
    const y = scene.world.heightAt(ev.x, ev.z);
    const T = scene.time;
    scene.fx.push({ k: 'ring', x: ev.x, z: ev.z, r: ev.r, t0: T, life: 0.7, col: L.spark });
    scene.fx.push({ k: 'pillar', x: ev.x, z: ev.z, r: 1.3, t0: T, life: 1.2, col: L.spark });
    scene.burst(ev.x, y + 0.6, ev.z, 70, L.spark, 9, 1.0, ev.k === 'wrath' ? ev.r * 0.8 : 1.2);
    scene.burst(ev.x, y + 1.2, ev.z, 26, L.spark2, 5, 1.3, 1, -3, true);
    if (ev.id === you) { scene.shake = Math.max(scene.shake || 0, 0.45); sfx('raid'); this.kick = 1; }
  }

  /**
   * Per frame: the ribbon, and sparks off every heir whose fury burns.
   * @param {number} dt @param {any} scene
   */
  frame(dt, scene) {
    this.t += dt;
    if (scene) this.embers(dt, scene);
    if (!this.on) return;
    this.resize();
    // stand clear of the XP ribbon: the other side of the glass, or keep our side when it hangs in the middle
    const xs = this.vessel.spot;
    if (xs === 0) this.side = 0.7; else if (xs === 2) this.side = 0.3;
    this.x += (this.side - this.x) * Math.min(1, dt * 3.2);
    this.fillShown += (this.fill - this.fillShown) * Math.min(1, dt * (this.left > 0 ? 8 : 4));
    // flutter: rises fast to its kick, then dies away; the waves run on
    if (this.kick > this.flutter) { this.flutter = Math.min(this.kick, this.flutter + dt * 9); if (this.flutter >= this.kick) this.kick = 0; }
    else { this.kick = 0; this.flutter = Math.max(0, this.flutter - dt * 1.3); }
    const burning = this.left > 0 || this.full;
    const f = this.flare + (burning ? 0.25 : 0);
    this.swayPh += dt * (1.5 + f * 9);
    this.twistPh += dt * (0.8 + f * 5);
    for (const s of this.sparks) { s.x += s.vx * dt; s.y += s.vy * dt; s.vy -= 18 * dt; s.life -= dt * 1.4; }
    this.sparks = this.sparks.filter((s) => s.life > 0);
    this.draw();
  }

  get flare() { const x = Math.min(1, this.flutter); return x * x * (3 - 2 * x); }

  resize() {
    const v = this.vessel;
    if (v.w === this.w && v.h === this.h && v.dpr === this.dpr) return;
    this.w = v.w; this.h = v.h; this.dpr = v.dpr;
    this.c.width = v.w * v.dpr; this.c.height = v.h * v.dpr;
  }

  /** The points down the cloth: x, y, half-width and which face shows. */
  shape() {
    const G = this.vessel.geom();
    const { w, h, cx, neckBot } = G;
    const y0 = neckBot + 1, y1 = G.bottom - h * 0.2;
    const tx = this.x * w, fl = this.flare + (this.left > 0 ? 0.3 : 0);
    const bw = Math.max(5, w * 0.1);
    const N = 20, pts = [];
    for (let i = 0; i <= N; i++) {
      const s = i / N;
      const y = y0 + (y1 - y0) * s;
      const ease = s * s * (3 - 2 * s);
      const sway = Math.sin(s * 8.5 - this.swayPh + 1.7) * (w * 0.03 + fl * w * 0.11) * s;
      const x = cx + (tx - cx) * Math.min(1, ease * 1.4) + sway;
      const tw = Math.cos(s * 6 + 1.9 - this.twistPh);
      pts.push({ x, y, half: (bw / 2) * (0.3 + 0.7 * Math.abs(tw)), face: tw });
    }
    return { pts, N, bw, G };
  }

  draw() {
    const g = this.g, L = LOOK[this.faction];
    g.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    g.clearRect(0, 0, this.w, this.h);
    const { pts, N, bw, G } = this.shape();
    const burning = this.left > 0, full = this.full;
    const pulse = 0.5 + 0.5 * Math.sin(this.t * (burning ? 9 : 5));
    // shadow on the glass
    g.save(); g.globalAlpha = 0.3; g.fillStyle = '#000'; g.beginPath();
    pts.forEach((p, i) => (i ? g.lineTo(p.x + 2 - p.half, p.y + 2) : g.moveTo(p.x + 2 - p.half, p.y + 2)));
    for (let i = N; i >= 0; i--) g.lineTo(pts[i].x + 2 + pts[i].half, pts[i].y + 2);
    g.closePath(); g.fill(); g.restore();
    // full or burning: the whole strip glows
    if (full || burning) { g.save(); g.shadowColor = L.glow; g.shadowBlur = 6 + pulse * 8; }
    // it fills from the knot down; while burning it burns away from the tail up
    const fillTo = Math.round(this.fillShown * N);
    for (let i = 0; i < N; i++) {
      const a = pts[i], b = pts[i + 1];
      g.beginPath();
      g.moveTo(a.x - a.half, a.y); g.lineTo(b.x - b.half, b.y + 0.6); g.lineTo(b.x + b.half, b.y + 0.6); g.lineTo(a.x + a.half, a.y);
      g.closePath();
      const lit = 0.7 + 0.3 * Math.abs(a.face);
      const on = i < fillTo;
      if (on) {
        // a little flicker running down the lit cloth
        const fl = burning || full ? 0.15 * Math.sin(this.t * 14 - i * 0.9) : 0;
        g.fillStyle = a.face > 0 ? mix(L.fill, L.deep, Math.max(0, Math.min(1, 1 - lit + fl))) : L.deep;
      } else g.fillStyle = a.face > 0 ? mix(L.back, '#000', 1 - lit) : shade(L.back, 0.7);
      g.fill();
    }
    if (full || burning) g.restore();
    // the burning edge, where the fill ends
    if (fillTo > 0 && fillTo < N && (burning || this.fillShown > 0.02)) {
      const e = pts[fillTo];
      const rg = g.createRadialGradient(e.x, e.y, 0, e.x, e.y, bw * 1.3);
      rg.addColorStop(0, L.glow); rg.addColorStop(1, 'rgba(0,0,0,0)');
      g.globalAlpha = burning ? 0.9 : 0.45; g.fillStyle = rg; g.beginPath(); g.arc(e.x, e.y, bw * 1.3, 0, 7); g.fill(); g.globalAlpha = 1;
      if ((burning || full) && Math.random() < 0.5) this.spark(e.x, e.y);
    }
    if (full && Math.random() < 0.35) { const p = pts[1 + Math.floor(Math.random() * (N - 1))]; this.spark(p.x, p.y); }
    // edges, and a forked tail
    g.lineWidth = 0.8; g.strokeStyle = L.edge;
    for (const s of [-1, 1]) { g.beginPath(); pts.forEach((p, i) => (i ? g.lineTo(p.x + s * p.half, p.y) : g.moveTo(p.x + s * p.half, p.y))); g.stroke(); }
    const e = pts[N];
    g.beginPath(); g.moveTo(e.x - e.half, e.y); g.lineTo(e.x - e.half, e.y + bw * 0.7); g.lineTo(e.x, e.y + bw * 0.2); g.lineTo(e.x + e.half, e.y + bw * 0.7); g.lineTo(e.x + e.half, e.y); g.closePath();
    g.fillStyle = this.fillShown >= 0.999 ? L.fill : shade(L.back, 0.9); g.fill(); g.stroke();
    // tied in under the XP ribbon's knot: a small loop of its own
    const kx = G.cx, ky = G.neckBot + 1;
    g.beginPath(); g.ellipse(kx + (this.x < 0.5 ? -1 : 1) * bw * 0.35, ky + bw * 0.3, bw * 0.55, bw * 0.38, 0, 0, 7);
    g.fillStyle = full || burning ? L.fill : shade(L.back, 1.2); g.fill(); g.strokeStyle = L.edge; g.stroke();
    // sparks
    for (const s of this.sparks) {
      g.globalAlpha = Math.max(0, Math.min(1, s.life)); g.fillStyle = L.glow;
      g.beginPath(); g.arc(s.x, s.y, s.r, 0, 7); g.fill();
    }
    g.globalAlpha = 1;
  }

  spark(x, y) {
    if (this.sparks.length > 40) return;
    this.sparks.push({ x, y, vx: (Math.random() - 0.5) * 16, vy: -10 - Math.random() * 18, life: 0.6 + Math.random() * 0.5, r: 0.6 + Math.random() * 1.1 });
  }

  /** Heirs whose fury burns shed sparks in the world, so everyone sees the mayhem coming. */
  embers(dt, scene) {
    const H = scene.world.heightAt;
    for (const v of scene.views.values()) {
      if (v.kind !== 'p' || v.gone || !(v.flags & F.FURY)) continue;
      if (Math.random() > dt * (scene.lite ? 6 : 16)) continue;
      const L = LOOK[v.extra === 'hunter' ? 'hunter' : 'witch'];
      scene.burst(v.x, H(v.x, v.z) + 0.3 + Math.random() * 1.4, v.z, 2, Math.random() < 0.7 ? L.spark : L.spark2, 1.6, 0.7, 0.45, -2.5, v.extra === 'hunter');
    }
  }
}

/** Darken or lighten a #rrggbb colour by a factor. */
function shade(hex, k) {
  const n = parseInt(hex.slice(1), 16);
  const c = (v) => Math.max(0, Math.min(255, Math.round(v * k)));
  return `rgb(${c(n >> 16)}, ${c((n >> 8) & 255)}, ${c(n & 255)})`;
}
/** Mix two #rrggbb colours: t 0 gives a, 1 gives b. */
function mix(a, b, t) {
  const p = parseInt(a.slice(1), 16), q = parseInt(b.slice(1), 16);
  const ch = (s) => Math.round(((p >> s) & 255) * (1 - t) + ((q >> s) & 255) * t);
  return `rgb(${ch(16)}, ${ch(8)}, ${ch(0)})`;
}
