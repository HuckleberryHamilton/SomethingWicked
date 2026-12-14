// @ts-check
// Wrath (witches) and Zeal (hunters) on screen. The fury itself is the red
// face of the vial's one ribbon (see vessel.js): this module feeds it from
// the snapshot, shows the seal in the bend of the ability arc once it is
// full (tap it, or press X, to unleash), says when it wakes and when it is
// first full, and lights the world: a burst where it is unleashed, and
// sparks off every heir whose fury burns, so the other side sees it coming.
import { sfx } from '../audio.js';
import { store } from '../store.js';
import { F } from '../../shared/protocol.js';

const LOOK = {
  witch: { name: 'Wrath', icon: 'ws-wrath', spark: [1, 0.42, 0.2], spark2: [0.75, 0.25, 1] },
  hunter: { name: 'Zeal', icon: 'hs-zeal', spark: [1, 0.35, 0.3], spark2: [1, 0.9, 0.7] },
};

const CSS = `
#controls .fury-seal { right: 98px; bottom: 72px; width: 48px; height: 48px; border-radius: 50%; display: grid; place-items: center; align-content: center; gap: 0; color: #fff6ee;
  background: radial-gradient(circle at 50% 32%, var(--f1), var(--f2) 72%); box-shadow: inset 0 0 0 2px var(--f3), inset 0 0 0 4px rgba(0,0,0,.45), 0 0 0 1.5px #160f1a, 0 0 0 3px var(--brass2, #c9a463), 0 0 18px var(--f3), 0 5px 12px rgba(0,0,0,.55);
  animation: furyseal 1.1s ease-in-out infinite, furyin .35s cubic-bezier(.2, 1.5, .4, 1); }
#controls .fury-seal svg { width: 18px; height: 18px; filter: drop-shadow(0 0 5px var(--f3)); }
#controls .fury-seal b { font: 800 11px/1 var(--ui); letter-spacing: .3px; text-shadow: 0 1px 2px #000; margin-top: 1px; }
#controls .fury-seal:active { transform: scale(.92); }
body.lefty #controls .fury-seal { animation-name: furyseal, furyinl; }
body.lefty #controls .fury-seal:active { transform: scale(-.92, .92); }
.fury-seal.witch { --f1: #ff7a4a; --f2: #5a0d16; --f3: #ff4a2a; }
.fury-seal.hunter { --f1: #ff8a7a; --f2: #5a0d1a; --f3: #ff5a4a; }
@keyframes furyseal { 50% { box-shadow: inset 0 0 0 2px var(--f3), inset 0 0 0 4px rgba(0,0,0,.45), 0 0 0 1.5px #160f1a, 0 0 0 3px var(--brass2, #c9a463), 0 0 30px var(--f3), 0 5px 12px rgba(0,0,0,.55); } }
@keyframes furyin { from { transform: scale(.3) rotate(-40deg); opacity: 0; } }
@keyframes furyinl { from { transform: scale(-.3, .3) rotate(40deg); opacity: 0; } }
`;

export class FuryUI {
  /**
   * @param {import('./vessel.js').Vessel} vessel whose ribbon carries the fury face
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
    const b = document.createElement('button');
    b.id = 'btn-fury'; b.className = 'fury-seal witch'; b.hidden = true;
    b.innerHTML = '<svg><use href="#i-ws-wrath"/></svg><b>Wrath</b>';
    b.addEventListener('click', (e) => { e.stopPropagation(); this.o.unleash(); });
    document.getElementById('controls')?.appendChild(b);
    this.btn = b;
    this.faction = 'witch';
    this.full = false;
    this.lastLevel = 0;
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
    const on = me.fu != null && !me.dead;
    const L = LOOK[this.faction];
    // the red face wakes at level 5: say so as each heir gets there
    if (on && this.lastLevel && this.lastLevel < 5 && me.l >= 5) this.o.toast(`${L.name} stirs in you. Fight and your ribbon turns red`, 'good', L.icon);
    this.lastLevel = me.l;
    const left = on ? me.fut || 0 : 0;
    const burning = left > 0;
    const full = on && !burning && me.fu >= 100;
    const fill = burning ? left / (me.fud || 20) : on ? (me.fu || 0) / 100 : 0;
    this.vessel.setFury({ on, fill, full, burning });
    if (full && !this.full) {
      sfx('shrine');
      if (!store.get('fury.told')) { store.set('fury.told', 1); this.o.toast(`Your ${L.name} is full. Tap its seal to unleash it`, 'good', L.icon); }
    }
    this.full = full;
    this.btn.hidden = !full;
  }

  /**
   * The unleash lights the world around the heir.
   * @param {any} ev @param {number} you @param {any} scene
   */
  onEvent(ev, you, scene) {
    if (ev.e !== 'fx' || (ev.k !== 'wrath' && ev.k !== 'zeal') || !scene) return;
    const L = LOOK[ev.k === 'zeal' ? 'hunter' : 'witch'];
    const y = scene.world.heightAt(ev.x, ev.z);
    const T = scene.time;
    scene.fx.push({ k: 'ring', x: ev.x, z: ev.z, r: ev.r, t0: T, life: 0.7, col: L.spark });
    scene.fx.push({ k: 'pillar', x: ev.x, z: ev.z, r: 1.3, t0: T, life: 1.2, col: L.spark });
    scene.burst(ev.x, y + 0.6, ev.z, 70, L.spark, 9, 1.0, ev.k === 'wrath' ? ev.r * 0.8 : 1.2);
    scene.burst(ev.x, y + 1.2, ev.z, 26, L.spark2, 5, 1.3, 1, -3, true);
    if (ev.id === you) { scene.shake = Math.max(scene.shake || 0, 0.45); sfx('raid'); this.vessel.kick = 1; }
  }

  /**
   * Per frame: sparks off every heir whose fury burns.
   * @param {number} dt @param {any} scene
   */
  frame(dt, scene) {
    if (!scene) return;
    const H = scene.world.heightAt;
    for (const v of scene.views.values()) {
      if (v.kind !== 'p' || v.gone || !(v.flags & F.FURY)) continue;
      if (Math.random() > dt * (scene.lite ? 6 : 16)) continue;
      const L = LOOK[v.extra === 'hunter' ? 'hunter' : 'witch'];
      scene.burst(v.x, H(v.x, v.z) + 0.3 + Math.random() * 1.4, v.z, 2, Math.random() < 0.7 ? L.spark : L.spark2, 1.6, 0.7, 0.45, -2.5, v.extra === 'hunter');
    }
  }
}
