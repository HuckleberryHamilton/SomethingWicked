// @ts-check
// Heads-up display: heir card, zone banner, ability arc, minimap, world
// labels, damage numbers, kill feed and toasts.
import { ZONES, RULINGS, VALLEY, FACTION_INFO } from '../../shared/constants.js';
import { ABILITIES } from '../../shared/data/progression.js';
import { MONSTERS } from '../../shared/data/monsters.js';
import { RESOURCES } from '../../shared/data/items.js';
import { relZone, zoneAt } from '../../shared/zones.js';
import { F } from '../../shared/protocol.js';
import { edges, hinterlandAt, outlinePoly } from '../../shared/shape.js';
import { roadX } from '../../shared/world.js';
import { LAIR_KINDS } from '../../shared/data/lairs.js';
import { modelOf, scaleOf } from '../../shared/data/monsters.js';

/** Band colors for maps: witch haven → hunter haven. */
const BAND = ['#3d5a3a', '#4a5236', '#3e3843', '#5c4f33', '#56643a'];
const HL_COL = { witch: '#2f5a4a', hunter: '#6b5232' };

/**
 * The whole valley painted once at 1 px per metre: bands, hinterlands,
 * walls and the road. Maps and the minimap crop and scale this.
 */
export function valleyImage() {
  const W = Math.ceil(VALLEY.maxX * 2), H = VALLEY.half * 2;
  const c = document.createElement('canvas');
  c.width = W; c.height = H;
  const g = c.getContext('2d');
  if (!g) return c;
  const img = g.createImageData(W, H);
  const rgb = (h) => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)];
  const bands = BAND.map(rgb), hl = { witch: rgb(HL_COL.witch), hunter: rgb(HL_COL.hunter) };
  for (let row = 0; row < H; row++) {
    const z = VALLEY.half - row - 0.5;
    const [l, r] = edges(z);
    const zi = zoneAt(z);
    const rx = roadX(z);
    for (let col = 0; col < W; col++) {
      const x = col - VALLEY.maxX + 0.5;
      const o = (row * W + col) * 4;
      if (x < l - 1.5 || x > r + 1.5 || Math.abs(z) > VALLEY.half - 2) { img.data[o + 3] = 0; continue; }
      let c3 = bands[zi];
      const h = hinterlandAt(x, z);
      if (h) c3 = hl[h];
      if (Math.abs(x - rx) < 1.6) c3 = [140, 118, 86];
      const edge = x < l + 1.5 || x > r - 1.5;
      const k = edge ? 0.55 : 1;
      img.data[o] = c3[0] * k; img.data[o + 1] = c3[1] * k; img.data[o + 2] = c3[2] * k; img.data[o + 3] = 255;
    }
  }
  g.putImageData(img, 0, 0);
  return c;
}

const $ = (id) => /** @type {HTMLElement} */ (document.getElementById(id));
const AB_ICON = { hexfire: 'fire', bramble: 'snare', ward_shell: 'shield', volley: 'volley', iron_trap: 'trap', tonic: 'heart' };
const REL_RULE = ['Haven: safe', 'Your frontier: fallen, not slain', 'Contested: death is final', 'Enemy frontier: death is final', 'Enemy haven'];
/** In your own hinterland, the frontier rule holds but no enemy can follow. */
const HINTER_RULE = 'Hinterland: warded, fallen not slain';

export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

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
    /** @type {HTMLCanvasElement|null} the whole valley, painted once */
    this.valley = null;
    /** @type {any[]} active errands, for map markers */
    this.quests = [];
    this.trackerHtml = '';
  }

  setFaction(f) {
    this.faction = f;
    document.body.classList.toggle('hunter', f === 'hunter');
    document.body.classList.toggle('witch', f === 'witch');
    ABILITIES[f].forEach((a, i) => {
      const b = document.querySelector(`.ab${i}`);
      if (!b) return;
      b.querySelector('use')?.setAttribute('href', '#i-' + AB_ICON[a.key]);
      b.setAttribute('aria-label', a.name);
      b.setAttribute('title', `${a.name}: ${a.desc}`);
    });
    const boot = document.querySelector('#boot h1 span');
    if (boot) /** @type {HTMLElement} */ (boot).style.color = f === 'hunter' ? '#ff9a52' : '#b88cff';
  }

  /** Per-snapshot HUD values. */
  update(snap, inv) {
    const me = snap.me;
    $('heir-name').textContent = inv?.name || '';
    $('heir-lvl').textContent = String(me.l);
    const hpP = Math.max(0, Math.min(1, me.hp / me.mh));
    $('hp-fill').style.width = hpP * 100 + '%';
    $('sh-fill').style.width = Math.min(1, me.sh / me.mh) * 100 + '%';
    $('hp-txt').textContent = `${me.hp} / ${me.mh}`;
    $('xp-fill').style.width = (me.l >= 25 ? 100 : (me.xp / me.need) * 100) + '%';

    const zone = $('zone');
    zone.className = 'r' + Math.min(3, me.rel);
    const hl = me.rel === 1 && hinterlandAt(me.x, me.z) === this.faction;
    const hlName = hl ? this.scene.world.regions.find((r) => r.faction === this.faction)?.name : null;
    $('zone-name').textContent = me.camp ? (this.scene.world.camps.find((c) => c.faction === this.faction)?.name || 'Camp') : hlName || ZONES[me.zone].name;
    $('zone-rule').textContent = (me.camp ? 'Camp: safe, banks your bag' : hl ? HINTER_RULE : REL_RULE[me.rel]) + (me.wnd ? ` · wounded ${me.wnd}s` : '') + (me.idle ? ' · idle' : '');
    zone.classList.toggle('hl', hl || me.camp);

    document.querySelectorAll('.ab[data-ab]').forEach((b, i) => {
      const cd = me.cds[i], max = me.cdm[i];
      const el = /** @type {HTMLElement} */ (b.querySelector('.cd'));
      el.style.setProperty('--p', String(cd > 0 ? cd / max : 0));
      el.dataset.t = cd > 0 ? String(Math.ceil(cd)) : '';
    });
    const dcd = /** @type {HTMLElement} */ ($('btn-dodge').querySelector('.cd'));
    dcd.style.setProperty('--p', String(me.dg > 0 ? me.dg / me.dgm : 0));
    dcd.dataset.t = me.dg > 0 ? String(Math.ceil(me.dg)) : '';
    $('btn-auto').classList.toggle('on', !!me.auto);
    $('draught-n').textContent = String(me.dr);
    $('btn-recall').classList.toggle('hide', me.rel === 0);
    this.tracker(inv);
    this.context(snap);
    $('btn-boon').hidden = !me.bo;

    const ch = $('channel');
    if (me.gat > 0) { ch.classList.add('on'); $('channel-label').textContent = 'Gathering'; $('channel-fill').style.width = Math.min(100, (me.gat / 1.4) * 100) + '%'; }
    else if (me.rec > 0) { ch.classList.add('on'); $('channel-label').textContent = me.tr ? 'Travelling' : 'Recalling to the hearth'; $('channel-fill').style.width = (1 - me.rec / (me.tr ? 2.5 : 4)) * 100 + '%'; }
    else ch.classList.remove('on');

    const se = snap.obj.se;
    $('season-name').textContent = `Season ${se.n} · ${fmtTime(se.left)}`;
    $('season-score').innerHTML = `<b class="w">${se.sc.witch}</b> · <b class="h">${se.sc.hunter}</b>`;
    const raid = $('season-raid');
    raid.classList.toggle('on', se.raid);
    raid.textContent = se.raid ? `Raid Night · ${fmtTime(se.rl)}` : `Raid in ${fmtTime(se.rl)}`;

    const pf = $('party-frames');
    pf.innerHTML = snap.party.map((m) => `<div class="pf${m.dead ? ' dead' : ''}">${esc(m.n)} <small>${m.l}</small><div class="bar"><i style="width:${Math.max(0, (m.hp / m.mh) * 100)}%"></i></div></div>`).join('');

    if (this.lastHp != null && me.hp < this.lastHp - 1) this.hurt = performance.now();
    this.lastHp = me.hp;
    this.snap = snap;
  }

  /** Per-frame: labels follow entities; minimap redraws a few times a second. */
  frame(snap, selfId) {
    if (!snap) return;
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
      if (!isP && !hurt && !tgt && !boss && !showNames) continue;
      const mdl = modelOf(v.extra);
      const y = H(v.x, v.z) + (isP ? 2.25 : (boss ? 6.2 : mdl === 'gorb_brute' ? 2.6 : mdl === 'barrow_wight' ? 2.3 : 1.7) * (isP ? 1 : scaleOf(v.extra)));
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
        cls += boss ? 'mon boss' : scaleOf(v.extra) > 1 ? 'mon elite' : 'mon' + (gap >= 4 ? ' hi' : gap <= -6 ? ' lo' : '');
        text = `${esc(d?.name || v.extra)}<em>${v.level}</em>`;
      }
      if (el.className !== cls) el.className = cls;
      if (el._t !== text) { /** @type {HTMLElement} */ (el.firstChild).innerHTML = text; el._t = text; }
      const hb = /** @type {HTMLElement} */ (el.lastChild);
      hb.style.display = isP || hurt || tgt || boss || scaleOf(v.extra) > 1 ? '' : 'none';
      /** @type {HTMLElement} */ (hb.firstChild).style.width = v.hp + '%';
      el.style.transform = `translate(${p[0].toFixed(1)}px, ${p[1].toFixed(1)}px) translate(-50%, -100%)`;
    }
    for (const [id, el] of this.labels) if (!seen.has(id)) { el.remove(); this.labels.delete(id); }

    const now = performance.now();
    if (now > this.mmAt) { this.mmAt = now + 220; this.drawMinimap(snap); }
  }

  drawMinimap(snap) {
    const c = this.mm, g = c.getContext('2d');
    if (!g) return;
    this.valley ||= valleyImage();
    const W = c.width, Hh = c.height;
    const me = snap.me;
    const span = 110; // world metres shown top-to-bottom
    const k = Hh / span;
    const flip = this.faction === 'hunter' ? -1 : 1;
    const toX = (x) => W / 2 + (x - me.x) * flip * k;
    const toY = (z) => Hh / 2 - (z - me.z) * flip * k;
    g.clearRect(0, 0, W, Hh);
    g.fillStyle = '#17121c';
    g.fillRect(0, 0, W, Hh);
    g.save();
    g.translate(W / 2, Hh / 2);
    g.scale(k * flip, k * flip);
    g.translate(-(me.x + VALLEY.maxX), -(VALLEY.half - me.z));
    g.drawImage(this.valley, 0, 0);
    g.restore();
    const w = this.scene.world;
    const vis = (x, z) => Math.abs(x - me.x) < span && Math.abs(z - me.z) < span;
    for (let i = 0; i < w.shrines.length; i++) {
      const sh = w.shrines[i], st = snap.obj.sh[i];
      if (!vis(sh.x, sh.z)) continue;
      g.fillStyle = st[1] === 'witch' ? '#b88cff' : st[1] === 'hunter' ? '#ff9a52' : '#ddd';
      g.beginPath(); g.arc(toX(sh.x), toY(sh.z), 3.5, 0, 7); g.fill();
    }
    for (const L of w.lairs) {
      if (!vis(L.x, L.z)) continue;
      const st = snap.obj.lr?.find((x) => x[0] === L.id);
      g.strokeStyle = st?.[1] ? '#ff5a3c' : '#e0b070'; g.lineWidth = 1.4;
      g.beginPath(); g.arc(toX(L.x), toY(L.z), 3.2, 0, 7); g.stroke();
    }
    for (const t of [...Object.values(w.towns), ...w.camps]) {
      if (!vis(t.x, t.z)) continue;
      g.fillStyle = t.faction === 'witch' ? '#b88cff' : '#ff9a52';
      g.fillRect(toX(t.x) - 3, toY(t.z) - 3, 6, 6);
    }
    for (const q of this.quests || []) {
      if (q.x == null || !vis(q.x, q.z)) continue;
      g.fillStyle = '#ffe27a';
      const qx = Math.max(4, Math.min(W - 4, toX(q.x))), qy = Math.max(4, Math.min(Hh - 4, toY(q.z)));
      g.beginPath(); g.moveTo(qx, qy - 4); g.lineTo(qx + 3.5, qy); g.lineTo(qx, qy + 4); g.lineTo(qx - 3.5, qy); g.fill();
    }
    for (const v of this.scene.views.values()) {
      if (v.gone) continue;
      if (v.kind === 'm') { const big = v.extra === 'gorb_mother' || scaleOf(v.extra) > 1; g.fillStyle = big ? '#ffd36a' : 'rgba(220,90,70,.85)'; g.fillRect(toX(v.x) - 1, toY(v.z) - 1, big ? 4 : 2.5, big ? 4 : 2.5); }
      else if (v.kind === 'p' && v.id !== snap.you) { g.fillStyle = v.flags & F.PARTY ? '#8ff09a' : v.extra === this.faction ? '#9fd2ff' : '#ff6b6b'; g.beginPath(); g.arc(toX(v.x), toY(v.z), 2.4, 0, 7); g.fill(); }
    }
    g.fillStyle = '#fff';
    g.beginPath(); g.arc(W / 2, Hh / 2, 3.4, 0, 7); g.fill();
    g.strokeStyle = 'rgba(0,0,0,.6)'; g.lineWidth = 1; g.stroke();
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

  toast(msg, kind = 'info') {
    const t = $('toasts');
    const d = document.createElement('div');
    d.className = kind;
    d.textContent = msg;
    t.appendChild(d);
    while (t.children.length > 3) t.firstChild?.remove();
    setTimeout(() => d.remove(), 3600);
  }

  /**
   * Full-valley map for the Map modal: the pill, its bands and hinterlands,
   * every named place, lairs, waystones, errands and people you can see.
   * Returns hit targets so the modal can make waystones tappable.
   */
  drawMap(canvas, snap, extra, inv) {
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const W = canvas.clientWidth, Hh = canvas.clientHeight;
    canvas.width = W * dpr; canvas.height = Hh * dpr;
    const g = canvas.getContext('2d');
    if (!g) return [];
    g.scale(dpr, dpr);
    this.valley ||= valleyImage();
    const flip = this.faction === 'hunter' ? -1 : 1;
    const pad = 10;
    const k = Math.min((Hh - pad * 2) / (VALLEY.half * 2), (W - pad * 2) / (VALLEY.maxX * 2));
    const cx = W / 2, cy = Hh / 2;
    const toX = (x) => cx + x * flip * k;
    const toY = (z) => cy - z * flip * k;
    g.save();
    g.translate(cx, cy);
    g.scale(k * flip, k * flip);
    g.translate(-VALLEY.maxX, -VALLEY.half);
    g.drawImage(this.valley, 0, 0);
    g.restore();
    // outline
    g.strokeStyle = 'rgba(0,0,0,.55)'; g.lineWidth = 1.2;
    g.beginPath();
    outlinePoly(8).forEach(([x, z], i) => (i ? g.lineTo(toX(x), toY(z)) : g.moveTo(toX(x), toY(z))));
    g.closePath(); g.stroke();
    const w = this.scene.world;
    g.textAlign = 'center';
    // band names and what death means there, down the right side
    g.font = '700 10.5px "Alegreya Sans", sans-serif';
    g.textAlign = 'right';
    g.lineJoin = 'round';
    for (let i = 0; i < 5; i++) {
      const zc = [-350, -172, 0, 172, 350][i];
      const rel = relZone(this.faction, zc);
      const lx = W - 6, ly = toY(zc);
      const rule = rel === 4 ? 'Warded' : RULINGS[rel === 0 ? 'safe' : rel === 1 ? 'fallen' : 'slain'].name;
      g.strokeStyle = 'rgba(14,11,18,.9)'; g.lineWidth = 3.5;
      g.strokeText(ZONES[i].short, lx, ly - 3); g.strokeText(rule, lx, ly + 10);
      g.fillStyle = 'rgba(242,235,223,.95)';
      g.fillText(ZONES[i].short, lx, ly - 3);
      g.fillStyle = rel >= 2 ? '#ff9a8a' : rel === 1 ? '#ffc98a' : '#a8e0a8';
      g.fillText(rule, lx, ly + 10);
    }
    g.textAlign = 'center';
    g.font = 'italic 600 9.5px "Alegreya Sans", sans-serif';
    for (const r of w.regions) { g.fillStyle = r.faction ? (r.faction === 'witch' ? '#cdb6ff' : '#ffc79a') : 'rgba(242,235,223,.55)'; g.fillText(r.name, toX(r.x), toY(r.z)); }
    const dot = (x, z, r, col) => { g.fillStyle = col; g.beginPath(); g.arc(toX(x), toY(z), r, 0, 7); g.fill(); };
    const seen = new Set(inv?.ledger?.seen || []);
    for (const l of w.landmarks) {
      if (seen.has(l.id)) dot(l.x, l.z, 1.8, 'rgba(255,255,255,.75)');
      else { g.fillStyle = 'rgba(255,255,255,.28)'; g.font = '700 8px sans-serif'; g.fillText('?', toX(l.x), toY(l.z) + 3); }
    }
    for (const f of ['witch', 'hunter']) { const t = w.towns[f]; dot(t.x, t.z, 5, f === 'witch' ? '#b88cff' : '#ff9a52'); }
    for (const c of w.camps) { g.fillStyle = c.faction === 'witch' ? '#b88cff' : '#ff9a52'; g.fillRect(toX(c.x) - 3.5, toY(c.z) - 3.5, 7, 7); }
    w.bastions.forEach((b, i) => { const st = snap.obj.bs[i]; dot(b.x, b.z, 4.5, st[2] ? '#555' : b.faction === 'witch' ? '#8a5cd6' : '#d6742e'); });
    w.shrines.forEach((s, i) => { const st = snap.obj.sh[i]; dot(s.x, s.z, 4.5, st[1] === 'witch' ? '#b88cff' : st[1] === 'hunter' ? '#ff9a52' : '#ddd'); });
    dot(w.warren.x, w.warren.z, extra?.boss ? 6 : 4, extra?.boss ? '#ffd36a' : '#6d6a50');
    for (const L of w.lairs) {
      g.strokeStyle = '#e0b070'; g.lineWidth = 1.5;
      g.beginPath(); g.arc(toX(L.x), toY(L.z), 3.5, 0, 7); g.stroke();
      g.fillStyle = '#e0b070'; g.font = '700 8px sans-serif'; g.fillText(String(L.lvl), toX(L.x), toY(L.z) - 6);
    }
    const known = new Set(inv?.ways || []);
    const hits = [];
    for (const ws of w.ways) {
      if (ws.faction !== this.faction || ws.hearth) continue;
      const on = known.has(ws.id);
      const X = toX(ws.x), Y = toY(ws.z);
      g.fillStyle = on ? '#9fe6ff' : 'rgba(160,170,180,.45)';
      g.beginPath(); g.moveTo(X, Y - 5); g.lineTo(X + 3.5, Y); g.lineTo(X, Y + 5); g.lineTo(X - 3.5, Y); g.fill();
      if (on) hits.push({ id: ws.id, x: X, y: Y, name: ws.name });
    }
    for (const q of inv?.quests?.active || []) {
      if (q.x == null) continue;
      g.fillStyle = '#ffe27a';
      const X = toX(q.x), Y = toY(q.z);
      g.beginPath(); g.moveTo(X, Y - 6); g.lineTo(X + 4.5, Y); g.lineTo(X, Y + 6); g.lineTo(X - 4.5, Y); g.fill();
      g.strokeStyle = '#3a2a10'; g.lineWidth = 1; g.stroke();
    }
    for (const [x, z] of extra?.allies || []) dot(x, z, 1.8, '#9fd2ff');
    for (const [x, z] of extra?.foes || []) dot(x, z, 2.4, '#ff6b6b');
    for (const m of snap.party) dot(m.x, m.z, 2.6, '#8ff09a');
    dot(snap.me.x, snap.me.z, 4.5, '#fff');
    g.strokeStyle = '#000'; g.lineWidth = 1; g.beginPath(); g.arc(toX(snap.me.x), toY(snap.me.z), 4.5, 0, 7); g.stroke();
    void FACTION_INFO; void RESOURCES; void LAIR_KINDS;
    return hits;
  }

  /** Errand tracker under the party frames. */
  tracker(inv) {
    const el = $('tracker');
    if (!el) return;
    const qs = inv?.quests?.active || [];
    this.quests = qs;
    const html = qs.map((q) => `<div${q.have >= q.need ? ' class="done"' : ''}><b>${esc(q.title)}</b><span>${q.need > 1 ? `${q.have}/${q.need}` : q.have ? 'done' : ''}</span></div>`).join('');
    if (this.trackerHtml !== html) { el.innerHTML = html; this.trackerHtml = html; }
  }

  /** Lair banner (wave / timer) and the contextual action button. */
  context(snap) {
    const me = snap.me;
    const w = this.scene.world;
    const bar = $('lairbar');
    const mine = (snap.obj.lr || []).find((x) => x[1] && x[5]);
    if (mine) {
      const L = w.lairs[mine[0]];
      bar.hidden = false;
      const txt = `${L.name} · wave ${mine[2]}/${mine[3]} · ${fmtTime(mine[4])}`;
      if (bar.textContent !== txt) bar.textContent = txt;
    } else bar.hidden = true;
    const btn = $('btn-ctx');
    let label = '', act = '';
    if (me.lair >= 0 && !me.dead) {
      const L = w.lairs[me.lair];
      const st = (snap.obj.lr || []).find((x) => x[0] === me.lair);
      if (st && !st[1]) {
        if (st[6] > 0) { label = `${L.name} rests · ${fmtTime(st[6])}`; act = 'none'; }
        else { label = `Rouse ${L.name} · lvl ${L.lvl}`; act = 'rouse:' + L.id; }
      } else if (st && st[1] && !st[5]) { label = 'Another House holds this lair'; act = 'none'; }
    } else if (me.way >= 0 && !me.dead && !me.tr) {
      label = me.way === w.ways.find((x) => x.faction === this.faction && x.hearth)?.id ? 'Waystones: travel' : `${w.ways[me.way].name}: travel`;
      act = 'travel';
    }
    btn.hidden = !label;
    if (label && btn.textContent !== label) btn.textContent = label;
    btn.dataset.act = act;
    btn.classList.toggle('dim', act === 'none');
  }
}
