// @ts-check
// Heads-up display: heir card, zone banner, ability arc, minimap, world
// labels, damage numbers, kill feed and toasts.
import { pic, setPic } from './pics.js';
import { ZONES, RULINGS, VALLEY, FACTION_INFO } from '../../shared/constants.js';
import { ABILITY_BY_KEY } from '../../shared/data/progression.js';
import { MONSTERS } from '../../shared/data/monsters.js';
import { RESOURCES, ITEMS, gearStats } from '../../shared/data/items.js';
import { PERKS } from '../../shared/data/progression.js';
import { relZone, zoneAt } from '../../shared/zones.js';
import { F } from '../../shared/protocol.js';
import { edges, edgesWide, hinterlandAt, outlinePoly, passAt, beckAt, onBeckBridge, PASSES, SNOWLINE } from '../../shared/shape.js';
import { roadX } from '../../shared/world.js';
import { LAIR_KINDS } from '../../shared/data/lairs.js';
import { dyeOf } from '../../shared/data/looks.js';
import { scaleOf } from '../../shared/data/monsters.js';
import { bodyOf, standY } from '../render/bodies.js';
import { AFFINITIES } from '../../shared/data/progression.js';
import { regionAt, REGION_BY_ID } from '../../shared/regions.js';
import { climbTips } from '../../shared/sim/standings.js';
import { Vessel } from './vessel.js';
import { ChannelClock } from './channel.js';
import { targetSpot } from './hang.js';
import { store } from '../store.js';
import { portraitSVG } from './portrait.js';
import { caveAction, surfaceX } from './lamp.js';
import { seenOf } from '../render/caves.js';
import { CTILE } from '../../shared/caves.js';
import { OMENS } from '../../shared/sim/omens.js';
const icon = (n) => `<svg><use href="#i-${n}"/></svg>`;

/** Band colors for maps: witch haven → hunter haven. */
const BAND = ['#3d5a3a', '#4a5236', '#3e3843', '#5c4f33', '#56643a'];
const HL_COL = { witch: '#2f5a4a', hunter: '#6b5232' };

/** How close the map goes. */
export const MAP_ZOOM = 7;
/** Pixels per metre with the whole valley in view. */
export const mapScale = (w, h, pad = 10) => Math.min((h - pad * 2) / (VALLEY.half * 2), (w - pad * 2) / (VALLEY.mapX * 2));

/**
 * The whole valley painted once at 1 px per metre: bands, hinterlands,
 * walls and the road. Maps and the minimap crop and scale this.
 */
export function valleyImage() {
  const W = Math.ceil(VALLEY.mapX * 2), H = VALLEY.half * 2;
  const c = document.createElement('canvas');
  c.width = W; c.height = H;
  const g = c.getContext('2d');
  if (!g) return c;
  const img = g.createImageData(W, H);
  const rgb = (h) => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)];
  const bands = BAND.map(rgb), hl = { witch: rgb(HL_COL.witch), hunter: rgb(HL_COL.hunter) };
  const snow = rgb('#dde3ea'), scree = rgb('#7c7a6a');
  for (let row = 0; row < H; row++) {
    const z = VALLEY.half - row - 0.5;
    const [l, r] = edgesWide(z);
    const [cl, cr] = edges(z);
    const zi = zoneAt(z);
    const rx = roadX(z);
    const passRow = PASSES.some((P) => z >= P.box.z0 && z <= P.box.z1);
    for (let col = 0; col < W; col++) {
      const x = col - VALLEY.mapX + 0.5;
      const o = (row * W + col) * 4;
      // the rev10 passes: trails past the wall, snow above the snowline
      const P = passRow && (x < l + 1.5 || x > r - 1.5) ? passAt(x, z) : null;
      if (P && P.d < 1.5 && (x < cl || x > cr)) {
        const c3 = beckAt(x, z) > 0.3 && !onBeckBridge(x, z) ? [70, 130, 210] : P.climb >= SNOWLINE ? snow : scree, k = P.d > -1.5 ? 0.55 : 1;
        img.data[o] = c3[0] * k; img.data[o + 1] = c3[1] * k; img.data[o + 2] = c3[2] * k; img.data[o + 3] = 255;
        continue;
      }
      if (x < l - 1.5 || x > r + 1.5 || Math.abs(z) > VALLEY.half - 2) { img.data[o + 3] = 0; continue; }
      let c3 = bands[zi];
      const h = hinterlandAt(x, z);
      if (h) c3 = hl[h];
      if (Math.abs(x - rx) < 1.6) c3 = [140, 118, 86];
      const edge = (x < l + 1.5 || x > r - 1.5) && !(P && P.d < -1.5);
      const k = edge ? 0.55 : 1;
      img.data[o] = c3[0] * k; img.data[o + 1] = c3[1] * k; img.data[o + 2] = c3[2] * k; img.data[o + 3] = 255;
    }
  }
  g.putImageData(img, 0, 0);
  return c;
}

const $ = (id) => /** @type {HTMLElement} */ (document.getElementById(id));
const REL_RULE = ['Haven: safe', 'Your frontier: fallen, not slain', 'Contested: death is final', 'Enemy frontier: death is final', 'Enemy haven'];
/** In your own hinterland, the frontier rule holds but no enemy can follow. */
const HINTER_RULE = 'Hinterland: warded, fallen not slain';

/** Icons for decor pieces (index.html symbols). */
/**
 * A network's floor tiles as a picture, one pixel a tile: all of them, or only
 * those in `seen`. @param {any} net @param {Uint8Array|null} seen @param {number[]} rgba
 */
function tileCanvas(net, seen, rgba) {
  const c = document.createElement('canvas');
  c.width = net.N; c.height = net.Nz;
  const g = c.getContext('2d');
  if (!g) return c;
  const im = g.createImageData(net.N, net.Nz);
  for (let i = 0; i < net.tiles.length; i++) {
    if (net.tiles[i] !== 1 || (seen && !seen[i])) continue;
    im.data.set(rgba, i * 4);
  }
  g.putImageData(im, 0, 0);
  return c;
}

export const DECOR_ICON = { bench: 'bench', lantern: 'lantern', flowerbed: 'flower', fence: 'fence', well: 'well', cauldron: 'cauldron', herb_rack: 'herb', crystal_ball: 'orb', candles: 'candle', trophy_rack: 'fang', weapon_stand: 'sword', map_table: 'table', banner: 'banner', mother_eye: 'eye', jet_candlestand: 'candle', pit_lamp: 'lantern', glowcap_jar: 'mat-glowcap', fell_cairn: 'stone', rams_skull: 'skull', frost_wreath: 'mat-frostwort' };

/** Default toast icons by kind. */
const TOAST_ICON = { good: 'star', warn: 'skull', info: '' };

/** Rough worth of a piece of gear, for "is this better?" hints: as it works for an heir of lvl, if given. */
export function gearScore(it, lvl = null) {
  const s = gearStats(it, lvl);
  return s.pow * 3 + s.arm * 2.2 + s.hp * 0.25 + s.crit * 160 + s.leech * 260 + s.thorns * 70 + s.swift * 120 + s.wit * 70 + s.nimble * 70;
}

export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

/** 1st, 2nd, 3rd, 4th, 11th, 21st... */
export function ordinal(n) {
  const t = n % 100;
  const s = t >= 11 && t <= 13 ? 'th' : ['th', 'st', 'nd', 'rd'][n % 10] || 'th';
  return n + s;
}

/** Longer spans: 2d 4h, 5h 12m, 9m. */
export function fmtLong(s) {
  s = Math.max(0, Math.round(s));
  const d = Math.floor(s / 86400), h = Math.floor((s % 86400) / 3600), m = Math.floor((s % 3600) / 60);
  return d ? `${d}d ${h}h` : h ? `${h}h ${m}m` : m ? `${m}m` : `${s}s`;
}

/** What the channel bar says for each kind of channel. */
const CHANNEL_LABEL = /** @type {Record<string, string>} */ ({ gather: 'Gathering', travel: 'Travelling', recall: 'Recalling to the hearth' });

/** An icon for each group of daily event. */
export const DAILY_ICON = /** @type {Record<string, string>} */ ({ hunt: 'fang', gather: 'herb', delve: 'lantern', lair: 'skull', feud: 'sword' });

/** How long each way to climb stays on the standing banner, in ms. */
export const TIP_EVERY = 6000;

export function fmtTime(s) {
  s = Math.max(0, Math.round(s));
  const m = Math.floor(s / 60), r = s % 60;
  return m >= 60 ? `${Math.floor(m / 60)}h ${m % 60}m` : `${m}:${String(r).padStart(2, '0')}`;
}

export class Hud {
  constructor(scene, settings) {
    this.scene = scene;
    this.settings = settings;
    this.labels = new Map();
    this.labelRoot = $('labels');
    this.meta = {};
    this.faction = 'witch';
    this.mmAt = 0;
    this.lastHp = null;
    this.mm = /** @type {HTMLCanvasElement} */ ($('minimap').querySelector('canvas'));
    this.dmgPool = [];
    /** @type {Map<number, {text:string, until:number, big:boolean}>} what creatures are saying, by entity id */
    this.speech = new Map();
    /** @type {HTMLCanvasElement|null} the whole valley, painted once */
    this.valley = null;
    /** rev26: each cave network's pictures for the valley map, by network id */
    /** @type {Map<string, {all:HTMLCanvasElement, seen:HTMLCanvasElement|null, n:number}>} */
    this.deepImg = new Map();
    /** @type {any[]} active errands, for map markers */
    this.quests = [];
    this.trackerHtml = '';
    /** errand progress as last seen (id to count), and the errand that last moved */
    this.trackHave = new Map();
    /** @type {number|null} */ this.trackTop = null;
    /** ability keys currently shown in the arc */
    this.abKeys = '';
    /** last cooldowns, to flash a button the moment it is ready again */
    this.lastCd = [0, 0, 0, 0, 0];
    /** what the quick button does on a tap: 'dodge' or an ability key */
    this.quick = 'dodge';
    /** @type {any[]} queued splash cards */
    this.splashQ = [];
    this.splashBusy = false;
    this.badgeAt = 0;
    this.vessel = new Vessel(/** @type {HTMLCanvasElement} */ ($('vessel')), 'witch');
    this.vialAt = performance.now();
    /** the portrait drawn last, as faction:look */
    this.portraitKey = '';
    // which banner comes first and which are unrolled, kept per device
    document.body.classList.toggle('mapleft', !!store.get('hud.mapleft'));
    for (const id of ['evb', 'locb']) this.setRoll(id, !!store.get('hud.open.' + id));
    // what hangs under the banners follows how far they drop. The lair bar
    // clears both banners; the target frame hangs under the standing banner
    // alone, in the gap between the card and the map, and ignores the map.
    const scrolls = [$('evb'), $('locb')];
    if (typeof ResizeObserver === 'function') {
      const card = $('card');
      const ro = new ResizeObserver(() => {
        document.documentElement.style.setProperty('--bh', Math.max(...scrolls.map((e) => e.offsetHeight)) + 'px');
        // the heir's banner is as long as its lines need; what hangs under it follows
        if (card) document.documentElement.style.setProperty('--cardh', card.offsetHeight + 'px');
        this.placeTarget();
      });
      for (const e of [...scrolls, card]) if (e) ro.observe(e);
    }
    window.addEventListener('resize', () => { this.placeTarget(); this.fitZone(); });
    document.fonts?.ready.then(() => this.fitZone());
    /** what the server last said is being channelled, and the clock that draws its bar */
    /** @type {{ kind: string, t: number, dur: number }|null} */
    this.chan = null;
    this.chanClock = new ChannelClock();
    /** the region the camera was last in, for the area banner */
    this.regionId = null;
    this.regionAt = 0;
    window.addEventListener('resize', () => this.vessel.resize());
    /** @type {Map<string, HTMLElement>} */
    this.els = new Map();
    /** @type {Map<string, any>} last values written to the DOM */
    this.vals = new Map();
    /** @type {HTMLElement[]|null} */
    this.abBtns = null;
    this.flashAt = 0;
  }

  /** Show the House's chosen abilities in the arc. */
  setLoadout(keys) {
    const sig = keys.join(',');
    if (sig === this.abKeys) return;
    if (!this.abKeys) setPic(this.el('btn-draught'), 'tr-healing-draught');
    this.abKeys = sig;
    keys.forEach((k, i) => {
      const a = ABILITY_BY_KEY[k];
      const b = document.querySelector(`.ab${i}`);
      if (!a || !b) return;
      setPic(b, a.icon);
      b.setAttribute('aria-label', a.name);
      b.setAttribute('title', `${a.name}: ${a.desc}`);
      b.querySelector('svg')?.animate([{ transform: 'scale(.3) rotate(-90deg)', opacity: 0 }, { transform: 'none', opacity: 1 }], { duration: 450, easing: 'ease-out' });
    });
  }

  /** The arc wears the calling's colours, with its seal pressed where it bends. */
  callingLook(A) {
    const ctl = document.getElementById('controls');
    const seal = document.getElementById('arc-seal');
    if (!ctl || !seal) return;
    ctl.classList.toggle('called', !!A);
    if (A) ctl.style.setProperty('--acc', A.color); else ctl.style.removeProperty('--acc');
    seal.hidden = !A;
    // rev13: the calling's crest is the seal now (it replaces the wax disc)
    if (A) { setPic(seal, A.crest || A.icon); seal.title = A.name; }
  }

  /** A calling chosen: a moment for it, and its abilities fly into the arc. */
  callingChosen(A) {
    this.splash({ title: A.name, sub: 'Your calling', icon: A.crest || A.icon, crest: !!A.crest, color: A.color, big: true, lines: [esc(A.tag || ''), (A.abilities || []).map((a) => `<em style="color:${A.color}">${esc(a.name)}</em>`).join(' · ')] });
    if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return;
    const seal = document.getElementById('arc-seal');
    seal?.animate([{ transform: 'scale(2.6) rotate(-30deg)', opacity: 0 }, { transform: 'scale(.8)', opacity: 1, offset: 0.7 }, { transform: 'none' }], { duration: 700, delay: 1500, easing: 'cubic-bezier(.2,1.6,.4,1)', fill: 'backwards' });
    (A.abilities || []).slice(0, 2).forEach((a, i) => {
      const to = document.querySelector(`.ab${i}`)?.getBoundingClientRect();
      if (!to) return;
      const el = document.createElement('div');
      el.className = 'flyab';
      el.style.setProperty('--c', A.color);
      el.innerHTML = pic(a.icon);
      const x0 = innerWidth / 2 + (i ? 40 : -40), y0 = innerHeight / 2 + 60;
      const x1 = to.left + to.width / 2, y1 = to.top + to.height / 2;
      el.style.left = x0 + 'px'; el.style.top = y0 + 'px';
      document.body.appendChild(el);
      const dx = x1 - x0, dy = y1 - y0;
      const anim = el.animate([
        { transform: 'scale(.2)', opacity: 0 },
        { transform: 'scale(1.25)', opacity: 1, offset: 0.25 },
        { transform: `translate(${dx * 0.45}px, ${dy * 0.45 - 70}px) scale(1.1) rotate(${i ? 200 : -200}deg)`, offset: 0.6 },
        { transform: `translate(${dx}px, ${dy}px) scale(.9) rotate(${i ? 360 : -360}deg)`, opacity: 1, offset: 0.95 },
        { transform: `translate(${dx}px, ${dy}px) scale(1.4)`, opacity: 0 },
      ], { duration: 1300, delay: 1100 + i * 220, easing: 'cubic-bezier(.4,0,.2,1)', fill: 'both' });
      anim.onfinish = () => {
        el.remove();
        document.querySelector(`.ab${i}`)?.animate([{ boxShadow: `0 0 0 0 ${A.color}` }, { boxShadow: `0 0 0 14px transparent` }], { duration: 500, easing: 'ease-out' });
      };
    });
  }

  setFaction(f) {
    this.faction = f;
    this.vessel.setFaction(f);
    this.vessel.resize();
    document.body.classList.toggle('hunter', f === 'hunter');
    document.body.classList.toggle('witch', f === 'witch');
    const boot = document.querySelector('#boot h1 span');
    if (boot) /** @type {HTMLElement} */ (boot).style.color = f === 'hunter' ? '#ff9a52' : '#b88cff';
  }

  /** Per-snapshot HUD values. */
  /** Cached element lookup. */
  el(id) {
    let e = this.els.get(id);
    if (!e) { e = $(id); this.els.set(id, e); }
    return e;
  }
  /** Write text only when it changed (DOM writes are the costly part of the HUD). */
  txt(id, v) { if (this.vals.get(id) !== v) { this.vals.set(id, v); this.el(id).textContent = v; } }
  html(id, v) { if (this.vals.get(id) !== v) { this.vals.set(id, v); this.el(id).innerHTML = v; } }
  /** Bar widths, rounded so tiny changes do not touch the DOM. */
  width(id, frac) {
    const v = Math.round(Math.max(0, Math.min(1, frac)) * 1000) / 10 + '%';
    if (this.vals.get(id + ':w') !== v) { this.vals.set(id + ':w', v); this.el(id).style.width = v; }
  }
  flag(id, cls, on) {
    const k = id + ':' + cls;
    if (this.vals.get(k) !== on) { this.vals.set(k, on); this.el(id).classList.toggle(cls, on); }
  }

  /** Per-snapshot HUD values. */
  update(snap, inv) {
    const me = snap.me;
    this.me = me;
    this.inv = inv;
    this.txt('heir-name', inv?.name || '');
    this.txt('heir-lvl-n', String(me.l));
    // the line shows on the plate: from the second heir on, which of the line
    // this one is, on a line of its own under the House so neither is cut short
    const gen = inv?.house?.gen || 1;
    this.html('heir-house', inv?.house?.name ? `<span class="hn">House of ${esc(inv.house.name)}</span>${gen > 1 ? `<span class="hl">${ordinal(gen)} of the line</span>` : ''}` : '');
    const xpf = me.l >= 25 ? 1 : me.xp / me.need;
    // the calling seals the cork in its wax once it is chosen (from level 3)
    const Acall = me.aff ? AFFINITIES[me.aff] : null;
    this.vessel.set(me.hp / me.mh, me.sh / me.mh, (me.ap ?? 0) / (me.mx || 100), xpf, Acall ? Acall.color : '');
    this.vessel.setChill((me.ch || 0) / 100);
    if (this.vals.get('seal') !== (me.aff || '')) {
      this.vals.set('seal', me.aff || '');
      const seal = this.el('seal');
      seal.hidden = !Acall;
      if (Acall) { seal.querySelector('use')?.setAttribute('href', '#i-' + Acall.icon); seal.style.setProperty('--wax', Acall.color); seal.title = Acall.name; }
      this.callingLook(Acall);
      // a calling chosen just now (not one already held when you came in)
      if (Acall && this.vals.get('sealSeen') === '') this.callingChosen(Acall);
      this.vals.set('sealSeen', me.aff || '');
    }
    // the portrait wears the House's look
    // and the heir's own robe dye and hat
    const pdye = dyeOf(this.faction, inv?.dye, inv?.equip?.armor?.k), phat = inv?.equip?.hat?.k || '';
    const pk = this.faction + ':' + (inv?.house?.look ?? 0) + ':' + pdye + ':' + phat;
    if (pk !== this.portraitKey) { this.portraitKey = pk; this.el('portrait').innerHTML = portraitSVG(this.faction, inv?.house?.look ?? 0, { dye: pdye, hat: phat }); }
    // low health pulses the heir's own card and banner, not the whole screen
    this.flag('card', 'low', !me.dead && me.hp / me.mh < 0.3);
    if (!this.el('qp').hidden) this.quickPanel(me, inv);
    const off = (97.4 * (1 - Math.max(0, Math.min(1, xpf)))).toFixed(1);
    if (this.vals.get('xpr') !== off) { this.vals.set('xpr', off); this.el('xp-ring').style.strokeDashoffset = off; this.el('heir-lvl').title = `Level ${me.l}: ${Math.round(xpf * 100)}% to the next`; }
    // the calling
    const A = me.aff ? AFFINITIES[me.aff] : null;
    const affHtml = A ? `<b style="color:${A.color}">${esc(A.name)}</b>` : me.affOffer ? '<b>choose a calling</b>' : me.l < 3 ? 'no calling yet' : '';
    this.html('heir-aff', affHtml);
    if (this.vals.get('affbtn') !== !!me.affOffer) { this.vals.set('affbtn', !!me.affOffer); this.el('btn-aff').hidden = !me.affOffer; }
    this.buffs(me, inv);
    this.targetFrame(snap);
    this.areaBanner(me);

    const zoneCls = 'r' + Math.min(3, me.rel);
    if (this.vals.get('zone:c') !== zoneCls) { this.vals.set('zone:c', zoneCls); const lb = this.el('locb'); lb.classList.remove('r0', 'r1', 'r2', 'r3'); lb.classList.add(zoneCls); }
    const hl = me.rel === 1 && hinterlandAt(me.x, me.z) === this.faction;
    const hlName = hl ? this.scene.world.regions.find((r) => r.faction === this.faction)?.name : null;
    // the banner is narrow on a phone, so it names the place (Bramblewood), not the band (Witchwood Frontier): its colour already says how safe it is
    const place = me.camp ? (this.scene.world.camps.find((c) => c.faction === this.faction)?.name || 'Camp') : hlName || (me.dl ? 'Below ground' : regionAt(me.x, me.z)?.name || ZONES[me.zone].name);
    const short = place.replace(/^The /, '');
    if (this.vals.get('zone:n') !== short) { this.vals.set('zone:n', short); const b = this.el('zone-name'); b.textContent = short; this.fitZone(); this.el('zone').title = `${place} · ${ZONES[me.zone].name}`; }
    this.txt('zone-rule', (me.camp ? 'Camp: safe, banks your bag' : hl ? HINTER_RULE : REL_RULE[me.rel]) + (me.wnd ? ` · wounded ${me.wnd}s` : '') + (me.idle ? ' · idle' : ''));
    this.flag('locb', 'hl', !!(hl || me.camp));

    if (me.ab) this.setLoadout(me.ab);
    this.abBtns ||= /** @type {HTMLElement[]} */ ([...document.querySelectorAll('.ab[data-ab]')]);
    for (let i = 0; i < this.abBtns.length; i++) {
      this.cooldown(this.abBtns[i], i, me.cds[i], me.cdm[i]);
      const c = me.apc ? me.apc[i] : 0;
      const pip = String(c || '');
      const el = /** @type {HTMLElement} */ (this.abBtns[i].querySelector('.apc'));
      if (el && el.textContent !== pip) el.textContent = pip;
      const poor = (me.ap ?? 999) < c;
      if (this.vals.get('noap' + i) !== poor) { this.vals.set('noap' + i, poor); this.abBtns[i].classList.toggle('noap', poor); }
    }
    this.quickButton(me);
    this.cooldown(this.el('btn-draught'), 4, me.drc, 8);
    this.flag('btn-auto', 'on', !!me.auto);
    this.flag('btn-gather', 'on', !!me.ag);
    this.txt('draught-n', String(me.dr));
    this.tracker(inv);
    this.context(snap);
    if (this.vals.get('boon') !== !!me.bo) { this.vals.set('boon', !!me.bo); this.el('btn-boon').hidden = !me.bo; }

    // the channel bar is drawn each frame from these (see channelBar)
    if (me.gat > 0) { const d = me.gtd || 1.4; this.chan = { kind: 'gather', t: me.gat, dur: d }; }
    else if (me.rec > 0) { const d = me.tr ? 2.5 : 4; this.chan = { kind: me.tr ? 'travel' : 'recall', t: d - me.rec, dur: d }; }
    else this.chan = null;

    this.standing(snap.obj.se);
    if (snap.dy) { this.dy = snap.dy; this.dyAt = performance.now(); this.omen(snap.dy); }
    this.dailyLine();
    this.well(inv);

    this.html('party-frames', snap.party.map((m) => `<div class="pf${m.dead ? ' dead' : ''}">${esc(m.n)} <small>${m.l}</small><div class="bar"><i style="width:${Math.round(Math.max(0, (m.hp / m.mh) * 100))}%"></i></div></div>`).join(''));

    // a hit flashes the screen edge; animate() restarts it without a forced layout
    if (this.lastHp != null && me.hp < this.lastHp - 1 && !me.dead) {
      const now = performance.now();
      if (now - (this.flashAt || 0) > 180) { this.flashAt = now; this.el('vignette-hit').animate([{ opacity: 0.9 }, { opacity: 0 }], { duration: 350, easing: 'ease-out' }); }
    }
    this.lastHp = me.hp;
    this.snap = snap;
    if (performance.now() > this.badgeAt) { this.badgeAt = performance.now() + 700; this.badges(snap, inv); }
  }

  /** The quick button wears whatever it is set to: the dash, or a spare ability. */
  quickButton(me) {
    const b = this.el('btn-dodge');
    const s = me.sp?.find((x) => x[0] === this.quick);
    const a = s ? ABILITY_BY_KEY[s[0]] : null;
    const key = a ? a.key : 'dodge';
    if (this.vals.get('quick') !== key) {
      this.vals.set('quick', key);
      this.lastCd[3] = 0;
      setPic(b, a ? a.icon : 'hud-dash');
      b.setAttribute('aria-label', `${a ? a.name : 'Dash'}. Hold for more`);
      /** @type {HTMLElement} */ (b.querySelector('.apc')).hidden = !a;
    }
    this.txt2(/** @type {HTMLElement} */ (b.querySelector('.apc')), s ? String(s[3]) : '');
    this.flag('btn-dodge', 'noap', !!s && (me.ap ?? 999) < s[3]);
    this.cooldown(b, 3, s ? s[1] : Math.max(0, me.dg), s ? s[2] : me.dgm);
  }

  txt2(el, v) { if (el.textContent !== v) el.textContent = v; }

  /**
   * Tapping the card opens the numbers behind the glass; tapping anywhere
   * else closes them. The doors go to the calling, the House and the Ledger.
   * @param {{ calling: () => void, house: () => void, ledger: () => void }} doors
   */
  wireCard(doors) {
    const card = this.el('card'), qp = this.el('qp');
    if (card.dataset.wired) return;
    card.dataset.wired = '1';
    const toggle = (e) => {
      e.stopPropagation();
      qp.hidden = !qp.hidden;
      card.setAttribute('aria-expanded', String(!qp.hidden));
      if (!qp.hidden && this.me) this.quickPanel(this.me, this.inv);
    };
    card.addEventListener('click', toggle);
    card.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); toggle(e); } });
    qp.addEventListener('click', (e) => {
      e.stopPropagation();
      const d = /** @type {HTMLElement} */ (e.target).closest('[data-door]');
      if (!d) return;
      qp.hidden = true;
      doors[/** @type {'calling'|'house'|'ledger'} */ (/** @type {HTMLElement} */ (d).dataset.door)]?.();
    });
    document.addEventListener('pointerdown', (e) => { if (!qp.hidden && !qp.contains(/** @type {Node} */ (e.target)) && !card.contains(/** @type {Node} */ (e.target))) qp.hidden = true; }, true);
  }

  /** The numbers the glass leaves out. */
  quickPanel(me, inv) {
    const A = me.aff ? AFFINITIES[me.aff] : null;
    const row = (k, v, cls = '') => `<div class="qr${cls}"><span>${k}</span><b>${v}</b></div>`;
    const fx = this.effects(me, inv).map(([ic, cls, t]) => `<li class="${cls}">${icon(ic)}${esc(t)}</li>`).join('');
    const html = `<div class="qg">
      ${row('Health', `${me.hp} / ${me.mh}`, ' hp')}
      ${me.sh > 0 ? row('Shield', String(me.sh), ' sh') : ''}
      ${row('AP', `${me.ap ?? 0} / ${me.mx || 100}`, ' ap')}
      ${row('XP', me.l >= 25 ? 'Highest level' : `${me.xp} / ${me.need}`, ' xp')}
      ${row('Level', String(me.l))}
      ${row('Calling', A ? `<em style="color:${A.color}">${esc(A.name)}</em>` : me.l < 3 ? 'from level 3' : 'not chosen')}
      ${inv?.house ? row('Renown', String(inv.house.renown ?? 0)) : ''}
      ${inv?.house?.well ? row('The Well', inv.house.well.r ? '<em style="color:#9fe0ff">full: draw it</em>' : `fills in ${fmtLong(inv.house.well.in / 1000)}`) : ''}
      ${inv?.ways ? row('Waystones', String(inv.ways.length)) : ''}
      ${inv?.bag ? row('Gold', String(inv.bag.gold ?? 0)) : ''}
    </div>
    ${fx ? `<ul class="qfx">${fx}</ul>` : ''}
    <div class="qdoors"><button data-door="calling">Calling</button><button data-door="house">House</button><button data-door="ledger">Ledger</button></div>`;
    this.html('qp-body', html);
  }

  /** Small effect chips under the name: shield, empowered, beguiled, wounded, wading, and what the wider library puts on you. */
  buffs(me, inv) {
    const html = this.effects(me, inv).map(([ic, cls, t]) => `<i class="${cls}" title="${esc(t)}">${icon(ic)}</i>`).join('');
    this.html('buffs', html);
  }

  /** What is on the heir right now, as [icon, tone, words]. */
  effects(me, inv) {
    const chips = [];
    if (me.sh > 0) chips.push(['shield', 'cool', `Shield ${me.sh}`]);
    if (me.emp > 0) chips.push(['curse', 'good', `Empowered ${Math.ceil(me.emp)}s`]);
    if (me.mn > 0) chips.push(['shield', 'good', `Cursed Mantle ${Math.ceil(me.mn)}s`]);
    // rev18
    if (me.ir > 0) chips.push(['hs-cold-iron', 'good', `Cold Iron: turns ${me.irn} more blow${me.irn === 1 ? '' : 's'}`]);
    if (me.qk > 0) chips.push(['hs-quickdraw', 'good', `Quickdraw ${Math.ceil(me.qk)}s`]);
    if (me.lc > 0) chips.push(['ws-leechcraft', 'good', `Leechcraft: your blows heal, ${Math.ceil(me.lc)}s`]);
    if (me.bk > 0) chips.push(['hs-bell-book', 'good', `Bell, Book and Candle ${Math.ceil(me.bk)}s`]);
    if (me.se > 0) chips.push(['ws-sin-eater', 'gold', `Sin-Eater: ${Math.ceil(me.se)}s until it is settled`]);
    if (me.st) chips.push(['hs-standard', 'good', 'By the standard']);
    if (me.bg > 0) chips.push(['eye', 'bad', 'Beguiled']);
    if (me.wnd) chips.push(['heart', 'bad', `Wounded ${me.wnd}s`]);
    if (me.wd) chips.push(['gel', 'cool', 'Wading: slowed']);
    if (me.dl) chips.push(['skull', 'gold', 'Below ground']);
    const nb = inv ? Object.values(inv.boons || {}).reduce((a, n) => a + n, 0) : 0;
    if (nb) chips.push(['star', 'gold', `${nb} boon${nb > 1 ? 's' : ''}`]);
    return chips;
  }

  /** What you are fighting: name, level, health and what is wrong with it. */
  targetFrame(snap) {
    const el = this.el('target');
    const id = snap.me.tgt;
    const v = id != null ? this.scene.views.get(id) : null;
    if (!v || v.gone || snap.me.dead) { if (!el.hidden) el.hidden = true; return; }
    if (el.hidden) { el.hidden = false; this.placeTarget(); }
    const isP = v.kind === 'p';
    const name = isP ? (this.meta[v.id]?.n || 'Someone') : (this.meta[v.id]?.n || MONSTERS[v.extra]?.name || v.extra);
    this.txt('tgt-name', name);
    this.txt('tgt-lvl', 'lvl ' + v.level);
    this.width('tgt-fill', v.hp / 100);
    const tags = [];
    if (v.flags & F.MARKED) tags.push('marked');
    if (v.flags & F.ROOTED) tags.push('rooted');
    if (v.flags & F.BEGUILED) tags.push('beguiled');
    if (v.flags & F.ASLEEP) tags.push('asleep');
    if (v.flags & F.AFRAID) tags.push('afraid');
    if (v.flags & F.ENRAGED) tags.push('enraged');
    if (v.flags & F.SHIELD) tags.push('shielded');
    if (!isP && scaleOf(v.extra) > 1 && MONSTERS[v.extra]?.elite) tags.push('elite');
    if (v.extra === 'gorb_mother') tags.push('the Mother');
    this.html('tgt-tags', tags.map((t) => `<span>${t}</span>`).join(''));
    this.flag('target', 'ally', !!(v.flags & F.ALLY) && v.wk === this.faction);
  }

  /**
   * A red wedge at the screen edge pointing at whoever just hit the heir, so a
   * blow from off screen is never a mystery. One marker per attacker direction,
   * refreshed rather than stacked.
   * @param {number} sx @param {number} sz world position of the attacker
   */
  hitFrom(sx, sz) {
    const sc = this.scene, me = this.me;
    if (!sc || !me) return;
    const a = sc.project(sx, 1, sz), b = sc.project(me.x, 1, me.z);
    if (!a || !b) return;
    const dx = a[0] - b[0], dy = a[1] - b[1];
    if (Math.hypot(dx, dy) < 1) return;
    const ang = Math.atan2(dy, dx);
    const onScreen = a[0] > 40 && a[0] < sc.w - 40 && a[1] > 60 && a[1] < sc.h - 120;
    const key = Math.round(ang / 0.5);
    const host = $('hitdirs');
    if (!host) return;
    let el = /** @type {HTMLElement|null} */ (host.querySelector(`[data-k="${key}"]`));
    if (!el) { el = document.createElement('i'); el.dataset.k = String(key); host.append(el); }
    el.className = onScreen ? 'near' : '';
    el.style.setProperty('--a', ang + 'rad');
    el.style.left = b[0] + 'px'; el.style.top = b[1] + 'px';
    el.getAnimations().forEach((x) => x.cancel());
    el.animate([{ opacity: 1 }, { opacity: 1, offset: 0.5 }, { opacity: 0 }], { duration: 1100, easing: 'ease-out' }).onfinish = () => el?.remove();
  }

  /** Walking into a new region: its name and a line about it, on the rail. */
  areaBanner(me) {
    const now = performance.now();
    if (now < this.regionAt) return;
    this.regionAt = now + 600;
    if (me.dl) { this.regionId = 'delve:' + me.dl.id; return; }
    const r = regionAt(me.x, me.z);
    if (!r || r.id === this.regionId) return;
    const first = this.regionId == null;
    this.regionId = r.id;
    if (first) return;
    const R = REGION_BY_ID[r.id] || r;
    const col = R.side === 'witch' ? '#c9a6ff' : R.side === 'hunter' ? '#ffb27a' : '#ff8a7a';
    const band = Math.abs(me.z) >= VALLEY.havenEdge ? 'Haven' : Math.abs(me.z) >= VALLEY.frontierEdge ? (R.biome === 'hollows' || R.biome === 'reach' ? 'Hinterland' : 'Frontier') : 'Contested';
    const host = $('banner');
    const d = document.createElement('div');
    d.className = 'area';
    d.style.setProperty('--bc', col);
    d.innerHTML = `<small>${esc(band)}</small><b>${esc(R.name)}</b><span>${esc(R.line || '')}</span>`;
    host.replaceChildren(d);
    $('rail')?.classList.add('busy');
    setTimeout(() => { d.remove(); if (!host.childElementCount) $('rail')?.classList.remove('busy'); }, 5600);
  }

  /**
   * One ability button: a dark sweep that drains clockwise, a bright rim that
   * fills as it recharges, the seconds left (tenths under three), and a flash
   * the moment it is ready.
   * @param {HTMLElement} b @param {number} i @param {number} cd @param {number} max
   */
  cooldown(b, i, cd, max) {
    const el = /** @type {HTMLElement} */ (b.querySelector('.cd'));
    const p = cd > 0 && max > 0 ? Math.min(1, cd / max) : 0;
    const ps = p.toFixed(3);
    if (this.vals.get('cdp' + i) !== ps) { this.vals.set('cdp' + i, ps); el.style.setProperty('--p', ps); }
    const t = cd > 0 ? (cd < 3 ? cd.toFixed(1) : String(Math.ceil(cd))) : '';
    if (el.dataset.t !== t) el.dataset.t = t;
    const cooling = cd > 0;
    if (this.vals.get('cdc' + i) !== cooling) { this.vals.set('cdc' + i, cooling); b.classList.toggle('cooling', cooling); }
    if (this.lastCd[i] > 0.05 && cd <= 0) {
      b.animate([{ filter: 'brightness(1.9)', boxShadow: '0 0 0 0 rgba(255,255,255,.7)' }, { filter: 'brightness(1)', boxShadow: '0 0 0 16px rgba(255,255,255,0)' }], { duration: 550, easing: 'ease-out' });
    }
    this.lastCd[i] = cd;
  }

  /** Little dots on the bottom tabs when something there wants a look. */
  badges(snap, inv) {
    if (!inv) return;
    const me = snap.me;
    const dot = (tab, on) => {
      const b = document.querySelector(`#tabs button[data-tab="${tab}"]`);
      if (!b) return;
      let d = b.querySelector('.dot');
      if (on && !d) { d = document.createElement('i'); d.className = 'dot'; b.appendChild(d); }
      else if (!on && d) d.remove();
    };
    const better = (it) => {
      const d = ITEMS[it.k];
      if (!d || (d.fac && d.fac !== this.faction)) return false;
      const cur = inv.equip[d.slot];
      return !cur || gearScore(it, me.l) > gearScore(cur, me.l) * 1.02;
    };
    const home = me.rel === 0 || me.camp;
    dot('bag', inv.bag.items.some(better) || (home && inv.stash.items.some(better)) || !!me.bo);
    const Q = inv.quests;
    dot('quests', !!Q && Q.active.length === 0 && Q.offers.length > 0 && me.l >= 2);
    const perks = Object.entries(PERKS).some(([k, p]) => (inv.house.perks[k] || 0) < p.max && inv.house.renown >= p.cost((inv.house.perks[k] || 0) + 1));
    dot('house', perks || (home && Object.values(inv.stash.decor || {}).some((n) => n > 0)));
  }

  /** Per-frame: labels follow entities; minimap redraws a few times a second. */
  frame(snap, selfId) {
    if (!snap) return;
    const now0 = performance.now();
    const vdt = Math.min(0.1, (now0 - this.vialAt) / 1000);
    this.vialAt = now0;
    this.vessel.frame(vdt);
    this.channelBar(now0);
    const sc = this.scene;
    const H = sc.world.heightAt;
    const seen = new Set();
    const showNames = this.settings.names;
    const myLvl = snap.me.l;
    for (const v of sc.views.values()) {
      if (v.gone || (v.kind !== 'p' && v.kind !== 'm')) continue;
      if (Math.abs(v.z - sc.camT.z) > 30) continue;
      if (v.id === selfId) continue;
      const isP = v.kind === 'p';
      const boss = v.extra === 'gorb_mother';
      const tgt = v.flags & F.TARGETED;
      const hurt = v.hp < 100;
      if (!isP && !hurt && !tgt && !boss && !showNames && !this.meta[v.id]?.n) continue;
      if (sc.hiddenByFog(v.x, v.z)) continue;
      const B = bodyOf(v.kind, v.extra);
      const y = standY(sc.world, v.x, v.z, B.tall) + B.top;
      const p = sc.project(v.x, y, v.z);
      if (!p || p[0] < -40 || p[0] > sc.w + 40 || p[1] < -20 || p[1] > sc.h + 20) continue;
      seen.add(v.id);
      let el = this.labels.get(v.id);
      if (!el) {
        el = document.createElement('div');
        el.innerHTML = '<b></b><div class="hb"><i></i></div>';
        this.labelRoot.appendChild(el);
        this.labels.set(v.id, el);
        el._t = '';
      }
      let cls = 'lbl ', text;
      if (isP) {
        const m = this.meta[v.id];
        const ally = v.extra === this.faction;
        cls += v.flags & F.PARTY ? 'party' : ally ? 'ally' : 'foe';
        text = `${esc(m?.n || '?')}<em>${v.level}</em>`;
      } else {
        const d = MONSTERS[v.extra];
        const gap = v.level - myLvl;
        if (v.flags & F.ALLY) {
          cls += v.flags & F.MINE ? 'mine-pet' : 'ally-pet';
          text = esc(d?.name || v.extra);
        } else {
          const risen = this.meta[v.id]?.n;
          cls += risen ? 'mon elite risen' : boss ? 'mon boss' : scaleOf(v.extra) > 1 ? 'mon elite' : 'mon' + (gap >= 4 ? ' hi' : gap <= -6 ? ' lo' : '');
          text = `${esc(risen || d?.name || v.extra)}<em>${v.level}</em>`;
        }
      }
      if (el.className !== cls) el.className = cls;
      if (el._t !== text) { /** @type {HTMLElement} */ (el.firstChild).innerHTML = text; el._t = text; }
      const hb = /** @type {HTMLElement} */ (el.lastChild);
      hb.style.display = isP || hurt || tgt || boss || scaleOf(v.extra) > 1 ? '' : 'none';
      /** @type {HTMLElement} */ (hb.firstChild).style.width = v.hp + '%';
      el.style.transform = `translate(${p[0].toFixed(1)}px, ${p[1].toFixed(1)}px) translate(-50%, -100%)`;
    }
    // gatherable nodes close by get a small name tag
    const me = snap.me;
    for (const n of sc.delve ? [] : sc.nearNodes()) {
      if (Math.abs(n.x - me.x) > 7 || Math.abs(n.z - me.z) > 7 || sc.nodesDown.has(n.id)) continue;
      if (Math.hypot(n.x - me.x, n.z - me.z) > 7) continue;
      const p = sc.project(n.x, H(n.x, n.z) + (n.k === 'moonshard' ? 1.7 : 1.4), n.z);
      if (!p) continue;
      const key = 'n' + n.id;
      seen.add(key);
      let el = this.labels.get(key);
      if (!el) {
        el = document.createElement('div');
        el.className = 'lbl node';
        el.innerHTML = `<b>${esc(RESOURCES[n.k]?.name || n.k)}</b>`;
        this.labelRoot.appendChild(el);
        this.labels.set(key, el);
      }
      el.style.transform = `translate(${p[0].toFixed(1)}px, ${p[1].toFixed(1)}px) translate(-50%, -100%)`;
    }
    // delve mouths: name, level and how long until they collapse
    for (const d of sc.delve ? [] : sc.delves) {
      if (Math.abs(d.x - me.x) > 26 || Math.abs(d.z - me.z) > 26) continue;
      const p = sc.project(d.x, H(d.x, d.z) + 4.6, d.z);
      if (!p) continue;
      const key = 'd' + d.id;
      seen.add(key);
      let el = this.labels.get(key);
      if (!el) {
        el = document.createElement('div');
        el.className = 'lbl delve';
        el.innerHTML = '<b></b><small></small>';
        this.labelRoot.appendChild(el);
        this.labels.set(key, el);
        /** @type {HTMLElement} */ (el.firstChild).textContent = d.name;
      }
      const t = `level ${d.lvl} · collapses in ${fmtTime(Math.max(0, d.closes - snap.time))}`;
      const sm = /** @type {HTMLElement} */ (el.lastChild);
      if (sm.textContent !== t) sm.textContent = t;
      el.style.transform = `translate(${p[0].toFixed(1)}px, ${p[1].toFixed(1)}px) translate(-50%, -100%)`;
    }
    // what creatures are saying: a speech line over their heads for a few seconds
    for (const [id, sp] of this.speech) {
      const v = sc.views.get(id);
      if (now0 > sp.until || !v || v.gone || sc.hiddenByFog(v.x, v.z)) { if (now0 > sp.until || !v) this.speech.delete(id); continue; }
      const B = bodyOf(v.kind, v.extra);
      const p = sc.project(v.x, standY(sc.world, v.x, v.z, B.tall) + B.top + 0.9, v.z);
      if (!p) continue;
      const key = 's' + id;
      seen.add(key);
      let el = this.labels.get(key);
      if (!el) {
        el = document.createElement('div');
        el.innerHTML = '<span></span>';
        this.labelRoot.appendChild(el);
        this.labels.set(key, el);
      }
      const cls = 'lbl say' + (sp.big ? ' big' : '');
      if (el.className !== cls) el.className = cls;
      const sEl = /** @type {HTMLElement} */ (el.firstChild);
      if (sEl.textContent !== sp.text) sEl.textContent = sp.text;
      el.style.transform = `translate(${p[0].toFixed(1)}px, ${p[1].toFixed(1)}px) translate(-50%, -100%)`;
    }
    for (const [id, el] of this.labels) if (!seen.has(id)) { el.remove(); this.labels.delete(id); }

    const now = performance.now();
    if (now > this.mmAt && this.el('locb').classList.contains('open')) { this.mmAt = now + 220; this.drawMinimap(snap); }
  }

  /**
   * The minimap turns with the camera, so what is to your right on screen is
   * to your right on the map (the 3D camera looks along +z for witches, which
   * puts world -x on the right; a plain north-up map read mirrored).
   */
  drawMinimap(snap) {
    const c = this.mm, g = c.getContext('2d');
    if (!g) return;
    this.valley ||= valleyImage();
    const W = c.width, Hh = c.height;
    const u = W / (c.clientWidth || 96); // canvas pixels per CSS pixel
    const me = snap.me;
    // the local view: the world map itself, about 100 feet (30 m) round the heir
    const span = 60; // world metres across the circle
    const k = Hh / span;
    const yaw = this.scene.yaw;
    const rx = -Math.cos(yaw), rz = Math.sin(yaw), fx = Math.sin(yaw), fz = Math.cos(yaw);
    const cx = W / 2, cy = Hh / 2, R = W / 2;
    const toX = (x, z) => cx + ((x - me.x) * rx + (z - me.z) * rz) * k;
    const toY = (x, z) => cy - ((x - me.x) * fx + (z - me.z) * fz) * k;
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.clearRect(0, 0, W, Hh);
    g.save();
    g.beginPath(); g.arc(cx, cy, R, 0, 7); g.clip();
    g.fillStyle = '#17121c';
    g.fillRect(0, 0, W, Hh);
    const D = this.scene.delve;
    if (D) {
      // below ground: the delve's own floor plan, torches and portals
      const L = D.layout, ox = D.info.ox, oz = D.info.oz;
      g.fillStyle = 'rgba(150,130,110,.85)';
      for (let tz = 0; tz < L.N; tz++) for (let tx = 0; tx < L.N; tx++) {
        if (!L.tiles[tz * L.N + tx] || !D.seen[tz * L.N + tx]) continue;
        const x = ox + tx * 2 + 1, z = oz + tz * 2 + 1;
        if (Math.abs(x - me.x) > span || Math.abs(z - me.z) > span) continue;
        g.beginPath();
        const c = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([a, b2]) => [toX(x + a * 1.05, z + b2 * 1.05), toY(x + a * 1.05, z + b2 * 1.05)]);
        g.moveTo(c[0][0], c[0][1]); for (let i = 1; i < 4; i++) g.lineTo(c[i][0], c[i][1]); g.fill();
      }
      g.fillStyle = '#ffcf7a';
      for (const t of D.torches) if (!this.scene.hiddenByFog(t.x, t.z)) g.fillRect(toX(t.x, t.z) - u, toY(t.x, t.z) - u, 2 * u, 2 * u);
      for (const p of D.portals) { if ((p.hall && !D.info.cleared) || this.scene.hiddenByFog(p.x, p.z)) continue; g.fillStyle = '#9fd0ff'; g.beginPath(); g.arc(toX(p.x, p.z), toY(p.x, p.z), 3.5 * u, 0, 7); g.fill(); }
    } else {
      g.setTransform(k * rx, -k * fx, -k * rz, k * fz, cx, cy);
      g.translate(-(me.x + VALLEY.mapX), -(VALLEY.half - me.z));
      g.imageSmoothingEnabled = true;
      g.drawImage(this.valley, 0, 0);
      g.setTransform(1, 0, 0, 1, 0, 0);
    }
    // cave mouths nearby (rev10)
    if (!D) for (const net of this.scene.world.caves || []) for (const mo of net.mouths) {
      if (Math.abs(mo.x - me.x) > span || Math.abs(mo.z - me.z) > span) continue;
      const X = toX(mo.x, mo.z), Y = toY(mo.x, mo.z);
      g.fillStyle = mo.kind === 'contested' ? '#b8d4ff' : net.owner === 'witch' ? '#b88cff' : '#ff9a52'; g.strokeStyle = '#120e16'; g.lineWidth = u;
      g.beginPath(); g.arc(X, Y, 3.6 * u, Math.PI, 0); g.closePath(); g.fill(); g.stroke();
    }
    // delve mouths nearby
    if (!D) for (const d of this.scene.delves) {
      if (Math.abs(d.x - me.x) > span || Math.abs(d.z - me.z) > span) continue;
      const X = toX(d.x, d.z), Y = toY(d.x, d.z);
      g.fillStyle = d.kind === 'glade' ? '#8fffc0' : '#c9a6ff'; g.strokeStyle = '#120e16'; g.lineWidth = u;
      g.beginPath(); g.moveTo(X - 4 * u, Y + 3 * u); g.lineTo(X, Y - 4 * u); g.lineTo(X + 4 * u, Y + 3 * u); g.closePath(); g.fill(); g.stroke();
    }
    const w = this.scene.world;
    const vis = (x, z) => Math.abs(x - me.x) < span && Math.abs(z - me.z) < span;
    // gatherable nodes nearby: tiny green-gold glints
    g.fillStyle = 'rgba(190,255,150,.8)';
    for (const n of D ? [] : this.scene.nearNodes()) {
      if (Math.abs(n.x - me.x) > 40 || Math.abs(n.z - me.z) > 40 || this.scene.nodesDown.has(n.id)) continue;
      g.fillRect(toX(n.x, n.z) - u, toY(n.x, n.z) - u, 2 * u, 2 * u);
    }
    for (let i = 0; i < w.shrines.length; i++) {
      const sh = w.shrines[i], st = snap.obj.sh[i];
      if (!vis(sh.x, sh.z)) continue;
      g.fillStyle = st[1] === 'witch' ? '#b88cff' : st[1] === 'hunter' ? '#ff9a52' : '#ddd';
      g.beginPath(); g.arc(toX(sh.x, sh.z), toY(sh.x, sh.z), 3.5 * u, 0, 7); g.fill();
    }
    for (const L of w.lairs) {
      if (!vis(L.x, L.z)) continue;
      const st = snap.obj.lr?.find((x) => x[0] === L.id);
      g.strokeStyle = st?.[1] ? '#ff5a3c' : '#e0b070'; g.lineWidth = 1.4 * u;
      g.beginPath(); g.arc(toX(L.x, L.z), toY(L.x, L.z), 3.2 * u, 0, 7); g.stroke();
    }
    for (const ws of w.ways) {
      if (ws.hearth || ws.faction !== this.faction || !vis(ws.x, ws.z)) continue;
      const X = toX(ws.x, ws.z), Y = toY(ws.x, ws.z);
      g.fillStyle = this.scene.knownWays.has(ws.id) ? '#9fe6ff' : 'rgba(160,170,180,.5)';
      g.beginPath(); g.moveTo(X, Y - 4 * u); g.lineTo(X + 3 * u, Y); g.lineTo(X, Y + 4 * u); g.lineTo(X - 3 * u, Y); g.fill();
    }
    for (const t of [...Object.values(w.towns), ...w.camps]) {
      if (!vis(t.x, t.z)) continue;
      g.fillStyle = t.faction === 'witch' ? '#b88cff' : '#ff9a52';
      g.fillRect(toX(t.x, t.z) - 3 * u, toY(t.x, t.z) - 3 * u, 6 * u, 6 * u);
    }
    for (const q of this.quests || []) {
      if (q.x == null || !vis(q.x, q.z)) continue;
      g.fillStyle = '#ffe27a';
      let qx = toX(q.x, q.z), qy = toY(q.x, q.z);
      const qd = Math.hypot(qx - cx, qy - cy), qr = R - 6 * u;
      if (qd > qr) { qx = cx + (qx - cx) / qd * qr; qy = cy + (qy - cy) / qd * qr; }
      g.beginPath(); g.moveTo(qx, qy - 4 * u); g.lineTo(qx + 3.5 * u, qy); g.lineTo(qx, qy + 4 * u); g.lineTo(qx - 3.5 * u, qy); g.fill();
    }
    for (const v of this.scene.views.values()) {
      if (v.gone) continue;
      const X = toX(v.x, v.z), Y = toY(v.x, v.z);
      if (v.kind === 'm') { const big = v.extra === 'gorb_mother' || scaleOf(v.extra) > 1; g.fillStyle = big ? '#ffd36a' : 'rgba(220,90,70,.85)'; const s = (big ? 4 : 2.5) * u; g.fillRect(X - s / 2, Y - s / 2, s, s); }
      else if (v.kind === 'p' && v.id !== snap.you) { g.fillStyle = v.flags & F.PARTY ? '#8ff09a' : v.extra === this.faction ? '#9fd2ff' : '#ff6b6b'; g.beginPath(); g.arc(X, Y, 2.4 * u, 0, 7); g.fill(); }
    }
    // you: an arrow that points where your heir faces
    const self = this.scene.views.get(snap.you);
    const rot = self ? self.rot : 0;
    const dx = Math.sin(rot), dz = Math.cos(rot);
    const ax = dx * rx + dz * rz, ay = -(dx * fx + dz * fz);
    const s = 5.5 * u;
    g.fillStyle = '#fff'; g.strokeStyle = 'rgba(0,0,0,.7)'; g.lineWidth = 1.2 * u;
    g.beginPath();
    g.moveTo(cx + ax * s, cy + ay * s);
    g.lineTo(cx - ax * s * 0.6 - ay * s * 0.6, cy - ay * s * 0.6 + ax * s * 0.6);
    g.lineTo(cx - ax * s * 0.25, cy - ay * s * 0.25);
    g.lineTo(cx - ax * s * 0.6 + ay * s * 0.6, cy - ay * s * 0.6 - ax * s * 0.6);
    g.closePath(); g.fill(); g.stroke();
    // names of the places in view, as on the world map
    if (!D) {
      g.font = `700 ${Math.round(9 * u)}px "Alegreya Sans", system-ui, sans-serif`;
      g.textAlign = 'center'; g.textBaseline = 'middle'; g.lineJoin = 'round';
      const named = [
        ...w.regions.map((r) => ({ x: r.x, z: r.z, n: r.name, c: r.faction === 'witch' ? '#d9c6ff' : r.faction === 'hunter' ? '#ffd2ad' : '#f2ebdf' })),
        ...[...Object.values(w.towns), ...w.camps].map((t) => ({ x: t.x, z: t.z + 4, n: t.name, c: '#fff3dc' })),
        ...w.ways.filter((ws) => ws.name && ws.faction === this.faction && this.scene.knownWays.has(ws.id)).map((ws) => ({ x: ws.x, z: ws.z + 3, n: ws.name, c: '#bfeeff' })),
      ];
      for (const p of named) {
        if (!p.n) continue;
        const X = toX(p.x, p.z), Y = toY(p.x, p.z);
        if (Math.hypot(X - cx, Y - cy) > R - 10 * u) continue;
        g.lineWidth = 3 * u; g.strokeStyle = 'rgba(10, 7, 14, .85)'; g.strokeText(p.n, X, Y);
        g.fillStyle = p.c; g.fillText(p.n, X, Y);
      }
    }
    // the glass: a soft dark edge inside the brass ring
    const edge = g.createRadialGradient(cx, cy, R * 0.72, cx, cy, R);
    edge.addColorStop(0, 'rgba(10, 7, 14, 0)'); edge.addColorStop(1, 'rgba(10, 7, 14, .65)');
    g.fillStyle = edge; g.fillRect(0, 0, W, Hh);
    g.restore();
  }

  /** Swap the two banners: the map first, or where you stand first. */
  flipMap() {
    const left = !document.body.classList.contains('mapleft');
    document.body.classList.toggle('mapleft', left);
    store.set('hud.mapleft', left);
    this.placeTarget();
  }

  /**
   * Hang the target frame under the standing banner, rolled or unrolled, in
   * the gap between the heir card and the map banner. The map banner's own
   * drop never moves it.
   */
  placeTarget() {
    const evb = $('evb'), tgt = $('target');
    if (!evb || !tgt) return;
    const host = (tgt.offsetParent || tgt.parentElement || document.body).getBoundingClientRect();
    const rel = (/** @type {DOMRect} */ r) => ({ left: r.left - host.left, right: r.right - host.left, top: r.top - host.top, bottom: r.bottom - host.top });
    const others = ['card', 'locb', 'mapbtns'].map((id) => $(id)).filter(Boolean).map((e) => rel(e.getBoundingClientRect()));
    const spot = targetSpot(rel(evb.getBoundingClientRect()), others, host.width);
    const st = tgt.style;
    st.setProperty('--tgx', spot.x + 'px');
    st.setProperty('--tgy', spot.top + 'px');
    st.setProperty('--tgw', spot.w + 'px');
  }

  /** The gather / recall bar, filled smoothly from empty to full on the client's clock. */
  channelBar(now) {
    const c = this.chan;
    const r = this.chanClock.step(c ? c.kind : null, c ? c.t : 0, c ? c.dur : 0, now);
    this.flag('channel', 'on', r.on);
    if (!r.on) return;
    this.txt('channel-label', CHANNEL_LABEL[r.kind || 'gather']);
    this.width('channel-fill', r.frac);
  }

  /** Roll a banner up, or let it down. */
  setRoll(id, open) {
    const b = $(id);
    b.classList.toggle('open', open);
    b.setAttribute('aria-expanded', String(open));
    if (id === 'locb' && open) this.mmAt = 0;
  }

  /** A tap on a banner: unroll it, or roll it back up. Kept per device. */
  toggleRoll(id) {
    const open = !$(id).classList.contains('open');
    this.setRoll(id, open);
    store.set('hud.open.' + id, open);
  }

  /**
   * The first banner: where you stand. Rolled up it shows only your score and
   * place; unrolled, the time left and the heirs just ahead of you and just
   * behind. The season's world numbers (its clock and the two peoples' tally)
   * hang under the map instead, since they are about the valley, not you.
   * @param {any} se snap.obj.se
   */
  standing(se) {
    const st = se.st || ['s', 0, 0, 0, '', 0, '', 0];
    const [mode, score, place, of, upN, upS, dnN, dnS] = st;
    const raid = mode === 'r';
    this.flag('evb', 'raid', raid);
    this.txt('ev-score', String(score));
    this.txt('ev-place', place ? ordinal(place) : '—');
    // the time never splits across two lines
    // on the calendar the season is named for its part of the year ("Winter · ends in 5h 2m")
    const sname = seasonLabel(se);
    const what = raid ? `Raid Night · <span class="nw">${fmtTime(se.rl)} left</span>` : `${esc(sname)} · ends <span class="nw">in ${fmtLong(se.left)}</span>`;
    this.html('ev-what', what);
    // the narrow cloth has room for a name and a gap, so the arrow stands in for their place (yours is on the head);
    // a gap of nothing is a tie, and +0 reads like a bug, so it shows only once there is one
    const gap = (n) => (n > 0 ? `<b>${n}</b>` : '');
    this.html('ev-ahead', upN ? `<i>▲</i><span title="${ordinal(place - 1)}">${esc(upN)}</span>${gap(upS - score)}` : place === 1 ? '<i>▲</i><span>No one ahead</span>' : '');
    this.html('ev-behind', dnN ? `<i>▼</i><span title="${ordinal(place + 1)}">${esc(dnN)}</span>${gap(score - dnS)}` : '');
    // how to climb: one way at a time, turning over every few seconds, the one that would pass the heir ahead first
    const tips = climbTips(raid, this.faction, upN ? upS - score : 0);
    const tip = tips[Math.floor(performance.now() / TIP_EVERY) % tips.length];
    this.html('ev-tip', `${esc(tip[0])}${tip[1] ? ` <b>${esc(tip[1])}</b>` : ''}`);
    this.txt('ev-next', raid ? 'Hold two shrines to breach their bastion' : `Raid Night in ${fmtTime(se.rl)}`);
    const label = `${raid ? 'Raid Night' : sname}: ${raid ? 'renown this raid' : 'renown'} ${score}, ${place ? ordinal(place) + ' of ' + of : 'not placed'}. Tap to ${this.el('evb').classList.contains('open') ? 'roll up' : 'unroll'}`;
    if (this.vals.get('ev:lbl') !== label) { this.vals.set('ev:lbl', label); this.el('evb').setAttribute('aria-label', label); }
    // the valley's numbers, under the map (the season clock already hangs on the standing banner)
    this.html('world-score', `<b class="w">Witches ${se.sc.witch}</b> <span>·</span> <b class="h">${se.sc.hunter} Hunters</b>`);
    // the valley's year (a real week), under that
    const yr = yearLine(se.cal);
    this.txt('world-year', yr);
    if (se.cal && this.vals.get('yr:k') !== se.cal[1]) { this.vals.set('yr:k', se.cal[1]); this.el('world-year').className = se.cal[1]; }
  }

  /**
   * Today's events, one line at the foot of the standing banner: each event in
   * turn with your place in it. A tap opens the full rankings.
   */
  dailyLine() {
    const ev = this.dy?.ev;
    if (!ev || !ev.length) { this.html('ev-daily', ''); return; }
    // turns over with the tips, half a beat behind them so the two never change together
    const i = Math.floor((performance.now() + TIP_EVERY / 2) / TIP_EVERY) % ev.length;
    const [name, , place, , cat] = ev[i];
    const ic = DAILY_ICON[cat] || 'star';
    // the cloth is narrow: the head says it is today's and your place, the name gets a line of its own
    this.html('ev-daily', `<svg class="ic"><use href="#i-${ic}"/></svg><small>Today</small>${place ? `<b>${ordinal(place)}</b>` : '<b class="go">Join</b>'}<i>›</i><span>${esc(name)}</span>`);
  }

  /**
   * rev16: the day's omen. Told once a day with a banner, then kept as one
   * line on the standing banner for when you unroll it.
   * @param {{om?:string, day?:number}} dy
   */
  omen(dy) {
    const O = dy.om ? OMENS[dy.om] : null;
    if (!O) { this.html('ev-omen', ''); return; }
    if (this.vals.get('omen') === dy.om) return;
    this.vals.set('omen', dy.om);
    this.html('ev-omen', `<svg class="ic"><use href="#i-${O.icon}"/></svg><span><b>${esc(O.name)}</b> <small>${esc(O.line)}</small></span>`);
    const seen = `${dy.day}:${dy.om}`;
    if (store.get('omen.seen') === seen) return;
    store.set('omen.seen', seen);
    this.splash({ title: O.name, sub: 'Today’s omen', icon: O.icon, color: '#c9b2ff', lines: [esc(O.line)] });
  }

  /** The House Well's bucket hangs under the first banner while the well is full. */
  well(inv) {
    const w = inv?.house?.well;
    const ready = !!w?.r;
    if (this.vals.get('well') !== ready) { this.vals.set('well', ready); this.el('btn-well').hidden = !ready; }
  }

  /** Floating combat text and gains. */
  number(x, y, z, text, cls) {
    const p = this.scene.project(x, y, z);
    if (!p) return;
    const el = this.dmgPool.pop() || document.createElement('div');
    el.className = 'dmg ' + cls;
    el.textContent = text;
    el.style.left = p[0] + (Math.random() - 0.5) * 22 + 'px';
    el.style.top = p[1] + 'px';
    this.labelRoot.appendChild(el);
    setTimeout(() => { el.remove(); if (this.dmgPool.length < 40) this.dmgPool.push(el); }, 900);
  }

  feed(msg, kind) {
    const f = $('feed');
    const d = document.createElement('div');
    d.className = kind || '';
    d.textContent = msg;
    f.appendChild(d);
    while (f.children.length > 4) f.firstChild?.remove();
    setTimeout(() => d.remove(), 7000);
  }

  /** A creature says something: it floats over its head for a few seconds. */
  speak(id, text, big = false) {
    this.speech.set(id, { text, until: performance.now() + (big ? 6000 : 3800), big });
  }

  /**
   * Someone at the hearth (or the valley itself) says something to you. Lasts
   * longer than a toast, with the speaker's name in front.
   * @param {string|null|undefined} who @param {string} text
   */
  say(who, text) {
    const t = $('toasts');
    const d = document.createElement('div');
    d.className = 'say' + (who ? '' : ' narr');
    d.innerHTML = (who ? `<b>${esc(who)}</b>` : '') + `<span>${esc(text)}</span>`;
    t.appendChild(d);
    while (t.children.length > 3) t.firstChild?.remove();
    setTimeout(() => d.remove(), 6500);
  }

  toast(msg, kind = 'info', ic = '') {
    const t = $('toasts');
    // the same line twice in a row just refreshes the first
    const lastEl = /** @type {HTMLElement|null} */ (t.lastElementChild);
    if (lastEl && lastEl.dataset.msg === msg) { lastEl.style.animation = 'none'; void lastEl.offsetWidth; lastEl.style.animation = ''; return; }
    const d = document.createElement('div');
    d.className = kind;
    d.dataset.msg = msg;
    const icn = ic || TOAST_ICON[kind] || '';
    d.innerHTML = (icn ? `<svg><use href="#i-${icn}"/></svg>` : '') + `<span>${esc(msg)}</span>`;
    t.appendChild(d);
    while (t.children.length > 3) t.firstChild?.remove();
    setTimeout(() => d.remove(), 3600);
  }

  /**
   * A small celebration card in the middle of the screen: crafting, levels,
   * lair chests, errands. Queued so two never overlap; tap to skip.
   * @param {{title:string, sub?:string, icon?:string, crest?:boolean, color?:string, kind?:string, lines?:string[], big?:boolean}} o
   */
  splash(o) {
    this.splashQ.push(o);
    if (this.splashQ.length > 4) this.splashQ.shift();
    if (!this.splashBusy) this.nextSplash();
  }

  nextSplash() {
    const o = this.splashQ.shift();
    const root = $('splash');
    if (!o) { this.splashBusy = false; return; }
    this.splashBusy = true;
    const el = document.createElement('div');
    el.className = 'spl ' + (o.kind || '') + (o.big ? ' big' : '');
    if (o.color) el.style.setProperty('--c', o.color);
    el.innerHTML = `<div class="rays"></div><div class="ic${o.crest ? ' crest' : ''}">${o.icon ? pic(o.icon) : ''}</div>
      <div class="tx"><small>${esc(o.kind === 'level' ? 'Level up' : o.sub || '')}</small><b class="t">${esc(o.title)}</b>${(o.lines || []).map((l) => `<span>${l}</span>`).join('')}</div>`;
    root.appendChild(el);
    const done = () => { if (!el.isConnected) return; el.classList.add('out'); setTimeout(() => { el.remove(); this.nextSplash(); }, 260); };
    el.addEventListener('pointerdown', (e) => { e.stopPropagation(); done(); });
    setTimeout(done, o.big ? 2600 : 1900);
  }

  /**
   * Full-valley map for the Map modal: the pill, its bands and hinterlands,
   * every named place, lairs, waystones, errands and people you can see.
   * view = {zoom, x, y}: how close, and the point of the valley in the middle.
   * Names are laid down in order of use and only where there is room, so more
   * of them show the closer you look. view.pick names one thing whatever the
   * crowding (the tapped place, a delve from the list).
   * Returns what can be tapped: [{kind, id, name, x, y}].
   * @param {HTMLCanvasElement} canvas @param {any} snap @param {any} extra @param {any} inv
   * @param {{zoom:number, x:number, y:number, pick?:string}} [view]
   */
  drawMap(canvas, snap, extra, inv, view = { zoom: 1, x: 0, y: 0 }) {
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const W = canvas.clientWidth, Hh = canvas.clientHeight;
    if (canvas.width !== Math.round(W * dpr) || canvas.height !== Math.round(Hh * dpr)) { canvas.width = Math.round(W * dpr); canvas.height = Math.round(Hh * dpr); }
    const g = canvas.getContext('2d');
    if (!g) return [];
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.clearRect(0, 0, W, Hh);
    this.valley ||= valleyImage();
    const flip = this.faction === 'hunter' ? -1 : 1;
    const pad = 10;
    const zoom = Math.max(1, Math.min(MAP_ZOOM, view.zoom));
    const k = zoom * mapScale(W, Hh, pad);
    const cx = W / 2 + view.x * flip * k, cy = Hh / 2 + view.y * flip * k;
    // x is mirrored relative to a "north-up" map: the camera looks toward
    // +z for witches, so world -x is on the right of the screen.
    const toX = (x) => cx - x * flip * k;
    const toY = (z) => cy - z * flip * k;
    g.save();
    g.translate(cx, cy);
    g.scale(-k * flip, k * flip);
    g.translate(-VALLEY.mapX, -VALLEY.half);
    g.drawImage(this.valley, 0, 0);
    g.restore();
    // rev26: the Deeps under the mountains, where the valley picture ends:
    // every tunnel faintly, what you have walked brighter, and each one's name
    const caveNames = this.drawDeeps(g, cx, cy, k, flip);
    // outline
    g.strokeStyle = 'rgba(0,0,0,.55)'; g.lineWidth = 1.2;
    g.beginPath();
    outlinePoly(8).forEach(([x, z], i) => (i ? g.lineTo(toX(x), toY(z)) : g.moveTo(toX(x), toY(z))));
    g.closePath(); g.stroke();
    const w = this.scene.world;
    // marks grow a little as you look closer
    const mk = Math.min(1.7, 0.85 + zoom * 0.15);
    g.textAlign = 'center';
    // band names and what death means there, on whichever side of the
    // valley has more room at that height (the hinterland lobes bulge out)
    g.font = '700 12px "Alegreya Sans", sans-serif';
    g.lineJoin = 'round';
    // (close up they would only be in the way: the region names carry it there)
    for (let i = 0; i < 5 && zoom < 1.7; i++) {
      const zc = [-350, -172, 0, 172, 350][i];
      const rel = relZone(this.faction, zc);
      const ly = toY(zc);
      const [el, er] = edges(zc);
      const sx0 = Math.min(toX(el), toX(er)), sx1 = Math.max(toX(el), toX(er));
      const leftRoom = sx0 > W - sx1;
      g.textAlign = leftRoom ? 'left' : 'right';
      const lx = leftRoom ? 6 : W - 6;
      const rule = rel === 4 ? 'Warded' : RULINGS[rel === 0 ? 'safe' : rel === 1 ? 'fallen' : 'slain'].name;
      g.strokeStyle = 'rgba(14,11,18,.9)'; g.lineWidth = 3.5;
      g.strokeText(ZONES[i].short, lx, ly - 3); g.strokeText(rule, lx, ly + 10);
      g.fillStyle = 'rgba(242,235,223,.95)';
      g.fillText(ZONES[i].short, lx, ly - 3);
      g.fillStyle = rel >= 2 ? '#ff9a8a' : rel === 1 ? '#ffc98a' : '#a8e0a8';
      g.fillText(rule, lx, ly + 10);
    }
    g.textAlign = 'center';
    const dot = (x, z, r, col) => { g.fillStyle = col; g.beginPath(); g.arc(toX(x), toY(z), r * mk, 0, 7); g.fill(); };
    /** names to lay down, most useful first: [priority, x, y, text, colour, font, kind:id] */
    const names = [];
    /** @type {{kind:string, id:any, name:string, x:number, y:number}[]} */
    const hits = [];
    const name = (pri, x, z, text, col, key, dy = 13, font = '700 12px') => {
      const X = toX(x), Y = toY(z);
      if (X < -40 || X > W + 40 || Y < -20 || Y > Hh + 20) return;
      names.push([view.pick === key ? -1 : pri, X, Y + dy, text, col, font]);
      const [kind, id] = key.split(':');
      hits.push({ kind, id: +id, name: text, x: X, y: Y });
    };
    for (const [x, z, text] of caveNames) names.push([2, toX(x), toY(z), text, '#d8c8b0', zoom > 1.6 ? 'italic 700 14px' : 'italic 600 11px']);
    // the caves' mouths, as on the little map
    for (const net of w.caves || []) for (const mo of net.mouths) {
      const X = toX(mo.x), Y = toY(mo.z);
      g.fillStyle = mo.kind === 'contested' ? '#b8d4ff' : net.owner === 'witch' ? '#b88cff' : '#ff9a52'; g.strokeStyle = '#120e16'; g.lineWidth = 1;
      g.beginPath(); g.arc(X, Y, 3.6 * mk, Math.PI, 0); g.closePath(); g.fill(); g.stroke();
    }
    for (const r of w.regions) {
      const col = r.faction ? (r.faction === 'witch' ? '#cdb6ff' : '#ffc79a') : 'rgba(242,235,223,.8)';
      names.push([2, toX(r.x), toY(r.z), r.name, col, zoom > 1.6 ? 'italic 700 15px' : 'italic 600 12px']);
    }
    const seen = new Set(inv?.ledger?.seen || []);
    for (const l of w.landmarks) {
      if (seen.has(l.id)) { dot(l.x, l.z, 1.8, 'rgba(255,255,255,.85)'); name(5, l.x, l.z, l.name, '#f4ecdc', 'place:' + l.id); }
      else { g.fillStyle = 'rgba(255,255,255,.28)'; g.font = `700 ${8 * mk}px sans-serif`; g.fillText('?', toX(l.x), toY(l.z) + 3 * mk); }
    }
    for (const f of ['witch', 'hunter']) { const t = w.towns[f]; dot(t.x, t.z, 5, f === 'witch' ? '#b88cff' : '#ff9a52'); }
    for (const c of w.camps) { g.fillStyle = c.faction === 'witch' ? '#b88cff' : '#ff9a52'; g.fillRect(toX(c.x) - 3.5 * mk, toY(c.z) - 3.5 * mk, 7 * mk, 7 * mk); if (c.name) name(4, c.x, c.z, c.name, '#ffe0c0', 'camp:' + w.camps.indexOf(c)); }
    w.bastions.forEach((b, i) => { const st = snap.obj.bs[i]; dot(b.x, b.z, 4.5, st[2] ? '#555' : b.faction === 'witch' ? '#8a5cd6' : '#d6742e'); });
    w.shrines.forEach((s, i) => { const st = snap.obj.sh[i]; dot(s.x, s.z, 4.5, st[1] === 'witch' ? '#b88cff' : st[1] === 'hunter' ? '#ff9a52' : '#ddd'); });
    dot(w.warren.x, w.warren.z, extra?.boss ? 6 : 4, extra?.boss ? '#ffd36a' : '#6d6a50');
    for (const L of w.lairs) {
      g.strokeStyle = '#e0b070'; g.lineWidth = 1.5;
      g.beginPath(); g.arc(toX(L.x), toY(L.z), 3.5 * mk, 0, 7); g.stroke();
      if (zoom < 1.7) { g.fillStyle = '#e0b070'; g.font = '700 9px sans-serif'; g.fillText(String(L.lvl), toX(L.x), toY(L.z) - 6); }
      else name(4, L.x, L.z, `${L.name} · ${L.lvl}`, '#f0c890', 'lair:' + L.id);
    }
    const known = new Set(inv?.ways || []);
    for (const ws of w.ways) {
      if (ws.faction !== this.faction || ws.hearth) continue;
      const on = known.has(ws.id);
      const X = toX(ws.x), Y = toY(ws.z);
      g.fillStyle = on ? '#9fe6ff' : 'rgba(160,170,180,.45)';
      g.beginPath(); g.moveTo(X, Y - 5 * mk); g.lineTo(X + 3.5 * mk, Y); g.lineTo(X, Y + 5 * mk); g.lineTo(X - 3.5 * mk, Y); g.fill();
      if (on) name(3, ws.x, ws.z, ws.name, '#bdeeff', 'way:' + ws.id);
    }
    for (const q of inv?.quests?.active || []) {
      if (q.x == null) continue;
      g.fillStyle = '#ffe27a';
      const X = toX(q.x), Y = toY(q.z);
      g.beginPath(); g.moveTo(X, Y - 6); g.lineTo(X + 4.5, Y); g.lineTo(X, Y + 6); g.lineTo(X - 4.5, Y); g.fill();
      g.strokeStyle = '#3a2a10'; g.lineWidth = 1; g.stroke();
      name(1, q.x, q.z, q.title, '#ffe27a', 'errand:' + q.id, 17);
    }
    for (const d of this.scene.delves) {
      const X = toX(d.x), Y = toY(d.z);
      g.fillStyle = d.kind === 'glade' ? '#8fffc0' : '#c9a6ff'; g.strokeStyle = '#120e16'; g.lineWidth = 1;
      g.beginPath(); g.moveTo(X - 5.5 * mk, Y + 4.2 * mk); g.lineTo(X, Y - 6 * mk); g.lineTo(X + 5.5 * mk, Y + 4.2 * mk); g.closePath(); g.fill(); g.stroke();
      if (view.pick === 'delve:' + d.id) { g.strokeStyle = '#ffe27a'; g.lineWidth = 2; g.beginPath(); g.arc(X, Y, 12 * mk, 0, 7); g.stroke(); }
      name(0, d.x, d.z, `${d.name} · ${d.lvl}`, d.kind === 'glade' ? '#b8ffd8' : '#e2d2ff', 'delve:' + d.id, 18);
    }
    for (const [x, z] of extra?.allies || []) dot(x, z, 1.8, '#9fd2ff');
    for (const [x, z] of extra?.foes || []) dot(x, z, 2.4, '#ff6b6b');
    // rev16: the risen, wherever they walk: a pale ring with a dark heart
    for (const [x, z] of extra?.risen || []) {
      const X = toX(x), Y = toY(z);
      g.fillStyle = '#bff0dc'; g.beginPath(); g.arc(X, Y, 4, 0, 7); g.fill();
      g.fillStyle = '#16221d'; g.beginPath(); g.arc(X, Y, 1.8, 0, 7); g.fill();
    }
    // rev10: your pass's beacon is lit: enemy heirs on your side's ground
    for (const [x, z] of snap.me.bc || []) { dot(x, z, 3.4, '#ffa23a'); dot(x, z, 1.6, '#3a1a08'); }
    for (const m of snap.party) dot(m.x, m.z, 2.6, '#8ff09a');
    // grudge: the heir of the House that took your last one, when near
    const gr = extra?.grudge;
    if (gr) {
      const X = toX(gr.x), Y = toY(gr.z);
      g.strokeStyle = '#ff3b3b'; g.lineWidth = 2.2;
      g.beginPath(); g.moveTo(X - 4.5, Y - 4.5); g.lineTo(X + 4.5, Y + 4.5); g.moveTo(X + 4.5, Y - 4.5); g.lineTo(X - 4.5, Y + 4.5); g.stroke();
      g.beginPath(); g.arc(X, Y, 7.5, 0, 7); g.stroke();
      g.font = '700 9px "Alegreya Sans", sans-serif'; g.lineWidth = 3; g.strokeStyle = 'rgba(14,11,18,.9)';
      const lbl = `${gr.n} · grudge`;
      g.strokeText(lbl, X, Y - 11); g.fillStyle = '#ff8a8a'; g.fillText(lbl, X, Y - 11);
    }
    // the names, where there is room: a name that would run into one already down waits for a closer look
    const laid = [];
    g.textAlign = 'center';
    g.lineWidth = 3.5; g.strokeStyle = 'rgba(14,11,18,.92)';
    names.sort((a, b) => a[0] - b[0]);
    for (const [pri, x0, y, text, col, font] of names) {
      g.font = `${font} "Alegreya Sans", sans-serif`;
      const hw = g.measureText(text).width / 2 + 3;
      const x = Math.max(hw, Math.min(W - hw, x0));
      // a name pushed in from the edge of the map still belongs to its mark
      if (Math.abs(x - x0) > hw) continue;
      const box = [x - hw, y - 11, x + hw, y + 4];
      if (pri >= 0 && laid.some((b) => box[0] < b[2] && box[2] > b[0] && box[1] < b[3] && box[3] > b[1])) continue;
      laid.push(box);
      g.strokeText(text, x, y); g.fillStyle = col; g.fillText(text, x, y);
    }
    // you, with a soft wedge showing which way the camera looks (below in the
    // Deeps, right under the ground where the cave lies)
    const meX = surfaceX(this.scene.world, snap.me.x);
    {
      const yaw = this.scene.yaw, fx = Math.sin(yaw), fz = Math.cos(yaw);
      const X = toX(meX), Y = toY(snap.me.z);
      const ax = toX(meX + fx * 40) - X, ay = toY(snap.me.z + fz * 40) - Y;
      const a = Math.atan2(ay, ax), L = Math.hypot(ax, ay);
      const grd = g.createRadialGradient(X, Y, 2, X, Y, L);
      grd.addColorStop(0, 'rgba(255,255,255,.45)'); grd.addColorStop(1, 'rgba(255,255,255,0)');
      g.fillStyle = grd;
      g.beginPath(); g.moveTo(X, Y); g.arc(X, Y, L, a - 0.45, a + 0.45); g.closePath(); g.fill();
    }
    dot(meX, snap.me.z, 4.5, '#fff');
    g.strokeStyle = '#000'; g.lineWidth = 1; g.beginPath(); g.arc(toX(meX), toY(snap.me.z), 4.5, 0, 7); g.stroke();
    void FACTION_INFO; void RESOURCES; void LAIR_KINDS;
    return hits;
  }

  /**
   * rev26: the cave networks on the valley map, drawn where they lie under
   * the mountains: each tunnel faintly, the tiles you have walked brighter.
   * Returns [x, z, name] for each network's label.
   */
  drawDeeps(g, cx, cy, k, flip) {
    const out = [];
    const D = this.scene.delve;
    for (const net of this.scene.world.caves || []) {
      let img = this.deepImg.get(net.id);
      if (!img) {
        img = { all: tileCanvas(net, null, [112, 98, 88, 110]), seen: null, n: -1 };
        this.deepImg.set(net.id, img);
      }
      const seen = seenOf(net.id, D);
      if (seen) {
        let n = 0;
        for (let i = 0; i < seen.length; i++) n += seen[i];
        if (n !== img.n) { img.seen = tileCanvas(net, seen, [176, 156, 128, 235]); img.n = n; }
      }
      g.save();
      g.translate(cx - flip * k * net.x0, cy - flip * k * net.z0);
      g.scale(-flip * k * CTILE, -flip * k * CTILE);
      g.imageSmoothingEnabled = false;
      g.drawImage(img.all, 0, 0);
      if (img.seen) g.drawImage(img.seen, 0, 0);
      g.restore();
      out.push([net.hall.x, net.hall.z, net.name]);
    }
    return out;
  }

  /** Errand tracker under the party frames. */
  tracker(inv) {
    const el = $('tracker');
    if (!el) return;
    const qs = inv?.quests?.active || [];
    this.quests = qs;
    // rev23: one slim line, the errand you last got on with; a tap shows the rest
    let moved = null;
    for (const q of qs) { const was = this.trackHave.get(q.id); if (was != null && q.have > was) moved = q.id; this.trackHave.set(q.id, q.have); }
    if (moved != null) this.trackTop = moved;
    const open = !!store.get('errandsOpen', false);
    const top = qs.find((q) => q.id === this.trackTop && q.have < q.need) || qs.find((q) => q.have < q.need) || qs[0];
    const line = (q, more) => `<div class="${q.have >= q.need ? 'done' : ''}" data-q="${q.id}"><b>${esc(q.title)}</b><span>${q.have >= q.need ? 'done' : q.need > 1 ? `${q.have}/${q.need}` : ''}</span>${more ? `<i>+${more}</i>` : ''}</div>`;
    const html = !top ? '' : open ? qs.map((q) => line(q, 0)).join('') : line(top, qs.length - 1);
    if (this.trackerHtml !== html) { el.innerHTML = html; this.trackerHtml = html; el.setAttribute('aria-expanded', String(open)); }
    if (moved != null) /** @type {HTMLElement|null} */ (el.querySelector(`[data-q="${moved}"]`))?.animate([{ filter: 'brightness(1.9)' }, { filter: 'none' }], { duration: 900, easing: 'ease-out' });
  }

  /** Fold or unfold the errands under the heir card; the choice is kept. */
  toggleTracker() {
    store.set('errandsOpen', !store.get('errandsOpen', false));
    this.tracker({ quests: { active: this.quests || [] } });
  }

  /** The place name in its banner: shrunk until the whole of it shows. */
  fitZone() {
    const b = this.el('zone-name'), name = b.textContent || '';
    b.style.fontSize = '';
    // two words may take two lines
    b.classList.toggle('sm', name.length > 10 && name.includes(' '));
    let px = parseFloat(getComputedStyle(b).fontSize) || 15;
    while (px > 10 && b.scrollWidth > b.clientWidth) { px -= 0.5; b.style.fontSize = px + 'px'; }
  }

  /** Lair or delve banner (wave / timer) and the contextual action button. */
  context(snap) {
    const me = snap.me;
    const w = this.scene.world;
    const bar = $('lairbar');
    const mine = (snap.obj.lr || []).find((x) => x[1] && x[5]);
    const dl = me.dl;
    if (dl) {
      bar.hidden = false;
      const left = Math.max(0, dl.closes - snap.time);
      const txt = `${dl.name} · lvl ${dl.lvl} · ${dl.cleared ? 'cleared' : dl.keeper ? `keeper ${dl.keeper}%` : 'keeper waits'} · ${fmtTime(left)}`;
      if (bar.textContent !== txt) bar.textContent = txt;
      bar.classList.toggle('urgent', left < 60);
    } else if (mine) {
      const L = w.lairs[mine[0]];
      bar.hidden = false;
      const txt = `${L.name} · wave ${mine[2]}/${mine[3]} · ${fmtTime(mine[4])}`;
      if (bar.textContent !== txt) bar.textContent = txt;
    } else bar.hidden = true;
    const btn = $('btn-ctx');
    let label = '', act = '';
    const cv = !dl && !me.dead ? caveAction(w, me, this.faction) : null;
    if (cv) { label = cv.label; act = cv.act; }
    else if (dl && !me.dead) {
      const D = this.scene.delve;
      const near = D && D.portals.some((p) => (!p.hall || dl.cleared) && Math.hypot(p.x - me.x, p.z - me.z) < 3.5);
      if (near) { label = 'Climb out of the delve'; act = 'dexit'; }
    } else if (me.dv >= 0 && !me.dead) {
      const d = this.scene.delves.find((x) => x.id === me.dv);
      if (d) { label = `Enter the ${d.name} · lvl ${d.lvl}`; act = 'delve:' + d.id; }
    } else if (me.lair >= 0 && !me.dead) {
      const L = w.lairs[me.lair];
      const st = (snap.obj.lr || []).find((x) => x[0] === me.lair);
      if (st && !st[1]) {
        if (st[6] > 0) { label = `${L.name} rests · ${fmtTime(st[6])}`; act = 'none'; }
        else { label = `Rouse ${L.name} · lvl ${L.lvl}`; act = 'rouse:' + L.id; }
      } else if (st && st[1] && !st[5]) { label = 'Another House holds this lair'; act = 'none'; }
    } else if (me.way >= 0 && !me.dead && !me.tr) {
      label = me.way === w.ways.find((x) => x.faction === this.faction && x.hearth)?.id ? 'Waystones: travel' : `${w.ways[me.way].name}: travel`;
      act = 'travel';
    } else if (!me.dead) {
      // rev10: a fire to light, or something to do on the pass (beacon, cairn, gate, a search)
      const fire = me.lg > 0 ? null : (me.fi || []).find((f) => Math.hypot(f[1] - me.x, f[2] - me.z) < 3 && f[3] >= 0 && f[3] < 200);
      if (me.lg > 0) { label = 'Lighting…'; act = 'none'; }
      else if (fire) { label = 'Light the fire'; act = 'fire:' + fire[0]; }
      else if (me.pa) { label = me.pa[0]; act = `area:${me.pa[1]}:${me.pa[2]}`; }
    }
    btn.hidden = !label;
    if (label && btn.textContent !== label) btn.textContent = label;
    // rev10: the lantern, below in the Deeps only
    const lamp = $('btn-lamp');
    if (lamp) {
      const self = this.scene.selfId != null ? this.scene.views.get(this.scene.selfId) : null;
      const on = !!(self && self.flags & F.LIT);
      lamp.hidden = !me.cv || me.dead;
      lamp.classList.toggle('on', on);
      lamp.dataset.on = on ? '1' : '0';
      const t = on ? 'Put your lamp out' : 'Light your lamp';
      if (lamp.getAttribute('aria-label') !== t) lamp.setAttribute('aria-label', t);
    }
    btn.dataset.act = act;
    btn.classList.toggle('dim', act === 'none');
  }
}

/**
 * One short line for where the valley's year stands, from snap.obj.se.cal
 * ([year, key, day, days, freeze, secondsLeft, nextKey]): "Summer · day 1 of 2",
 * or "Long freeze · winter day 2 of 3".
 * @param {any[]|undefined} cal
 */
export function yearLine(cal) {
  if (!cal) return '';
  const [, k, day, days, freeze] = cal;
  const name = k.charAt(0).toUpperCase() + k.slice(1);
  const when = days > 1 ? `day ${day} of ${days}` : 'one day';
  return freeze && k === 'winter' ? `Long freeze · winter ${when}` : `${name} · ${when}`;
}

/**
 * What the standing banner calls the season: its part of the year when
 * seasons follow the calendar ("Spring", "Long freeze" for a long winter),
 * otherwise its number ("Season 4").
 * @param {any} se snap.obj.se
 */
export function seasonLabel(se) {
  const cal = se?.cal;
  if (!se?.cm || !cal) return `Season ${se?.n ?? ''}`.trim();
  if (cal[4] && cal[1] === 'winter') return 'Long freeze';
  return cal[1].charAt(0).toUpperCase() + cal[1].slice(1);
}
