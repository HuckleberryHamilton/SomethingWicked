// @ts-check
// Bottom tabs open half-height sheets with sub-tabs, so the world stays
// visible behind them and every control stays in thumb reach.
import { pic } from './pics.js';
import { ITEMS, QUALITY, RESOURCES, RECIPES, recipeAllowed, DECOR, HOME_TIERS, decorLinks, TIER_CAP, gearStats, worksAt, GEAR_BUFFER, salvageValue, warmthBonus, itemName } from '../../shared/data/items.js';
import { LAIR_KINDS } from '../../shared/data/lairs.js';
import { MONSTERS } from '../../shared/data/monsters.js';
import { shareCard } from './card.js';
import { BOONS, PERKS, ABILITIES, AFFINITIES, ABILITY_BY_KEY, apCost, affinityKeys, RELICS, knows, ROLE_WORD } from '../../shared/data/progression.js';
import { BAG_SLOTS, VALLEY } from '../../shared/constants.js';
import { regionAt } from '../../shared/regions.js';
import { surfaceX } from './lamp.js';
import { FACTION_INFO, ZONES, enemyOf } from '../../shared/constants.js';
import { epitaph, monsterKills } from '../../shared/sim/lineage.js';
import { houseFootprint } from '../../shared/sim/economy.js';
import { BUCKETS } from '../../shared/sim/well.js';
import { GIVEN, HOUSES } from '../../shared/data/names.js';
import { LOOKS, DYES, dyeOf } from '../../shared/data/looks.js';
import { portraitSVG } from './portrait.js';
import { heirCard, slotCard, ribbonChip, ribbonWords } from './roster.js';
import { cleanPlayer, PLAYER_MAX, SLOTS, slotName, PASS_MIN, PASS_MAX } from '../../shared/player.js';
import { LocalTransport } from '../net/local.js';
import { esc, fmtTime, fmtLong, gearScore, DECOR_ICON, DAILY_ICON, ordinal, mapScale, MAP_ZOOM } from './hud.js';
import { sfx } from '../audio.js';
import { TAP_WALK_CHOICES } from '../tapwalk.js';

const $ = (id) => /** @type {HTMLElement} */ (document.getElementById(id));
const icon = (name) => `<svg><use href="#i-${name}"/></svg>`;
const TITLES = { bag: 'Bag', craft: 'Craft', house: 'House', quests: 'Errands', party: 'Party', ledger: 'Ledger' };
const SUBS = {
  bag: [['carried', 'Carried'], ['stash', 'Stash'], ['skills', 'Skills']],
  craft: [['gear', 'Gear'], ['brew', 'Brew'], ['decor', 'Decor']],
  house: [['home', 'Home'], ['bloodline', 'Bloodline'], ['lineage', 'Lineage']],
  quests: [['active', 'Carried'], ['board', 'Board'], ['atlas', 'Atlas']],
  party: [['party', 'Party']],
  ledger: [['heir', 'This heir'], ['memorial', 'Memorial'], ['honors', 'Honors'], ['season', 'Season']],
};

const TIER_COL = { 1: '#c9c2b8', 2: '#7fd18b', 3: '#9fc8ff' };
const SLOT_ICON = { weapon: 'wand', armor: 'robe', trinket: 'ring', hat: 'hat', boots: 'boot' };
/** The worn row, in the order it is laid out: weapon and armor wide on top, the light pieces under them. */
const WORN = ['weapon', 'armor', 'trinket', 'hat', 'boots'];

/** Material chips: an icon, what you have and what it takes. */
function matsHtml(cost, have) {
  return Object.entries(cost || {}).map(([k, n]) => {
    const h = have(k);
    const ic = k === 'gold' ? 'mat-gold' : RESOURCES[k]?.icon || 'stone';
    const name = k === 'gold' ? 'Gold' : RESOURCES[k]?.name || k;
    return `<span class="mat ${h >= n ? 'ok' : 'lack'}" title="${esc(name)}: you have ${h}, it takes ${n}">${icon(ic)}<span><b>${Math.min(h, 9999)}</b>/${n}</span></span>`;
  }).join('');
}

/** Stat rows for the compare panel: [label, this, equipped, higher is better]. */
function statRows(it, cur, lvl = null) {
  const a = gearStats(it, lvl), b = cur ? gearStats(cur, lvl) : { pow: 0, arm: 0, hp: 0, crit: 0, leech: 0, thorns: 0, swift: 0, wit: 0, nimble: 0, warm: 0, grip: 0, dark: 0 };
  const rows = [];
  if (a.pow || b.pow) rows.push(['Power', a.pow, b.pow, 1]);
  if (a.arm || b.arm) rows.push(['Armor', a.arm, b.arm, 1]);
  if (a.hp || b.hp) rows.push(['Health', a.hp, b.hp, 0]);
  if (a.crit || b.crit) rows.push(['Crit', a.crit * 100, b.crit * 100, 0, '%']);
  if (a.leech || b.leech) rows.push(['Lifedrink', a.leech * 100, b.leech * 100, 1, '%']);
  if (a.thorns || b.thorns) rows.push(['Thorns', a.thorns * 100, b.thorns * 100, 0, '%']);
  if (a.swift || b.swift) rows.push(['Fleetness', a.swift * 100, b.swift * 100, 0, '%']);
  if (a.wit || b.wit) rows.push(['Wit (AP back)', a.wit * 100, b.wit * 100, 0, '%']);
  if (a.nimble || b.nimble) rows.push(['Nimble (dodge)', a.nimble * 100, b.nimble * 100, 0, '%']);
  if (a.warm || b.warm) rows.push(['Warmth (cold)', a.warm * 100, b.warm * 100, 0, '%']);
  if (a.grip || b.grip) rows.push(['Grip (ice)', a.grip, b.grip, 0]);
  if (a.dark || b.dark) rows.push(['Sight below', a.dark, b.dark, 1, ' m']);
  rows.push(['Item level', it.il, cur ? cur.il : 0, 0]);
  // rev27: a piece above your level plus GEAR_BUFFER works as if it were that level
  if (lvl != null && (worksAt(it, lvl) < it.il || (cur && worksAt(cur, lvl) < cur.il))) rows.push(['Works as level', worksAt(it, lvl), cur ? worksAt(cur, lvl) : 0, 0]);
  return rows;
}

/** A short "+1.2 power" summary of gear. */
function itemLine(it, lvl = null) {
  const d = ITEMS[it.k];
  const s = gearStats(it, lvl);
  const parts = [];
  if (s.pow) parts.push(`+${s.pow.toFixed(1)} power`);
  if (s.arm) parts.push(`+${s.arm.toFixed(1)} armor`);
  if (s.hp) parts.push(`+${s.hp} health`);
  if (s.crit) parts.push(`+${Math.round(s.crit * 100)}% crit`);
  if (s.leech) parts.push(`${(s.leech * 100).toFixed(1)}% lifedrink`);
  if (s.thorns) parts.push(`${Math.round(s.thorns * 100)}% thorns`);
  if (s.swift) parts.push(`+${Math.round(s.swift * 100)}% speed`);
  if (s.wit) parts.push(`+${Math.round(s.wit * 100)}% AP back`);
  if (s.nimble) parts.push(`${Math.round(s.nimble * 100)}% quicker dodge`);
  if (s.warm) parts.push(`${Math.round(s.warm * 100)}% warmth`);
  if (s.grip) parts.push('grips ice');
  if (s.dark) parts.push(`+${s.dark.toFixed(1)} m sight below`);
  if (d.trophy) parts.push('trophy');
  if (d.kind) parts.push(d.kind === 'melee' ? 'melee' : 'ranged');
  return parts.join(' · ');
}

export class Sheets {
  constructor(app) {
    this.app = app;
    this.tab = null;
    this.sub = { bag: 'carried', craft: 'gear', house: 'home', quests: 'active', party: 'party', ledger: 'heir' };
    this.sel = null;
    /** two-tap salvage: the item waiting for the second tap */
    this.salvageArm = null;
    /** two-tap drop: the item waiting for the second tap */
    this.dropArm = null;
    this.decorPick = null;
    /** a placed decor piece selected on the plot */
    this.plotSel = null;
    /** moving the selected piece: the next empty square tapped receives it */
    this.plotMove = false;
    /** quarter turns for the next piece placed (0 faces the road) */
    this.pickRot = 0;
    /** which ability slot the Skills tab is filling */
    this.skillSlot = 0;
    this.craftFilter = 'all';
    /** the Bag's row of robe dyes is open */
    this.dyeOpen = false;
    /** a save file waiting for the player to confirm it */
    this.pending = null;
    this.panel = $('sheet-panel');
    this.panelHtmlLast = '';
    this.memFilter = 'all';
    this.cache = {};
    this.renderAt = 0;
    this.sheet = $('sheet');

    document.querySelectorAll('#tabs button').forEach((b) => b.addEventListener('click', () => { sfx('ui'); this.toggle(/** @type {HTMLElement} */ (b).dataset.tab); }));
    $('sheet-grab').addEventListener('click', () => this.close());
    // swipe down on the handle / header closes
    let y0 = null;
    const hdr = this.sheet.querySelector('header');
    for (const el of [$('sheet-grab'), hdr]) {
      el?.addEventListener('pointerdown', (e) => { y0 = e.clientY; });
      el?.addEventListener('pointerup', (e) => { if (y0 != null && e.clientY - y0 > 40) this.close(); y0 = null; });
    }
    $('sheet-sub').addEventListener('click', (e) => {
      const b = /** @type {HTMLElement|null} */ (/** @type {HTMLElement} */ (e.target).closest('button'));
      if (!b || !this.tab) return;
      this.sub[this.tab] = b.dataset.sub;
      if (this.tab !== 'bag') this.sel = null;
      this.render(true);
    });
    $('sheet-body').addEventListener('click', (e) => this.onClick(e));
    this.panel.addEventListener('click', (e) => this.onClick(e));
    $('modal').addEventListener('click', (e) => this.onModalClick(e));
  }

  get inv() { return this.app.inv; }
  get snap() { return this.app.snap; }

  have(k) {
    const inv = this.inv;
    if (!inv) return 0;
    if (k === 'gold') return inv.stash.gold + inv.bag.gold;
    return (inv.stash.res[k] || 0) + (inv.bag.res[k] || 0);
  }

  toggle(tab) { if (this.tab === tab) this.close(); else this.open(tab); }

  open(tab) {
    this.tab = tab;
    this.app.tut?.note('sheet');
    if (tab === 'bag') this.app.tut?.note('bag');
    this.sel = null;
    this.sheet.classList.add('on');
    this.sheet.setAttribute('aria-hidden', 'false');
    document.querySelectorAll('#tabs button').forEach((b) => b.classList.toggle('on', /** @type {HTMLElement} */ (b).dataset.tab === tab));
    this.render(true);
  }

  close() {
    this.tab = null;
    this.sel = null;
    this.panel.hidden = true;
    this.panelHtmlLast = '';
    this.sheet.classList.remove('on');
    this.sheet.setAttribute('aria-hidden', 'true');
    document.querySelectorAll('#tabs button').forEach((b) => b.classList.remove('on'));
  }

  /** Called when inventory or snapshot data changes. */
  refresh() {
    if (!this.tab) return;
    const now = performance.now();
    if (now < this.renderAt) return;
    this.renderAt = now + 400;
    this.render(false);
  }

  render(full) {
    if (!this.tab || !this.inv) return;
    const tab = this.tab, sub = this.sub[tab];
    $('sheet-title').textContent = TITLES[tab];
    if (full) {
      $('sheet-sub').innerHTML = SUBS[tab].length > 1 ? SUBS[tab].map(([k, n]) => `<button data-sub="${k}" class="${k === sub ? 'on' : ''}">${n}</button>`).join('') : '';
    }
    const body = $('sheet-body');
    const keep = body.scrollTop;
    const html = this[tab](sub, full);
    if (html != null && html !== this.lastHtml) {
      body.innerHTML = html;
      this.lastHtml = html;
      if (!full) body.scrollTop = keep;
      else body.scrollTop = 0;
    }
    // the item panel is pinned to the bottom of the sheet: scroll the list
    // behind it and tap another piece to compare that one instead
    const ph = tab === 'bag' && sub !== 'skills' ? this.itemPanel() : '';
    if (ph !== this.panelHtmlLast) {
      this.panelHtmlLast = ph;
      this.panel.innerHTML = ph;
      this.panel.hidden = !ph;
      body.style.paddingBottom = ph ? this.panel.offsetHeight + 16 + 'px' : '';
    }
  }

  // ── Bag ──
  bag(sub) {
    const inv = this.inv, me = this.snap.me;
    const home = me.rel === 0 || me.camp;
    if (sub === 'skills') return this.skills();
    if (sub === 'stash') {
      const s = inv.stash;
      const decor = Object.entries(s.decor || {}).filter(([, n]) => n > 0);
      return `<p class="note">${home ? 'Your stash is safe. Tap a piece to compare it with what you wear, and equip it straight from here.' : 'The stash stays at home. You can look and compare, but equipping from it waits until you are home or at camp.'}</p>
        <div class="res"><div>${pic('mat-gold')}Gold<b>${s.gold}</b></div>${Object.entries(s.res).filter(([, n]) => n > 0).map(([k, n]) => `<div>${pic(RESOURCES[k].icon)}${RESOURCES[k].name}<b>${n}</b></div>`).join('')}</div>
        <div class="sec">Gear in the stash · ${s.items.length}</div>
        ${s.items.length ? `<div class="grid">${this.sortItems(s.items).map((it) => this.slotHtml(it, 'stash')).join('')}</div>` : '<p class="note">Nothing stored yet. Crafted gear lands here.</p>'}
        ${decor.length ? `<div class="sec">Decor waiting to be placed</div><div class="chips">${decor.map(([k, n]) => `<span class="chip">${icon(DECOR_ICON[k] || 'house')}${esc(DECOR[k].name)} ×${n}</span>`).join('')}</div>` : ''}`;
    }
    const st = inv.stats;
    const eq = inv.equip;
    const slots = WORN.map((sl, i) => {
      const it = eq[sl];
      if (!it) return `<div class="slot empty${i < 2 ? ' wide' : ''}">${icon(SLOT_ICON[sl])}<span class="nm">No ${sl}</span></div>`;
      return this.slotHtml(it, 'equip', sl, i < 2);
    }).join('');
    // the robe's colour: the armor's own unless the player picked one
    const f = this.app.faction === 'hunter' ? 'hunter' : 'witch';
    const worn = dyeOf(f, inv.dye, eq.armor?.k);
    const D = DYES[worn];
    const sw = (d) => `--a:${d.a};--b:${d.b}`;
    const dyeRow = `<div class="dyebar"><button class="chip" data-act="dyes" aria-expanded="${this.dyeOpen ? 'true' : 'false'}"><i style="${sw(D)}"></i>${f === 'witch' ? 'Robe' : 'Coat'}: ${esc(D.name)}${inv.dye == null ? ' <small style="display:inline;color:var(--faint)">(from gear)</small>' : ''}</button></div>
      ${this.dyeOpen ? `<div class="dyes"><button class="gear${inv.dye == null ? ' on' : ''}" data-act="dye" data-i="" title="Match my armor" aria-label="Match my armor">Gear</button>${DYES.map((d, i) => `<button class="${inv.dye === i ? 'on' : ''}" style="${sw(d)}" data-act="dye" data-i="${i}" title="${esc(d.name)}" aria-label="${esc(d.name)}"></button>`).join('')}</div>` : ''}`;
    const res = Object.entries(inv.bag.res).filter(([, n]) => n > 0);
    const boons = Object.entries(inv.boons).filter(([, n]) => n > 0);
    const cap = BAG_SLOTS + 4 * (inv.house.perks.deep_pockets || 0);
    const full = inv.bag.items.length >= cap;
    const pct = (v) => Math.round((v - 1) * 100);
    return `<div class="sec" style="margin-top:4px">Worn</div>
      <div class="equip">${slots}</div>
      ${dyeRow}
      <div class="stats">
        <div class="stat"><b>${st.power}</b>Power</div><div class="stat"><b>${st.armor}</b>Armor</div><div class="stat"><b>${Math.round(st.crit * 100)}%</b>Crit</div>
        <div class="stat"><b>${st.aps}/s</b>${st.kind === 'melee' ? 'Swings' : 'Shots'}</div><div class="stat"><b>${st.range}</b>Reach</div><div class="stat"><b>${st.speed != null ? st.speed.toFixed(1) : '—'}</b>Speed</div>
        <div class="stat"><b>${st.apr ? `+${pct(st.apr)}%` : '+0%'}</b>AP back</div><div class="stat"><b>${st.dgm ?? '—'}s</b>Dodge</div><div class="stat"><b>${me.dr}</b>Draughts</div>
      </div>
      ${me.bo ? '<button class="btn wide gold" data-act="boon">Choose your boon</button>' : ''}
      <div class="sec">Carried <span class="cap${full ? ' full' : ''}">${inv.bag.items.length}/${cap}</span> <span class="cap">${icon('mat-gold')}${inv.bag.gold}</span></div>
      ${inv.bag.items.length ? `<div class="grid">${this.sortItems(inv.bag.items).map((it) => this.slotHtml(it, 'bag')).join('')}</div>` : '<p class="note">Loot from kills lands here. Walk into your Haven or a camp to bank it.</p>'}
      ${full ? '<p class="note warn">Your bag is full: new gear stays on the ground. Salvage or bank something.</p>' : ''}
      ${res.length ? `<div class="sec">Materials</div><div class="res mats">${res.map(([k, n]) => `<div>${pic(RESOURCES[k].icon)}${RESOURCES[k].name}<b>${n}</b></div>`).join('')}</div>` : ''}
      <div class="sec">Boons of this heir</div>
      ${boons.length ? `<div class="chips">${boons.map(([k, n]) => `<span class="chip" title="${esc(BOONS[k].desc)}">${BOONS[k].icon ? icon(BOONS[k].icon) : ''}${esc(BOONS[k].name)}${n > 1 ? ' ×' + n : ''}<small>${esc(BOONS[k].desc)}</small></span>`).join('')}</div>` : '<p class="note">Each level offers a choice of three boons. They die with the heir.</p>'}`;
  }

  /** Upgrades first, then by slot and item level. */
  sortItems(list) {
    const rank = { weapon: 0, armor: 1, trinket: 2, hat: 3, boots: 4 };
    return [...list].sort((a, b) => (this.verdict(b) - this.verdict(a)) || (rank[ITEMS[a.k].slot] - rank[ITEMS[b.k].slot]) || (b.il - a.il));
  }

  /** 1 better than equipped, 0 about the same, -1 worse, -2 not for your kind. */
  verdict(it) {
    const d = ITEMS[it.k];
    if (d.fac && d.fac !== this.app.faction) return -2;
    const cur = this.inv.equip[d.slot];
    if (!cur) return 1;
    if (cur.u === it.u) return 0;
    const lv = this.snap?.me.l ?? null;
    const a = gearScore(it, lv), b = gearScore(cur, lv);
    return a > b * 1.02 ? 1 : a < b * 0.98 ? -1 : 0;
  }

  slotHtml(it, where, slotLabel = '', wide = false) {
    const d = ITEMS[it.k];
    const q = QUALITY[it.q];
    const sel = this.sel && this.sel.u === it.u ? ' sel' : '';
    const v = where === 'equip' ? 0 : this.verdict(it);
    const badge = v === 1 ? '<span class="vd up" title="Better than yours">▲</span>' : v === -1 ? '<span class="vd dn" title="Worse than yours">▼</span>' : v === -2 ? '<span class="vd no" title="Not for your kind">✕</span>' : '';
    const name = itemName(it);
    return `<button class="slot${wide ? ' wide' : ''}${sel}${v === -2 ? ' wrong' : ''}" data-act="sel" data-u="${it.u}" data-w="${where}" style="--q:${q.color}" aria-label="${esc(name)}, item level ${it.il}">${pic(d.icon)}<span class="nm${name.length > 15 ? ' long' : ''}">${esc(name)}</span>${slotLabel ? `<small class="sl">${slotLabel}</small>` : ''}<span class="il">${it.il}</span>${badge}${it.hl ? '<span class="n" title="Heirloom">H</span>' : ''}</button>`;
  }

  /** The pinned item panel: what it is, how it compares, what you can do. */
  itemPanel() {
    const s = this.sel;
    if (!s) return '';
    const inv = this.inv;
    const all = [...inv.bag.items.map((it) => [it, 'bag']), ...inv.stash.items.map((it) => [it, 'stash']), ...Object.values(inv.equip).filter(Boolean).map((it) => [it, 'equip'])];
    const found = all.find(([it]) => it.u === s.u);
    if (!found) { this.sel = null; return ''; }
    const [it, where] = found;
    const d = ITEMS[it.k];
    const q = QUALITY[it.q];
    const wrongFac = d.fac && d.fac !== this.app.faction;
    const me = this.snap.me;
    const atHome = me.rel === 0 || me.camp;
    const can = where !== 'equip' && !wrongFac && (where === 'bag' || atHome);
    const cur = where === 'equip' ? null : inv.equip[d.slot];
    const carriers = (it.hh || []).map((h) => `${esc(h.n)} (${h.f === 'slain' ? 'fell' : 'retired'} at ${h.l}${h.k ? `, ${h.k} slain` : ''})`);
    const deeds = (it.hd || []).slice(-4).reverse().map((x) => `${esc(x.n)} ${esc(x.d)}`);
    const story = [
      it.lore ? esc(it.lore) : '',
      it.kc ? `${it.kc} slain with it${it.hh?.length ? ` across ${it.hh.length + (where === 'equip' ? 1 : 0)} hands` : ''}.` : '',
      deeds.length ? `Remembered: ${deeds.join('; ')}.` : '',
    ].filter(Boolean).join(' ');
    const fmt = (v, pct) => (pct ? Math.round(v) + '%' : Number.isInteger(v) ? String(v) : v.toFixed(1));
    const rows = statRows(it, cur, me.l).map(([n, a, b, , pct]) => {
      const dlt = a - b;
      const cls = !cur ? '' : Math.abs(dlt) < 0.05 ? 'eq' : dlt > 0 ? 'up' : 'dn';
      const dtx = !cur ? '' : Math.abs(dlt) < 0.05 ? '=' : `${dlt > 0 ? '▲ +' : '▼ '}${fmt(dlt, pct)}`;
      return `<tr><th>${n}</th><td>${fmt(a, pct)}</td>${where === 'equip' ? '' : `<td class="was">${cur ? fmt(b, pct) : '—'}</td><td class="${cls}">${dtx}</td>`}</tr>`;
    }).join('');
    // rev27: too strong for this heir yet: what it does now is in the table, its full strength here
    const held = worksAt(it, me.l) < it.il ? `<p class="note held">Too strong for you yet: it works as item level ${worksAt(it, me.l)} for now and grows with you, to ${esc(itemLine(it).replace(/ · (ranged|melee|trophy)/g, ''))} at level ${it.il - GEAR_BUFFER}.</p>` : '';
    const curKind = cur ? ITEMS[cur.k].kind : null;
    const kindNote = d.kind && curKind && d.kind !== curKind ? `<p class="note warn">Switches you to ${d.kind}: ${d.kind === 'melee' ? 'you will fight up close and swing faster' : 'you will shoot from range'}.</p>` : '';
    const why = wrongFac ? `Only ${FACTION_INFO[d.fac].plural.toLowerCase()} can wield this` : where === 'stash' && !atHome ? 'Equip it at home or camp' : '';
    const v = where === 'equip' ? 0 : this.verdict(it);
    const verdict = where === 'equip' ? '<span class="pill">Equipped</span>' : v === 1 ? `<span class="pill up">${cur ? 'Upgrade' : 'Fills an empty slot'}</span>` : v === -1 ? '<span class="pill dn">Weaker than yours</span>' : v === 0 ? '<span class="pill">About the same</span>' : '<span class="pill no">Not for your kind</span>';
    const arm = this.salvageArm === it.u;
    const dropArm = this.dropArm === it.u;
    return `<div class="ipanel" style="--q:${q.color}">
      <div class="ip-head"><div class="ip-ic">${pic(d.icon)}</div><div><h3>${it.hn ? esc(it.hn) : `${q.name} ${esc(d.name)}`}</h3>
        <p>${it.hn ? `${q.name} ${esc(d.name)} · ` : ''}${d.slot}${d.kind ? ' · ' + d.kind : ''} · tier ${d.tier} · ${where === 'bag' ? 'in your bag' : where === 'stash' ? 'in the stash' : 'worn'}${it.hl ? ` · heirloom of ${it.hl + 1}` : ''}</p></div>
        <button class="ip-x" data-act="unsel" aria-label="Close">${icon('hud-close')}</button></div>
      <div class="ip-verdict">${verdict}${cur ? `<small>vs your ${esc(itemName(cur))}</small>` : ''}</div>
      <table class="cmp">${where === 'equip' || !cur ? '' : '<tr class="hd"><th></th><td>This</td><td class="was">Yours</td><td></td></tr>'}${rows}</table>
      ${held}${kindNote}${carriers.length ? `<p class="note">Carried before you by ${carriers.join(', ')}.</p>` : ''}${story ? `<p class="note lore">${story}</p>` : ''}
      <div class="row-btns">
        ${where === 'equip' ? (d.slot !== 'weapon' ? `<button class="btn ghost" data-act="unequip" data-slot="${d.slot}">Take off</button>` : '<span class="note">Your weapon stays in hand.</span>') : `<button class="btn" data-act="equip" data-u="${it.u}" ${can ? '' : 'disabled'}>${why ? esc(why) : 'Equip'}</button>`}
        ${where !== 'equip' ? `<button class="btn ${arm ? 'warn' : 'ghost'}" data-act="salvage" data-u="${it.u}" ${where === 'stash' && !atHome ? 'disabled' : ''}>${arm ? `Tap again: salvage for ${salvageValue(it)}g` : `Salvage · ${salvageValue(it)}g`}</button>` : ''}
      </div>
      ${where !== 'equip' ? `<div class="row-btns" style="margin-top:6px"><button style="flex:1" class="btn ${dropArm ? 'warn' : 'ghost'}" data-act="drop" data-u="${it.u}" ${where === 'stash' && !atHome ? 'disabled' : ''}>${dropArm ? 'Tap again: drop it here' : where === 'stash' && !atHome ? 'Drop it at home or camp' : 'Drop on the ground'}</button></div>
      ${dropArm ? '<p class="note">It lies at your feet for 5 minutes. Anyone can tap it to pick it up, you included.</p>' : ''}` : ''}</div>`;
  }

  // ── Skills (ability loadout) ──
  skills() {
    const me = this.snap.me, f = this.app.faction;
    const keys = me.ab || ABILITIES[f].slice(0, 3).map((a) => a.key);
    const safe = me.rel === 0 || me.camp;
    const slot = this.skillSlot;
    const A = me.aff ? AFFINITIES[me.aff] : null;
    const slots = keys.map((k, i) => {
      const a = ABILITY_BY_KEY[k];
      return `<button class="ldslot${i === slot ? ' on' : ''}" data-act="lslot" data-i="${i}"><small>Slot ${i + 1}</small>${pic(a?.icon || 'star')}<b>${esc(a?.name || k)}</b><span>${a ? `${a.cd}s · ${apCost(a)} AP` : ''}</span></button>`;
    }).join('');
    const relics = this.inv?.relics || [];
    const byLevel = [...ABILITIES[f]].sort((a, b) => (a.lvl || 1) - (b.lvl || 1));
    const row = (a) => {
      const at = keys.indexOf(a.key);
      const locked = !knows(a, me.l, relics);
      const found = a.relic && relics.includes(a.key) && (a.lvl || 1) > me.l;
      const btn = locked ? `<span class="lockd">${icon('lock')}Level ${a.lvl}${a.relic ? ' or a page' : ''}</span>`
        : at === slot ? '<span class="pill up">In this slot</span>'
          : `<button class="btn${at >= 0 ? ' ghost' : ''}" data-act="ready" data-k="${a.key}">${at >= 0 ? `${icon('hud-swap')}Swap` : 'Ready'}</button>`;
      return `<div class="item ab-row${locked ? ' locked' : ''}${at >= 0 ? ' inuse' : ''}">${pic(a.icon)}<div><h4>${esc(a.name)}${at >= 0 ? `<small class="slotno">slot ${at + 1}</small>` : ''}</h4><p>${esc(a.desc)}</p><p class="abmeta">${a.cd}s cooldown · ${apCost(a)} AP${found ? ' · your House found its page' : a.lvl > 1 ? ` · from level ${a.lvl}` : ''}</p></div>${btn}</div>`;
    };
    const calling = A
      ? `<div class="sec" style="color:${A.color}">${esc(A.name)} <small style="font:600 12px var(--ui);color:var(--faint)">${esc(A.tag)}</small></div>
         <p class="note">${esc(A.passive)}</p><div class="list">${A.abilities.map(row).join('')}</div>
         ${safe ? `<div class="row-btns" style="margin-top:8px"><button class="btn ghost" data-act="affinity">Walk another path…</button></div>` : ''}`
      : me.affOffer ? `<div class="row-btns" style="margin-top:12px"><button class="btn gold wide" data-act="affinity">Choose your calling</button></div>`
        : `<p class="note">At level 3 this heir chooses a calling: ${affinityKeys(f).map((k) => AFFINITIES[k].name).join(', ')}. Each adds three abilities here.</p>`;
    return `<p class="note">Pick a slot, then the ability for it. Abilities spend AP, which comes back over time and with every blow you land. Your House remembers the arc for every heir. ${safe ? 'You are home: swaps are free.' : 'Out in the field a newly readied ability starts on full cooldown.'}</p>
      <div class="loadout">${slots}</div>
      ${calling}
      <div class="sec">${esc(FACTION_INFO[f].single)} abilities</div>
      <div class="list">${byLevel.filter((a) => (a.lvl || 1) < 12).map(row).join('')}</div>
      <div class="sec">The long road</div>
      <p class="note">One more every level or two, up to level 23. Nothing new comes at 24 and 25: that is the time to bring your best things home and go out in a blaze of glory.</p>
      <div class="list">${byLevel.filter((a) => (a.lvl || 1) >= 12).map(row).join('')}</div>
      <div class="sec">Relics</div>
      <p class="note">Either side can learn these. Each comes at its level, or sooner when a delve keeper's chest gives your House its page. A page stays with the House for every heir.</p>
      <div class="list">${RELICS.map(row).join('')}</div>`;
  }

  /** Choose (or change) the heir's calling. */
  affinity() {
    const me = this.snap?.me;
    if (!me) return;
    const cost = me.aff ? 60 + me.l * 6 : 0;
    this.modal(`<h2>Choose a calling</h2>
      <p class="lead">${me.aff ? `Walking a new path costs ${cost} gold, and the old path's boons fall away.` : 'Every heir walks one path. It brings a gift, three abilities for your arc, and boons of its own.'}</p>
      <div class="affs">${Object.entries(AFFINITIES).filter(([, A]) => A.faction === this.app.faction).map(([k, A]) => `<button class="affc${me.aff === k ? ' on' : ''}" style="--c:${A.color}" data-m="aff" data-k="${k}">
        <div class="h">${pic(A.crest || A.icon)}<div><b>${esc(A.name)}</b><small>${esc(ROLE_WORD[A.role] || '')} · ${esc(A.tag)}</small></div></div>
        <p>${esc(A.passive)}</p>
        <ul>${A.abilities.map((a) => `<li><b>${esc(a.name)}</b> (lvl ${a.lvl}): ${esc(a.desc)}</li>`).join('')}</ul></button>`).join('')}</div>
      <div class="row-btns" style="margin-top:10px"><button class="btn ghost" data-m="close" style="flex:1">${me.aff ? 'Keep my path' : 'Later'}</button></div>`, 'affinity');
  }

  // ── Craft ──
  craft(sub) {
    const me = this.snap.me;
    const home = me.rel === 0 || me.camp;
    const lvl = me.l;
    const have = (k) => this.have(k);
    const canPay = (r) => Object.entries(r.cost).every(([k, n]) => have(k) >= n);
    let list = RECIPES.filter((r) => r.cat === sub && recipeAllowed(r, this.app.faction));
    const ready = list.filter(canPay).length;
    if (this.craftFilter === 'ready') list = list.filter(canPay);
    const card = (r) => {
      const ok = canPay(r);
      let name = r.name, desc = '', ic = (r.out.draughts || 0) > 2 ? 'tr-healing-draughts' : 'tr-healing-draught', col = '#8ff09a', extra = '';
      if (r.out.item) {
        const d = ITEMS[r.out.item];
        name = d.name; ic = d.icon; col = TIER_COL[d.tier];
        const il = Math.min(lvl, TIER_CAP[d.tier]);
        const preview = { k: r.out.item, q: 0, il };
        const cur = this.inv.equip[d.slot];
        const a = gearScore(preview, lvl), b = cur ? gearScore(cur, lvl) : 0;
        const cmp = !cur ? '<em class="up">fills an empty slot</em>' : a > b * 1.02 ? '<em class="up">▲ beats yours</em>' : a < b * 0.98 ? '<em class="dn">▼ below yours</em>' : '<em>≈ yours</em>';
        desc = `${d.slot} · item level ${il} · ${itemLine(preview)}`;
        extra = `<div class="rc-cmp">${cmp}</div>`;
      } else if (r.out.decor) {
        const d = DECOR[r.out.decor];
        ic = DECOR_ICON[r.out.decor] || 'house'; col = '#e8c35a';
        const owned = this.inv.stash.decor?.[r.out.decor] || 0;
        const placed = this.inv.house.home.decor.filter((x) => x.k === r.out.decor).length;
        desc = `+${d.comfort} comfort · +${(d.comfort * 1.5).toFixed(1)}% XP warmth${owned || placed ? ` · ${owned} to place, ${placed} placed` : ''}`;
      } else {
        desc = `Heals 42% over 4 seconds · you carry ${me.dr}`;
      }
      return `<div class="rcp${ok ? ' ready' : ''}" style="--c:${col}"><div class="rc-ic">${pic(ic)}</div>
        <div class="rc-main"><h4>${esc(name)}</h4><p>${desc}</p>${extra}<div class="mats">${matsHtml(r.cost, have)}</div></div>
        <button class="btn" data-act="craft" data-id="${r.id}" ${ok && home ? '' : 'disabled'}>${ok ? (r.cat === 'brew' ? 'Brew' : 'Craft') : 'Need more'}</button></div>`;
    };
    let rows = '';
    if (sub === 'gear') {
      for (const t of [1, 2, 3]) {
        const tl = list.filter((r) => ITEMS[r.out.item].tier === t).sort((a, b) => +canPay(b) - +canPay(a));
        if (!tl.length) continue;
        rows += `<div class="sec tier" style="--c:${TIER_COL[t]}">Tier ${t} <small>item level up to ${TIER_CAP[t]}${t === 1 ? ' · quality is rolled: Fine, Rare or Mythic if fortune smiles' : ''}${t === 3 ? ' · moonshard and grave dust come from the contested middle' : ''}</small></div><div class="list">${tl.map(card).join('')}</div>`;
      }
    } else rows = `<div class="list">${list.sort((a, b) => +canPay(b) - +canPay(a)).map(card).join('')}</div>`;
    const where = home
      ? `<div class="bench on">${icon('hud-craft')}<div><b>${me.camp ? 'At the camp bench' : 'At the workbench'}</b><span>${sub === 'brew' ? 'Brews go straight into your bag.' : sub === 'decor' ? 'Decor waits in the stash until you place it under House.' : 'Gear goes to your stash: equip it from Bag › Stash.'}</span></div></div>`
      : `<div class="bench">${icon('lock')}<div><b>Away from the bench</b><span>Craft in your Haven or at your hinterland camp. You can still plan here.</span></div>${me.rel > 0 ? '<button class="btn ghost" data-act="recall">Recall</button>' : ''}</div>`;
    return `${where}
      <div class="chips filt"><button class="chip${this.craftFilter === 'all' ? ' on' : ''}" data-act="cf" data-k="all">All</button><button class="chip${this.craftFilter === 'ready' ? ' on' : ''}" data-act="cf" data-k="ready">Can make now · ${ready}</button></div>
      ${rows || '<p class="note">Nothing you can make yet. Gather at the glinting nodes, and loot monsters.</p>'}`;
  }

  // ── House ──
  house(sub) {
    const inv = this.inv, h = inv.house, me = this.snap.me;
    const home = me.rel === 0;
    if (sub === 'bloodline') {
      const rows = Object.entries(PERKS).map(([k, p]) => {
        const r = h.perks[k] || 0;
        const max = r >= p.max;
        const cost = max ? 0 : p.cost(r + 1);
        return `<div class="item">${icon('crown')}<div><h4>${esc(p.name)}<span class="pips">${Array.from({ length: p.max }, (_, i) => `<i class="${i < r ? 'on' : ''}"></i>`).join('')}</span></h4>
          <p>${r ? esc(p.desc(r)) : 'Not yet in the blood'}${max ? '' : ` · next: ${esc(p.desc(r + 1))}`}</p></div>
          <button class="btn" data-act="perk" data-key="${k}" ${!max && h.renown >= cost ? '' : 'disabled'}>${max ? 'Max' : cost + ' renown'}</button></div>`;
      }).join('');
      return `<p class="note">Bloodline perks are permanent for House ${esc(h.name)}. Renown comes from each heir's ledger when their story ends, and from great deeds.</p>
        <div class="kv"><div><b>${h.renown}</b>Renown</div><div><b>${h.gen}</b>Current generation</div></div>
        ${h.grudgeName ? `<p class="note warn">Grudge: House ${esc(h.grudgeName)} took your last heir. Their heir shows on the map when near; felling them settles it for renown.</p>` : ''}
        <div class="list" style="margin-top:10px">${rows}</div>`;
    }
    if (sub === 'lineage') {
      const L = inv.ledger;
      const cur = heirCard({ name: inv.name, faction: h.faction, look: h.look, level: me.l, calling: me.aff, ribbons: h.dt, tags: ['Living now', `Generation ${h.gen}`], note: epitaph({ ...L, status: 'alive' }, this.snap.time) });
      const past = [...h.heirs].reverse().map((r) => heirCard({ name: r.heir, faction: h.faction, look: h.look, level: r.level, calling: r.aff,
        state: r.status === 'slain' ? 'slain' : 'retired', tags: [`Season ${r.season}`, `+${r.renown} renown`], note: r.epitaph })).join('');
      return `<p class="note">The line of ${esc(h.given)}, House ${esc(h.name)}. Every heir is a chapter.</p><div class="list">${cur}${past}</div>${past ? '' : '<p class="note">No heir has fallen yet. Long may it last.</p>'}`;
    }
    // home
    const tier = h.home.tier;
    const T = HOME_TIERS[tier], next = HOME_TIERS[tier + 1];
    const foot = houseFootprint(tier);
    const decorStash = Object.entries(inv.stash.decor || {}).filter(([, n]) => n > 0);
    if (this.decorPick && !(inv.stash.decor[this.decorPick] > 0)) this.decorPick = null;
    if (this.plotSel != null && !h.home.decor[this.plotSel]) this.plotSel = null;
    const full = h.home.decor.length >= T.slots;
    if (this.plotSel == null) this.plotMove = false;
    const Q = Math.PI / 2;
    /** One placed piece drawn as seen from above: turned the way it faces, fences joined to their neighbours. */
    const piece = (d) => {
      const links = decorLinks(h.home.decor, d);
      const join = DECOR[d.k]?.join;
      if (join) {
        const arms = !links ? (Math.round(d.rot / Q) % 2 === 0 ? 'e w' : 'n s')
          : !(links & 5) ? 'e w' : !(links & 10) ? 'n s'
          : ['n', 'e', 's', 'w'].filter((_, j) => links & (1 << j)).join(' ');
        return `<i class="fen">${arms.split(' ').map((a) => `<b class="fa ${a}"></b>`).join('')}<b class="fp"></b></i>`;
      }
      const deg = -Math.round((d.rot || 0) / Q) * 90;
      return `<i class="face" style="transform:rotate(${deg}deg)">${icon(DECOR_ICON[d.k] || 'house')}<b class="front"></b></i>`;
    };
    let cells = '';
    let fx0 = 9, fx1 = -1, fz0 = 9, fz1 = -1;
    const aiming = home && ((this.decorPick && !full) || this.plotMove);
    for (let cz = 5; cz >= 0; cz--) {
      for (let cx = 0; cx < 6; cx++) {
        const key = cx + ',' + cz;
        const pos = `grid-column:${cx + 1};grid-row:${6 - cz}`;
        if (foot.has(key)) { fx0 = Math.min(fx0, cx); fx1 = Math.max(fx1, cx); fz0 = Math.min(fz0, cz); fz1 = Math.max(fz1, cz); continue; }
        const di = h.home.decor.findIndex((d) => d.cx === cx && d.cz === cz);
        if (di >= 0) {
          const d = h.home.decor[di];
          cells += `<button class="cell has${DECOR[d.k]?.join ? ' joins' : ''}${this.plotSel === di ? ' sel' : ''}" style="${pos}" data-act="psel" data-i="${di}" title="${esc(DECOR[d.k].name)}">${piece(d)}</button>`;
        } else {
          // ghost of what would land here, already lined up with any fence it touches
          let ghost = '';
          if (aiming && this.decorPick && !this.plotMove && DECOR[this.decorPick]?.join) {
            const g = { k: this.decorPick, cx, cz, rot: this.pickRot * Q };
            const near = decorLinks([...h.home.decor, g], g);
            if (near) ghost = piece({ ...g, rot: 0 });
          }
          cells += `<button class="cell${aiming ? ' target' : ''}" style="${pos}" data-act="${this.plotMove ? 'moveto' : 'place'}" data-cx="${cx}" data-cz="${cz}">${ghost ? `<span class="ghost">${ghost}</span>` : ''}</button>`;
        }
      }
    }
    cells += `<div class="cell house t${tier}" style="grid-column:${fx0 + 1}/${fx1 + 2};grid-row:${6 - fz1}/${7 - fz0}">${icon('hud-house')}<span>${T.name}</span></div>`;
    const warm = Math.round(warmthBonus(h.comfort) * 100);
    const sel = this.plotSel != null ? h.home.decor[this.plotSel] : null;
    const selBar = sel ? `<div class="plotbar">${icon(DECOR_ICON[sel.k] || 'house')}<div><b>${esc(DECOR[sel.k].name)}</b><span>${this.plotMove ? 'Tap an empty square to move it' : `+${DECOR[sel.k].comfort} comfort${DECOR[sel.k].join ? ' · joins fences beside it' : ''}`}</span></div>
        <div class="pb-acts">
          <button class="btn ghost" data-act="turn" data-i="${this.plotSel}" ${home ? '' : 'disabled'} title="Turn a quarter">⟳ Turn</button>
          <button class="btn ghost${this.plotMove ? ' on' : ''}" data-act="pmove" ${home ? '' : 'disabled'}>${this.plotMove ? 'Cancel' : 'Move'}</button>
          <button class="btn ghost" data-act="unplace" data-i="${this.plotSel}" ${home ? '' : 'disabled'}>Put away</button>
        </div></div>` : '';
    const pickJoin = this.decorPick && DECOR[this.decorPick]?.join;
    const pickBar = this.decorPick && home && !full ? `<div class="plotbar pick"><i class="face" style="transform:rotate(${-this.pickRot * 90}deg)">${icon(DECOR_ICON[this.decorPick] || 'house')}<b class="front"></b></i><div><b>Placing: ${esc(DECOR[this.decorPick].name)}</b><span>${pickJoin ? 'Lines up with any fence it touches' : ['Faces the road', 'Faces east', 'Faces the house', 'Faces west'][this.pickRot]}</span></div>
        <div class="pb-acts"><button class="btn ghost" data-act="pickturn">⟳ Turn</button></div></div>` : '';
    const pal = decorStash.map(([k, n]) => `<button class="dtile${this.decorPick === k ? ' on' : ''}" data-act="pick" data-k="${k}">${icon(DECOR_ICON[k] || 'house')}<b>${esc(DECOR[k].name)}</b><small>×${n} · +${DECOR[k].comfort}</small></button>`).join('');
    const hint = !home ? 'Decorating happens at home, in your Haven.' : this.plotMove ? 'Tap an empty square to move the piece there.' : full ? 'Every slot is used. Build a bigger home for more room, or tap a piece to turn or move it.' : this.decorPick ? `Tap a glowing square to place the ${esc(DECOR[this.decorPick].name.toLowerCase())}.` : decorStash.length ? 'Pick a piece above, then tap a square. Tap a placed piece to turn, move or put it away.' : h.home.decor.length ? 'Tap a placed piece to turn, move or put it away. Make more under Craft › Decor.' : 'Make decor under Craft › Decor, then place it here. Comfort warms every future heir.';
    return `<div class="homehead">
        <div class="hh-ic">${icon('hud-house')}</div>
        <div class="hh-main"><b>${T.name} of House ${esc(h.name)}</b>
          <div class="meter"><i style="width:${Math.min(100, (h.home.decor.length / T.slots) * 100)}%"></i><span>${h.home.decor.length}/${T.slots} decor slots</span></div>
          <div class="meter warm"><i style="width:${Math.min(100, (warm / 45) * 100)}%"></i><span>+${warm}% XP warmth · ${h.comfort} comfort${warm >= 45 ? ' · at its peak' : ''}</span></div>
        </div></div>
      ${next ? `<div class="rcp${Object.entries(next.cost).every(([k, n]) => this.have(k) >= n) ? ' ready' : ''}" style="--c:#e8c35a"><div class="rc-ic">${icon('hud-house')}</div><div class="rc-main"><h4>Build a ${next.name}</h4><p>${next.slots} decor slots (+${next.slots - T.slots}) and a grander home in town</p><div class="mats">${matsHtml(next.cost, (k) => this.have(k))}</div></div><button class="btn" data-act="upgrade" ${home && Object.entries(next.cost).every(([k, n]) => this.have(k) >= n) ? '' : 'disabled'}>Build</button></div>` : ''}
      <div class="sec">Decorate</div>
      ${pal ? `<div class="dpal">${pal}</div>` : ''}
      <p class="note">${hint}</p>
      ${pickBar}
      <div class="plotwrap"><div class="back">the house side</div><div class="plot">${cells}</div>
      <div class="road">the road</div></div>
      ${selBar}`;
  }

  // ── Errands ──
  quests(sub) {
    const inv = this.inv, me = this.snap.me;
    const Q = inv.quests || { active: [], offers: [], done: 0 };
    const w = this.app.world;
    const qHtml = (q, act) => {
      const pct = Math.round((q.have / q.need) * 100);
      const rw = `+${q.rw.xp} XP · +${q.rw.gold} gold${q.rw.gear ? ' · gear' : ''}`;
      const where = q.x != null ? ` · ${Math.round(Math.hypot(q.x - me.x, q.z - me.z))}m away` : '';
      return `<div class="item quest">${icon('hud-errands')}<div><h4>${esc(q.title)}</h4><p>${esc(q.desc)}${where}</p>
        ${act === 'drop' && q.need > 1 ? `<div class="bar"><i style="width:${pct}%"></i></div>` : ''}<p class="rw">${rw}</p></div>
        ${act === 'take' ? `<button class="btn" data-act="qtake" data-id="${q.id}" ${Q.active.length >= 3 ? 'disabled' : ''}>Take</button>` : `<button class="btn ghost" data-act="qdrop" data-id="${q.id}">Drop</button>`}</div>`;
    };
    if (sub === 'board') {
      return `<p class="note">Errands fit your level. Carry up to three. The board refreshes every few minutes when you are home or at camp.</p>
        <div class="list">${Q.offers.length ? Q.offers.map((q) => qHtml(q, 'take')).join('') : '<p class="note">Nothing on the board right now. Check back at home or camp.</p>'}</div>`;
    }
    if (sub === 'atlas') {
      const seen = new Set(inv.ledger.seen || []);
      const found = w.landmarks.filter((l) => seen.has(l.id));
      const known = new Set(inv.ways || []);
      const myWays = w.ways.filter((x) => x.faction === this.app.faction);
      const lairs = w.lairs.filter((L) => L.faction === this.app.faction).sort((a, b) => a.lvl - b.lvl);
      const cleared = new Set(inv.ledger.lairNames || []);
      return `<div class="kv"><div><b>${found.length}/${w.landmarks.length}</b>Places found by this heir</div><div><b>${known.size}/${myWays.length}</b>Waystones your House knows</div></div>
        <div class="sec">Lairs in your country</div>
        <div class="zones">${lairs.map((L) => `<div><b>${esc(L.name)} · level ${L.lvl}</b><span>${esc(MONSTERS[LAIR_KINDS[L.kind].keeper].name)} · ${L.where === 'hinterland' ? 'in the hinterland' : L.where === 'haven' ? 'in the haven' : 'on the frontier'}${cleared.has(L.name) ? ' · cleared by this heir' : ''}</span></div>`).join('')}</div>
        <div class="sec">Waystones</div>
        <div class="zones">${myWays.map((x) => `<div><b>${esc(x.name)}</b><span>${known.has(x.id) ? 'Known' : 'Not yet found'}</span></div>`).join('')}</div>
        ${found.length ? `<div class="sec">Places found</div><div class="chips">${found.map((l) => `<span class="chip">${esc(l.name)}</span>`).join('')}</div>` : ''}
        <div class="row-btns" style="margin-top:10px"><button class="btn ghost" data-act="map">Open the map</button></div>`;
    }
    return `<p class="note">${Q.done ? `${Q.done} errand${Q.done === 1 ? '' : 's'} done by this heir. ` : ''}Rewards arrive the moment an errand is done.</p>
      <div class="list">${Q.active.length ? Q.active.map((q) => qHtml(q, 'drop')).join('') : '<p class="note">No errands carried. Take some from the Board.</p>'}</div>
      ${Q.active.length < 3 && Q.offers.length ? `<div class="row-btns" style="margin-top:8px"><button class="btn ghost" data-act="board">See the board (${Q.offers.length})</button></div>` : ''}`;
  }

  // ── Party ──
  party() {
    const snap = this.snap, me = snap.me;
    const nearby = this.cache.nearby;
    if (!this.cache.nearbyAt || performance.now() - this.cache.nearbyAt > 2500) {
      this.cache.nearbyAt = performance.now();
      this.app.query('nearby').then((r) => { this.cache.nearby = r.list; this.render(false); });
    }
    const members = snap.party.map((m) => heirCard({ name: m.n, faction: m.f || this.app.faction, look: m.lk, level: m.l, house: m.h, calling: m.a, lead: m.lead, ribbons: m.dt,
      state: m.dead ? 'fallen' : 'alive', hp: m.hp, mh: m.mh, tags: [m.dead ? '' : `${m.hp} / ${m.mh} health`] })).join('');
    const inv = me.inv ? `<div class="item">${icon('hud-party')}<div><h4>${esc(me.inv.n)} invites you</h4><p>Join their party?</p></div><div class="row-btns"><button class="btn" data-act="accept">Join</button><button class="btn ghost" data-act="decline">No</button></div></div>` : '';
    const list = (nearby || []).map((o) => heirCard({ name: o.n, faction: o.f || this.app.faction, look: o.lk, level: o.l, house: o.h, calling: o.a, lead: o.lead, ribbons: o.dt,
      hp: o.hp, mh: o.mh, tags: [`${o.d} m away`, o.same ? 'In your party' : o.party ? 'In a party' : ''],
      action: `<button class="btn" data-act="invite" data-id="${o.id}" ${o.same || o.party ? 'disabled' : ''}>${o.same ? 'With you' : o.party ? 'Busy' : 'Invite'}</button>` })).join('');
    return `<p class="note">Parties share XP from kills nearby, and your shields and tonics reach them. Up to four.</p>
      ${inv}
      ${snap.party.length ? `<div class="sec">Your party</div><div class="list">${members}</div><div class="row-btns" style="margin-top:8px"><button class="btn ghost" data-act="leave">Leave party</button></div>` : ''}
      <div class="sec">Kin nearby</div>
      ${list ? `<div class="list">${list}</div>` : `<p class="note">${nearby ? 'No one of your kind within 40 paces.' : 'Looking around…'}</p>`}`;
  }

  // ── Ledger ──
  ledger(sub) {
    const inv = this.inv, snap = this.snap;
    const foes = FACTION_INFO[enemyOf(this.app.faction)];
    if (sub === 'heir') {
      const L = inv.ledger;
      const mk = monsterKills(L);
      const lived = snap.time - L.born;
      return `<p class="note">${esc(inv.name)} of House ${esc(inv.house.name)}, born ${fmtTime(lived)} ago.</p>
        <div class="kv">
          <div><b>${L.peak}</b>Highest level</div><div><b>${mk}</b>Monsters slain</div>
          <div><b>${L.kills.gorb}</b>Gorbs</div><div><b>${L.kills.beast}</b>Beasts</div>
          <div><b>${L.kills.undead}</b>Wights</div><div><b>${L.kills.boss}</b>Gorb Mothers</div>
          <div><b>${L.pk}</b>${esc(foes.name)} slain</div><div><b>${L.valor.toFixed(1)}</b>Valor</div>
          <div><b>${L.pk} to 0</b>Kills to deaths</div><div><b>${L.falls}</b>Times fallen</div>
          <div><b>${Math.round(L.shrineTime / 60)}m</b>On the shrines</div><div><b>${L.bastions}</b>Bastions breached</div>
          <div><b>${L.firstSight ?? '—'}</b>Level at first sight of ${esc(foes.plural)}</div><div><b>${L.gold}</b>Gold earned</div>
          <div><b>${L.lairs || 0}</b>Lairs cleared</div><div><b>${L.elites || 0}</b>Lair keepers slain</div>
          <div><b>${L.quests || 0}</b>Errands done</div><div><b>${(L.seen || []).length}</b>Places found</div>
        </div>
        <div class="sec">If the season ended now</div>
        <div class="epi ${this.app.faction} retired"><h4>${esc(inv.name)}</h4><p>${esc(epitaph({ ...L, status: 'retired', died: snap.time }, snap.time))}</p></div>
        <p class="note">Valor weighs each kill by the level gap: felling someone above you counts for more, farming the weak counts for nearly nothing.</p>`;
    }
    const data = this.cache.memorial;
    if (!this.cache.memAt || performance.now() - this.cache.memAt > 5000) {
      this.cache.memAt = performance.now();
      this.app.query('memorial').then((r) => { this.cache.memorial = r; this.render(false); });
    }
    if (sub === 'memorial') {
      if (!data) return '<p class="note">Reading the memorial…</p>';
      const f = this.memFilter;
      const recs = data.records.filter((r) => f === 'all' || (f === 'mine' ? r.houseId === inv.house.id : r.faction === f));
      return `<div class="chips">${[['all', 'All'], ['mine', 'My House'], ['witch', 'Witches'], ['hunter', 'Hunters']].map(([k, n]) => `<button class="chip${f === k ? ' on' : ''}" data-act="memf" data-k="${k}">${n}</button>`).join('')}</div>
        <div style="margin-top:10px">${recs.length ? `<div class="list">${recs.map((r) => heirCard({ name: r.heir, faction: r.faction, look: r.lk, level: r.peak, house: r.house, calling: r.affinity,
          state: r.status === 'slain' ? 'slain' : 'retired', tags: [`Season ${r.season}`], note: r.epitaph })).join('')}</div>` : '<p class="note">No names carved yet.</p>'}</div>`;
    }
    if (sub === 'honors') {
      if (!data) return '<p class="note">Reading the memorial…</p>';
      return `<p class="note">No first place. These are the names the valley remembers this season.</p>
        ${data.honors.map((h) => `<div class="honor">${icon('crown')}<div><h4>${esc(h.name)}</h4><p>${h.heir ? `<b>${esc(h.heir)}</b> of House ${esc(h.house)} · ${esc(h.value)}` : esc(h.desc) + ' · unclaimed'}</p></div></div>`).join('')}`;
    }
    // season
    const se = snap.obj.se;
    const shrines = this.app.world.shrines.map((s, i) => {
      const st = snap.obj.sh[i];
      return `<div><b>${esc(s.name)}</b><span>${st[1] ? 'Held by the ' + FACTION_INFO[st[1]].name : 'Unclaimed'} · ${st[2]} witches, ${st[3]} hunters on it</span></div>`;
    }).join('');
    const last = data?.last;
    return `<div class="score"><div class="w"><b>${se.sc.witch}</b>Witches</div><div class="h"><b>${se.sc.hunter}</b>Hunters</div></div>
      <p class="note">Season ${se.n}: ${esc(se.name)} · ends in ${fmtLong(se.left)} · ${se.raid ? `Raid Night, ${fmtTime(se.rl)} left` : `next Raid Night in ${fmtTime(se.rl)}`}</p>
      ${se.cal ? `<p class="note">${esc(yearNote(se.cal, se.cm))}</p>` : ''}
      ${se.rn ? this.raidNight(se, snap, inv) : ''}
      <div class="sec">Shrines</div><div class="zones">${shrines}</div>
      <p class="note">Held shrines score every few seconds, double on Raid Night. Hold two on Raid Night and the enemy bastion can be breached.</p>
      <div class="sec">How death works here</div>
      <div class="zones">
        <div><b>Your Haven</b><span>Safe. Knocked out at worst. Your bag banks itself.</span></div>
        <div><b>Your Frontier</b><span>Fallen, not slain: your bag drops, you wake wounded.</span></div>
        <div><b>Your Hinterland</b><span>The big side country off your frontier. Warded: no enemy can enter. Fallen, not slain. Its camp banks your bag.</span></div>
        <div><b>Contested</b><span>Death is final. The heir's chapter closes.</span></div>
        <div><b>Enemy Frontier</b><span>Death is final, and their bastion shoots you.</span></div>
        <div><b>Enemy Haven</b><span>Warded. You cannot enter.</span></div>
      </div>
      ${last ? `<div class="sec">Last season</div><p class="note">Season ${last.n}: ${last.winner ? 'the ' + FACTION_INFO[last.winner].name + ' carried the valley' : 'a draw'}, ${last.score.witch} to ${last.score.hunter}.</p>` : ''}`;
  }

  // ── clicks inside sheets ──
  async onClick(e) {
    const b = /** @type {HTMLElement|null} */ (/** @type {HTMLElement} */ (e.target).closest('[data-act]'));
    if (!b) return;
    const a = b.dataset.act;
    sfx('ui');
    const C = (cmd) => this.app.cmd(cmd);
    switch (a) {
      case 'sel': {
        const u = +(/** @type {string} */ (b.dataset.u));
        this.sel = this.sel && this.sel.u === u ? null : { u, w: b.dataset.w };
        this.salvageArm = null; this.dropArm = null;
        this.renderAt = 0; this.render(false);
        return;
      }
      case 'unsel': this.sel = null; this.salvageArm = null; this.dropArm = null; this.render(false); return;
      case 'equip': await C({ c: 'equip', u: +(/** @type {string} */ (b.dataset.u)) }); break;
      case 'unequip': await C({ c: 'unequip', slot: b.dataset.slot }); break;
      case 'dyes': this.dyeOpen = !this.dyeOpen; break;
      case 'dye': await C({ c: 'dye', i: b.dataset.i === '' ? null : +(/** @type {string} */ (b.dataset.i)) }); break;
      case 'salvage': {
        const u = +(/** @type {string} */ (b.dataset.u));
        if (this.salvageArm !== u) { this.salvageArm = u; this.dropArm = null; this.render(false); return; }
        this.salvageArm = null;
        await C({ c: 'salvage', u }); this.sel = null; break;
      }
      case 'drop': {
        const u = +(/** @type {string} */ (b.dataset.u));
        if (this.dropArm !== u) { this.dropArm = u; this.salvageArm = null; this.render(false); return; }
        this.dropArm = null;
        await C({ c: 'drop', u }); this.sel = null; break;
      }
      case 'boon': this.boons(this.snap?.me.bo); return;
      case 'lslot': this.skillSlot = +(/** @type {string} */ (b.dataset.i)); this.render(false); return;
      case 'ready': await C({ c: 'loadout', slot: this.skillSlot, key: b.dataset.k }); break;
      case 'affinity': this.affinity(); return;
      case 'cf': this.craftFilter = b.dataset.k || 'all'; break;
      case 'recall': await C({ c: 'recall' }); this.close(); return;
      case 'psel': { const i = +(/** @type {string} */ (b.dataset.i)); this.plotSel = this.plotSel === i ? null : i; this.plotMove = false; this.decorPick = null; this.render(false); return; }
      case 'turn': await C({ c: 'turn', i: +(/** @type {string} */ (b.dataset.i)) }); break;
      case 'pmove': this.plotMove = !this.plotMove; this.render(false); return;
      case 'moveto': if (this.plotMove && this.plotSel != null) { await C({ c: 'move', i: this.plotSel, cx: +(/** @type {string} */ (b.dataset.cx)), cz: +(/** @type {string} */ (b.dataset.cz)) }); this.plotMove = false; } break;
      case 'pickturn': this.pickRot = (this.pickRot + 1) % 4; this.render(false); return;
      case 'craft': await C({ c: 'craft', id: b.dataset.id }); break;
      case 'upgrade': await C({ c: 'upgrade' }); break;
      case 'pick': this.decorPick = this.decorPick === b.dataset.k ? null : b.dataset.k; this.plotSel = null; this.render(false); return;
      case 'place': if (this.decorPick) await C({ c: 'place', k: this.decorPick, cx: +(/** @type {string} */ (b.dataset.cx)), cz: +(/** @type {string} */ (b.dataset.cz)), rot: this.pickRot * (Math.PI / 2) }); break;
      case 'unplace': await C({ c: 'unplace', i: +(/** @type {string} */ (b.dataset.i)) }); this.plotSel = null; break;
      case 'perk': await C({ c: 'perk', key: b.dataset.key }); break;
      case 'invite': await C({ c: 'invite', id: +(/** @type {string} */ (b.dataset.id)) }); this.cache.nearbyAt = 0; break;
      case 'accept': await C({ c: 'accept' }); break;
      case 'decline': await C({ c: 'decline' }); break;
      case 'leave': await C({ c: 'leave' }); break;
      case 'memf': this.memFilter = b.dataset.k || 'all'; break;
      case 'rally': { const r = await C({ c: 'rally', on: b.dataset.on === '1' }); if (r?.msg) this.app.hud?.toast(r.msg, r.ok ? 'info' : 'warn'); break; }
      case 'qtake': await C({ c: 'qtake', id: +(/** @type {string} */ (b.dataset.id)) }); break;
      case 'qdrop': await C({ c: 'qdrop', id: +(/** @type {string} */ (b.dataset.id)) }); break;
      case 'board': this.sub.quests = 'board'; this.render(true); return;
      case 'map': this.close(); this.map(); return;
    }
    this.renderAt = 0;
    this.render(false);
  }

  /**
   * Raid Night, as an event to gather for: the countdown, what is at stake,
   * who has answered the rally, and how the last one went.
   */
  raidNight(se, snap, inv) {
    const R = inv?.raid;
    const [nw, nh, mine, ww, hh] = R?.rally || [0, 0, 0, [], []];
    const at = (sec) => {
      const d = new Date(Date.now() + sec * 1000);
      const t = d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
      return d.toDateString() === new Date().toDateString() ? `today at ${t}` : `tomorrow at ${t}`;
    };
    const mins = Math.round((se.rlen || 0) / 60);
    const bast = this.app.world.bastions.map((b, i) => {
      const st = snap.obj.bs[i] || [100, null, false];
      return `<b class="${b.faction === 'witch' ? 'w' : 'h'}">${esc(b.name)} ${st[2] ? 'breached' : st[0] + '%'}</b>`;
    }).join(' · ');
    const held = { witch: 0, hunter: 0 };
    for (const s of snap.obj.sh) if (s[1]) held[s[1]]++;
    const names = (list, n) => (list.length ? esc(list.join(', ')) + (n > list.length ? ` and ${n - list.length} more` : '') : 'no one yet');
    const last = R?.last;
    const lastLine = last ? `${last.won ? `The ${FACTION_INFO[last.won].name} took the last Raid Night, ${last.got[last.won]} to ${last.got[last.won === 'witch' ? 'hunter' : 'witch']}.` : `The last Raid Night ended even.`}${last.top ? ` ${esc(last.top[0])} earned the most renown (${last.top[1]}).` : ''}${last.breach.length ? ` Breached: ${esc(last.breach.map((b) => b[1]).join(', '))}.` : ''}` : '';
    return `<div class="sec">Raid Night</div>
      <div class="raidnight${se.raid ? ' on' : ''}">
        <div class="clock"><b>${se.raid ? fmtTime(se.rl) : fmtLong(se.rn[0])}</b><span>${se.raid ? 'until dawn' : 'until night falls'}</span></div>
        <p class="when">${se.raid ? 'Night has fallen. To the shrines!' : `Falls ${at(se.rn[0])}, then ${at(se.rn[1])}.`} Twice a day, ${mins} minutes from dusk to dawn.</p>
        <div class="zones">
          <div><b>Shrines score double</b><span>Held now: ${held.witch} by the Witches, ${held.hunter} by the Hunters.</span></div>
          <div><b>Bastions can fall</b><span>Hold two shrines and the enemy bastion can be breached: 150 to your side, and every attacker's ledger remembers it. ${bast}</span></div>
          <div><b>Your own night</b><span>Only the renown you earn that night counts on the Raid Night standing, so a new heir can top it.</span></div>
        </div>
        ${se.raid ? '' : `<div class="rally">
          <p><b class="w">${nw} Witch${nw === 1 ? '' : 'es'}</b> · <b class="h">${nh} Hunter${nh === 1 ? '' : 's'}</b> answered the rally</p>
          <p class="who"><span class="w">${names(ww, nw)}</span><br><span class="h">${names(hh, nh)}</span></p>
          <button class="btn${mine ? ' ghost' : ''}" data-act="rally" data-on="${mine ? 0 : 1}">${mine ? 'Stand down' : 'Answer the rally'}</button>
        </div>`}
        ${lastLine ? `<p class="note">${lastLine}</p>` : ''}
      </div>`;
  }

  // ── modals ──
  modal(html, cls = '') {
    // leaving the pause menu for another card (map, a save) lets the valley run again
    if (this.modalOpen === 'pause' && cls !== 'pause') this.app.setPaused(false);
    const m = $('modal');
    $('modal-card').className = 'card ' + cls;
    $('modal-card').innerHTML = html;
    m.hidden = false;
    this.modalOpen = cls || 'modal';
  }

  closeModal() {
    if (this.modalOpen === 'pause') this.app.setPaused(false);
    $('modal').hidden = true;
    this.modalOpen = null;
    this.modalData = null;
  }

  async onModalClick(e) {
    const t = /** @type {HTMLElement} */ (e.target);
    if (t.id === 'modal' && !['founding', 'death', 'login', 'replaced', 'auth'].includes(this.modalOpen)) { this.closeModal(); return; }
    const b = /** @type {HTMLElement|null} */ (t.closest('[data-m]'));
    if (!b) return;
    const a = b.dataset.m;
    sfx('ui');
    switch (a) {
      case 'close': this.closeModal(); break;
      case 'boon': this.closeModal(); await this.app.cmd({ c: 'boon', key: b.dataset.k }); break;
      case 'aff': this.closeModal(); await this.app.cmd({ c: 'affinity', key: b.dataset.k }); break;
      case 'raise': this.closeModal(); await this.app.cmd({ c: 'raise' }); break;
      case 'fac':
        document.querySelectorAll('.fac').forEach((x) => x.classList.toggle('on', x === b));
        if (!b.dataset.f) break;
        this.modalData.faction = b.dataset.f;
        document.body.classList.toggle('hunter', b.dataset.f === 'hunter');
        /** @type {HTMLInputElement} */ ($('f-given')).value = this.randomGiven(b.dataset.f);
        /** @type {HTMLInputElement} */ ($('f-house')).value = this.randomHouse(b.dataset.f);
        this.modalData.look = 0;
        $('f-looks').innerHTML = this.lookButtons(b.dataset.f, 0);
        break;
      case 'look':
        this.modalData.look = +(/** @type {string} */ (b.dataset.k)) || 0;
        document.querySelectorAll('.lookpick').forEach((x) => x.classList.toggle('on', x === b));
        break;
      case 'found': {
        const given = /** @type {HTMLInputElement} */ ($('f-given')).value.trim().replace(/[^\p{L} '-]/gu, '').slice(0, 14) || 'Aric';
        const name = /** @type {HTMLInputElement} */ ($('f-house')).value.trim().replace(/[^\p{L} '-]/gu, '').slice(0, 16) || 'Vane';
        const cb = this.modalData.cb;
        const faction = this.modalData.faction;
        const look = this.modalData.look || 0;
        this.closeModal();
        cb({ given, name, faction, look });
        break;
      }
      case 'set': this.app.setSetting(b.dataset.k, b.dataset.v === 'true' ? true : b.dataset.v === 'false' ? false : isNaN(+(/** @type {string} */ (b.dataset.v))) ? b.dataset.v : +(/** @type {string} */ (b.dataset.v))); this.settings(); break;
      case 'ptab': this.settings(b.dataset.k); break;
      case 'flick': this.app.setFlick(String(b.dataset.k)); this.settings(); break;
      case 'unmute': if (b.dataset.k) this.app.chat?.unmute(b.dataset.k); this.settings(); break;
      case 'slot': this.app.switchSlot(+(/** @type {string} */ (b.dataset.k))); break;
      case 'exit': this.app.switchPlayer(); break;
      case 'install': this.installHelp(); break;
      case 'reset1': b.outerHTML = '<button class="btn warn" data-m="reset2">Yes, burn it all down</button>'; break;
      case 'reset2': this.app.resetHouse(); break;
      case 'login': this.submitLogin(); break;
      case 'auth': this.submitAuth(); break;
      case 'passwd': await this.submitPassword(b); break;
      case 'chpass': this.changePassword(); break;
      case 'switch': this.app.switchPlayer(); break;
      case 'reload': location.reload(); break;
      case 'export': await this.exportSave(b); break;
      case 'import': this.pickSave(); break;
      case 'import2': if (this.pending) this.app.loadSave(this.pending.player, this.pending.save); break;
      case 'map': this.map(); break;
      case 'mapin': this.mapView?.by(1.6); break;
      case 'mapout': this.mapView?.by(1 / 1.6); break;
      case 'mapme': case 'mapgo': {
        const v = this.mapView, me = this.snap.me;
        if (!v) break;
        const go = a === 'mapgo';
        v.x = go ? +(b.dataset.x || 0) : surfaceX(this.app.world, me.x); v.y = go ? +(b.dataset.z || 0) : me.z;
        v.pick = go ? b.dataset.k || '' : '';
        v.zoom = Math.max(v.zoom, 3.2);
        document.querySelectorAll('.opens button').forEach((o) => o.classList.toggle('on', o === b));
        v.draw();
        break;
      }
      case 'card': if (this.cardRec) { b.textContent = 'Drawing…'; const r = await shareCard(this.cardRec); b.textContent = r === 'shared' ? 'Shared' : r === 'saved' ? 'Saved to your device' : 'Could not share'; } break;
      case 'draw': {
        b.setAttribute('disabled', '');
        const r = await this.app.cmd({ c: 'well' });
        if (!r?.ok) { this.closeModal(); this.app.hud?.toast(r?.msg || 'The well did not answer. Try again', 'warn'); }
        break;
      }
      case 'travel': this.closeModal(); await this.app.cmd({ c: 'travel', id: +(/** @type {string} */ (b.dataset.id)) }); break;
      case 'dyev': this.daily(+(/** @type {string} */ (b.dataset.i)), true); break;
    }
  }

  /** Ask who is playing. Resolves with the cleaned player name and, on a shard, the password typed. */
  login(mode) {
    return new Promise((done) => {
      const server = mode === 'server';
      this.modal(`<a id="maker" href="https://huckleberryhamilton.github.io/#fantasy" aria-label="Made by HAM. Back to all games"><img src="icons/ham-logo.png" alt="H.A.M. logo: a half-cyborg pig holding a game controller" width="320" height="320"></a><h2>Who plays?</h2>
        <p class="lead">${server ? 'Your name and password bring back your House on any device.' : 'Your name brings back your House on this device.'}</p>
        <label class="field">Player name<input id="f-player" maxlength="${PLAYER_MAX}" autocomplete="username" autocapitalize="off" spellcheck="false" enterkeyhint="${server ? 'next' : 'go'}"></label>
        ${server ? `<label class="field">Password<input id="f-pass" type="password" maxlength="${PASS_MAX}" autocomplete="current-password" enterkeyhint="go"></label>` : ''}
        <p class="note" id="login-err" hidden>At least two letters or numbers.</p>
        <div class="row-btns" style="margin-top:10px"><button class="btn" data-m="login" style="flex:1">Play</button></div>
        <p class="note">${server ? 'New here? Pick a name and a password: the next screen asks for the password once more.' : `This is the offline valley, so saves stay in this browser. To move a House between PC and phone, download its save file in Settings and load it here.${LocalTransport.unclaimed() ? ' The House already on this device will be filed under the name you enter.' : ''}`}</p>
        ${mode === 'local' ? '<div class="row-btns"><button class="btn ghost" data-m="import" style="flex:1">Load a save file…</button></div>' : ''}`, 'login');
      this.modalData = { done, server };
      $('f-player').addEventListener('keydown', (e) => { if (e.key === 'Enter') { if (server) $('f-pass').focus(); else this.submitLogin(); } });
      if (server) $('f-pass').addEventListener('keydown', (e) => { if (e.key === 'Enter') this.submitLogin(); });
    });
  }

  submitLogin() {
    const name = cleanPlayer(/** @type {HTMLInputElement} */ ($('f-player')).value);
    const err = $('login-err');
    if (!name) { err.textContent = 'At least two letters or numbers.'; err.hidden = false; return; }
    const pass = this.modalData.server ? /** @type {HTMLInputElement} */ ($('f-pass')).value : '';
    if (this.modalData.server && !pass) { err.textContent = 'Enter your password, or choose one if you are new.'; err.hidden = false; return; }
    const done = this.modalData.done;
    this.closeModal();
    done({ name, pass });
  }

  /**
   * The shard asks for a password: the name's own (auth pass / wrong / slow)
   * or a first one (auth new / weak, `claim` when a House waits for it).
   * `typed` is a password from the first screen still to be confirmed.
   * @param {{auth:string, msg?:string, claim?:boolean, slow?:boolean}} m @param {string} name @param {string} typed
   * @param {(pass:string, create:boolean)=>void} send
   */
  password(m, name, typed, send) {
    const fresh = m.auth === 'new' || m.auth === 'weak';
    // asked again while the card is up (the socket reconnected): keep what is typed
    if (this.modalOpen === 'auth' && this.modalData?.kind === (fresh ? 'new' : m.auth === 'name' ? 'name' : 'pass')) {
      if (m.auth !== 'new' && m.auth !== 'pass') this.authNote(m.msg || '');
      return;
    }
    const field = (id, label, ac) => `<label class="field">${label}<input id="${id}" type="password" maxlength="${PASS_MAX}" autocomplete="${ac}" enterkeyhint="go"></label>`;
    const switchBtn = '<button class="btn ghost" data-m="switch">Switch player</button>';
    let html;
    if (m.auth === 'name') {
      html = `<h2>Pick another name</h2><p class="lead">${esc(m.msg || '')}</p><div class="row-btns">${switchBtn}</div>`;
    } else if (fresh) {
      const confirmOnly = !!typed && m.auth === 'new' && !m.slow;
      html = `<h2>${m.claim ? 'Keep your House' : 'Make the name yours'}</h2>
        <p class="lead">${m.claim ? `${esc(name)} has a House here but no password yet. Choose one now and only you can play it.` : `No one plays as ${esc(name)} yet. Its password is the key to your House on any device.`}</p>
        ${confirmOnly ? '' : field('f-pass', 'Password', 'new-password')}
        ${field('f-pass2', confirmOnly ? 'Type the password again' : 'Same password again', 'new-password')}
        <p class="note" id="auth-err"${m.auth === 'weak' || m.slow ? '' : ' hidden'}>${esc(m.auth === 'weak' || m.slow ? m.msg || '' : '')}</p>
        <div class="row-btns" style="margin-top:10px">${switchBtn}<button class="btn" data-m="auth" style="flex:1">${m.claim ? 'Keep it' : 'Play'}</button></div>
        <p class="note">At least ${PASS_MIN} characters. There is no email reset: if you forget it, whoever runs the server can give you a temporary one.</p>`;
    } else {
      html = `<h2>Welcome back</h2>
        <p class="lead">Enter the password for ${esc(name)}.</p>
        ${field('f-pass', 'Password', 'current-password')}
        <p class="note" id="auth-err"${m.auth === 'pass' ? ' hidden' : ''}>${esc(m.auth === 'pass' ? '' : m.msg || '')}</p>
        <div class="row-btns" style="margin-top:10px">${switchBtn}<button class="btn" data-m="auth" style="flex:1">Sign in</button></div>
        <p class="note">This device stays signed in until you switch player.</p>`;
    }
    this.modal(html, 'auth');
    this.modalData = { kind: fresh ? 'new' : m.auth === 'name' ? 'name' : 'pass', typed: fresh ? typed : '', claim: !!m.claim, send };
    for (const id of ['f-pass', 'f-pass2']) document.getElementById(id)?.addEventListener('keydown', (e) => { if (e.key === 'Enter') this.submitAuth(); });
    (document.getElementById('f-pass') || document.getElementById('f-pass2'))?.focus();
  }

  submitAuth() {
    const d = this.modalData;
    if (!d || d.kind === 'name') return;
    const val = (id) => /** @type {HTMLInputElement|null} */ (document.getElementById(id))?.value ?? '';
    if (d.kind === 'pass') {
      const pass = val('f-pass');
      if (!pass) { this.authNote('Enter your password.'); return; }
      this.closeModal();
      d.send(pass, false);
      return;
    }
    const first = document.getElementById('f-pass') ? val('f-pass') : d.typed;
    const again = val('f-pass2');
    if (first.length < PASS_MIN) { this.authNote(`Use at least ${PASS_MIN} characters.`); return; }
    if (first !== again) {
      this.authNote('The two passwords are not the same.');
      // a mistyped first-screen password: ask for both here
      if (!document.getElementById('f-pass')) this.password({ auth: 'weak', msg: 'The two passwords are not the same. Type it twice here.', claim: d.claim }, this.app.playerName, '', d.send);
      return;
    }
    this.closeModal();
    d.send(first, true);
  }

  /** A line of trouble on the password card. */
  authNote(msg) {
    const n = document.getElementById('auth-err');
    if (!n) return;
    n.textContent = msg;
    n.hidden = !msg;
  }

  /** Change the password from the menu. */
  changePassword(msg = '') {
    this.modal(`<h2>Change password</h2>
      <p class="lead">Other devices are signed out when it changes.</p>
      <label class="field">Current password<input id="f-old" type="password" maxlength="${PASS_MAX}" autocomplete="current-password"></label>
      <label class="field">New password<input id="f-pass" type="password" maxlength="${PASS_MAX}" autocomplete="new-password"></label>
      <label class="field">New password again<input id="f-pass2" type="password" maxlength="${PASS_MAX}" autocomplete="new-password"></label>
      <p class="note" id="auth-err"${msg ? '' : ' hidden'}>${esc(msg)}</p>
      <div class="row-btns" style="margin-top:10px"><button class="btn ghost" data-m="ptab" data-k="login">Back</button><button class="btn" data-m="passwd" style="flex:1">Change it</button></div>`, 'passwd');
  }

  async submitPassword(btn) {
    const val = (id) => /** @type {HTMLInputElement} */ ($(id)).value;
    const old = val('f-old'), pass = val('f-pass');
    if (!old) { this.authNote('Enter your current password.'); return; }
    if (pass.length < PASS_MIN) { this.authNote(`Use at least ${PASS_MIN} characters.`); return; }
    if (pass !== val('f-pass2')) { this.authNote('The two new passwords are not the same.'); return; }
    btn.disabled = true;
    const r = await this.app.changePassword(old, pass);
    if (this.modalOpen !== 'passwd') return;
    btn.disabled = false;
    if (r.ok) this.settings('login');
    else this.authNote(r.msg || 'That did not work. Try again.');
    if (r.ok && this.app.hud) this.app.hud.toast(r.msg || 'Password changed', 'warn');
  }

  /** Another sign-in under this name took over. */
  replaced() {
    this.modal(`<h2>Signed in elsewhere</h2>
      <p class="lead">Your name is now playing on another screen.</p>
      <div class="row-btns"><button class="btn ghost" data-m="switch">Switch player</button><button class="btn" data-m="reload" style="flex:1">Play here instead</button></div>`, 'replaced');
  }

  /** Hand the House to the player as a file: share sheet on phones, download elsewhere. */
  async exportSave(btn) {
    this.app.transport.save();
    const text = LocalTransport.exportSave(this.app.player);
    if (!text) { btn.textContent = 'Nothing to save yet'; return; }
    const name = `something-wicked-${this.app.player.toLowerCase().replace(/ /g, '-')}.json`;
    const file = new File([text], name, { type: 'application/json' });
    if (matchMedia('(pointer: coarse)').matches && navigator.canShare?.({ files: [file] })) {
      try { await navigator.share({ files: [file] }); btn.textContent = 'Shared'; return; }
      catch (e) { if (/** @type {any} */ (e).name === 'AbortError') return; }
    }
    const a = document.createElement('a');
    a.href = URL.createObjectURL(file);
    a.download = name;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 10000);
    btn.textContent = 'Downloaded';
  }

  /** Choose a save file and load it, asking first if that would replace a House. */
  pickSave() {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = '.json,application/json';
    input.onchange = async () => {
      const file = input.files?.[0];
      if (!file) return;
      const got = LocalTransport.readSave(await file.text());
      const player = got && (cleanPlayer(got.player) || cleanPlayer(this.app.player));
      if (!got || !player) { this.cardNote('That is not a Something Wicked save file.'); return; }
      if (!LocalTransport.hasSave(player)) { this.app.loadSave(player, got.save); return; }
      this.pending = { player, save: got.save };
      const back = this.modalOpen === 'login' ? '<button class="btn ghost" data-m="reload">Cancel</button>' : '<button class="btn ghost" data-m="close">Cancel</button>';
      this.modal(`<h2>Replace this House?</h2>
        <p class="lead">This device already has a save for ${esc(player)}. The file's House ${esc(got.save.house.name)} will replace it.</p>
        <div class="row-btns">${back}<button class="btn warn" data-m="import2" style="flex:1">Replace it</button></div>`, 'replace');
    };
    input.click();
  }

  /** A line of trouble, on the open card. */
  cardNote(msg) {
    const p = document.createElement('p');
    p.className = 'note';
    p.textContent = msg;
    $('modal-card').appendChild(p);
  }

  randomGiven(f) { return GIVEN[f][Math.floor(Math.random() * GIVEN[f].length)]; }
  randomHouse(f) { return HOUSES[f][Math.floor(Math.random() * HOUSES[f].length)]; }

  /** The four looks a House can wear, as round portraits to pick from. */
  lookButtons(f, on) {
    return LOOKS[f].map((L, i) => `<button class="lookpick${i === on ? ' on' : ''}" data-m="look" data-k="${i}" title="${esc(L.name)}" aria-label="${esc(L.name)}">${portraitSVG(f, i)}<span>${esc(L.name)}</span></button>`).join('');
  }

  founding(cb) {
    this.modal(`<h2>Found your House</h2>
      <p class="lead">Each heir is one life. When one falls, the next of the line takes up the name: ${esc('Aric I, Aric II, Aric III…')}</p>
      <div class="facs">
        <button class="fac w on" data-m="fac" data-f="witch">${pic('cr-witch')}<b>Witch</b><span>Manakind. Hexfire, bramble snares and wards. A home that grows stranger.</span></button>
        <button class="fac h" data-m="fac" data-f="hunter">${pic('cr-hunter')}<b>Hunter</b><span>The Helsings. Silver bolts, iron traps and tonics. A lodge of trophies.</span></button>
      </div>
      <div class="field">The look of your line<div id="f-looks" class="looks">${this.lookButtons('witch', 0)}</div></div>
      <label class="field">Given name, carried by every heir<input id="f-given" maxlength="14" autocomplete="off" value="${esc(this.randomGiven('witch'))}"></label>
      <label class="field">House name<input id="f-house" maxlength="16" autocomplete="off" value="${esc(this.randomHouse('witch'))}"></label>
      <div class="row-btns" style="margin-top:10px"><button class="btn" data-m="found" style="flex:1">Found the House</button></div>
      <p class="note">Your Haven is safe. Your Frontier costs you your bag. The Contested middle is where heirs truly die.</p>`, 'founding');
    this.modalData = { cb, faction: 'witch', look: 0 };
    document.body.classList.remove('hunter');
  }

  /**
   * The House Well: seven buckets on a rope. Those already drawn on this run
   * are ticked, today's glows, and the rest show what they hold.
   * @param {{r:boolean, s:number, d:number, sl:number, in:number}|undefined} w
   */
  well(w) {
    if (!w) return;
    const label = (b) => b.keep ? 'A keepsake' : b.renown ? `${b.renown} renown` : b.draughts ? `${b.draughts} draughts` : [b.gold ? `${b.gold} gold` : '', ...Object.entries(b.res || {}).map(([k, n]) => `${n} ${RESOURCES[k]?.name.toLowerCase() || k}`)].filter(Boolean).join(', ');
    const icon = (b) => b.keep ? 'house' : b.renown ? 'crown' : b.draughts ? 'tr-healing-draught' : b.gold ? 'mat-gold' : RESOURCES[Object.keys(b.res || {})[0]]?.icon || 'well';
    const cells = BUCKETS.map((b, i) => {
      const cls = i < w.s ? 'got' : i === w.s ? (w.r ? 'now' : 'next') : '';
      return `<div class="bk ${cls}${i === 6 ? ' big' : ''}"><i>${i + 1}</i><svg><use href="#i-${i < w.s ? 'check' : icon(b)}"/></svg><small>${esc(label(b))}</small></div>`;
    }).join('');
    const say = w.r
      ? (w.sl ? `The rope slipped back ${w.sl} while you were away. Today's bucket is number ${w.s + 1}.` : w.d ? `Today's bucket is number ${w.s + 1}.` : 'Draw once a day. Each day in a row brings up a better bucket, and the seventh brings a keepsake for the home.')
      : `You drew today. It fills again in ${fmtLong(w.in / 1000)}.`;
    this.modal(`<h2>The House Well</h2><p>${esc(say)}</p>
      <div class="bks">${cells}</div>
      <p class="note">What it brings goes to the House stash, so it outlives this heir. A missed day slips the rope back one bucket, not to the start.</p>
      <div class="row-btns"><button class="btn ghost" data-m="close">${w.r ? 'Later' : 'Close'}</button>${w.r ? '<button class="btn" data-m="draw" style="flex:1">Draw the bucket</button>' : ''}</div>`, 'well');
  }

  boons(offer) {
    if (!offer) return;
    this.modal(`<h2>Choose a boon</h2><p>It lasts as long as this heir does.</p>
      <div class="boons">${offer.map((k) => `<button class="boon" data-m="boon" data-k="${k}">${BOONS[k].icon ? icon(BOONS[k].icon) : ''}<b>${esc(BOONS[k].name)}</b><span>${esc(BOONS[k].desc)}</span>${BOONS[k].fac ? `<i>${FACTION_INFO[BOONS[k].fac].single} only</i>` : ''}</button>`).join('')}</div>
      <div class="row-btns" style="margin-top:10px"><button class="btn ghost" data-m="close">Later</button></div>`, 'boon');
  }

  death(rec, next) {
    sfx('death');
    this.modal(`<h2>${esc(rec.heir)} has fallen</h2>
      <p>${esc(ZONES[rec.zone ?? 2].name)} · level ${rec.peak} · +${rec.renown ?? 0} renown to House ${esc(rec.house)}</p>
      <div class="epi ${rec.faction} slain"><h4>${esc(rec.heir)}</h4><p>${esc(rec.epitaph)}</p></div>
      <p class="note">Their name is carved in the memorial. The House, its home and its stash endure.</p>
      <div class="row-btns"><button class="btn ghost" data-m="card">Share their card</button><button class="btn" data-m="raise" style="flex:1">Raise ${esc(next)}</button></div>`, 'death');
    this.cardRec = rec;
  }

  seasonEnd(sum, rec, next) {
    const win = sum.winner ? `The ${FACTION_INFO[sum.winner].name} carry the valley` : 'The valley is split';
    this.modal(`<h2>Season ${sum.n} ends</h2><p class="lead">${win}, ${sum.score.witch} to ${sum.score.hunter}.</p>
      <div class="epi ${rec.faction} retired"><h4>${esc(rec.heir)}</h4><p>${esc(rec.epitaph)}</p></div>
      <div class="sec">Honors</div>
      ${sum.honors.filter((h) => h.heir).slice(0, 6).map((h) => `<div class="honor">${icon('crown')}<div><h4>${esc(h.name)}</h4><p><b>${esc(h.heir)}</b> of House ${esc(h.house)} · ${esc(h.value)}</p></div></div>`).join('')}
      <div class="row-btns" style="margin-top:10px"><button class="btn ghost" data-m="card">Share card</button><button class="btn" data-m="close" style="flex:1">Begin anew as ${esc(next)}</button></div>`, 'season');
    this.cardRec = rec;
  }

  /** The pause menu: Resume and Exit, with tab blades for game, login and options. */
  settings(tab = this.pauseTab || 'game') {
    this.pauseTab = tab;
    const s = this.app.settings, local = this.app.transport?.mode === 'local';
    if (this.modalOpen !== 'pause') this.app.setPaused(true);
    const seg = (k, opts) => `<div class="seg">${opts.map(([v, n]) => `<button class="${String(s[k]) === String(v) ? 'on' : ''}" data-m="set" data-k="${k}" data-v="${v}">${n}</button>`).join('')}</div>`;
    const row = (label, hint, ctl) => `<div class="toggle"><span>${label}${hint ? `<small>${hint}</small>` : ''}</span>${ctl}</div>`;
    const mutedRows = () => {
      const muted = this.app.chat?.mutes.list() || [];
      if (!muted.length) return row('Muted in chat', 'Tap a name in the open chat to mute', '<span class="note">None</span>');
      return `<div class="sec">Muted in chat</div>` + muted.map((h) => row(`House ${esc(h)}`, '', `<button class="btn ghost" data-m="unmute" data-k="${esc(h)}">Unmute</button>`)).join('');
    };
    const onOff = (k) => seg(k, [[true, 'On'], [false, 'Off']]);
    let body = '';
    if (tab === 'game') {
      body = `<div class="pause-acts">
          <button class="btn ghost" data-m="map">${icon('map')}Valley map</button>
          <button class="btn ghost" data-m="install">${icon('hud-full')}Full screen</button>
          ${local ? `<button class="btn ghost" data-m="export">${icon('hud-bag')}Download save</button><button class="btn ghost" data-m="import">${icon('hud-ledger')}Load a save…</button>` : ''}
        </div>
        <p class="note">${local ? 'Offline valley: the world waits while this menu is open.' : 'Shard server: the valley keeps moving while this menu is open. Find somewhere safe.'}</p>`;
    } else if (tab === 'login') {
      // who lives in each slot: this browser's saves offline, the shard's on a server
      const shard = this.cache.slots;
      if (!local && (!this.cache.slotsAt || performance.now() - this.cache.slotsAt > 5000)) {
        this.cache.slotsAt = performance.now();
        this.app.query('slots').then((r) => {
          if (!Array.isArray(r?.list) || JSON.stringify(r.list) === JSON.stringify(this.cache.slots)) return;
          this.cache.slots = r.list;
          // redraw only if the Login tab is still the one showing
          if (this.modalOpen === 'pause' && this.pauseTab === 'login') this.settings('login');
        }).catch(() => {});
      }
      const slots = Array.from({ length: SLOTS }, (_, i) => i + 1).map((n) => {
        const info = local ? LocalTransport.info(slotName(this.app.playerName, n))?.slot : shard?.find((x) => x.n === n);
        return slotCard(n, info, { current: n === this.app.slot, loading: !local && !shard, local });
      }).join('');
      body = `${row(`Player <b>${esc(this.app.playerName)}</b>`, local ? 'Saved in this browser' : 'Your name and password work on any device', `<button class="btn ghost" data-m="switch">${local ? 'Switch player' : 'Sign out'}</button>`)}
        ${local ? '' : row('Password', 'Changing it signs out your other devices', '<button class="btn ghost" data-m="chpass">Change</button>')}
        <div class="sec">Characters</div><div class="slots">${slots}</div>
        <div class="row-btns"><button class="btn ghost" data-m="reset1">Start this slot over…</button></div>`;
    } else {
      const flicks = this.app.flickMenu?.() || [];
      body = row('Thumb', 'Mirror controls for your hand', seg('hand', [['left', 'Left'], ['right', 'Right']]))
        + row('Thumb flick', 'Swipe the world and let go. Any ability works, even one on your bar', '')
        + `<div class="seg wrap">${flicks.map((f) => `<button class="${f.on ? 'on' : ''}" data-m="flick" data-k="${esc(f.key)}">${esc(f.name)}${f.bar ? ' <small>bar</small>' : ''}</button>`).join('')}</div>`
        + row('Keyboard', 'Game pad stays under chat', seg('kbd', [['game', 'Game'], ['system', 'System']]))
        + row('Tap to walk', 'A tap on the ground walks you there. Dragging always walks', seg('tapWalk', TAP_WALK_CHOICES))
        + row('Autobattle', 'Engage monsters, answer attackers', onOff('auto'))
        + row('Frame rate', '30 saves battery', seg('fps', [[30, '30'], [60, '60']]))
        + row('Sharpness', 'Auto drops it when slow', seg('res', [['auto', 'Auto'], [0.75, 'Low'], [1, 'High']]))
        + row('Camera', '', seg('zoom', [[0.8, 'Near'], [1, 'Mid'], [1.25, 'Far']]))
        + row('Shadows', '', onOff('shadows'))
        + row('Scenery variety', 'How much bushes, ferns, small toadstools and crystals vary in size. The giant trees are part of the world and always stand', `<span class="range"><input type="range" id="o-scenery" min="0" max="200" step="10" value="${Math.round((s.scenery ?? 1) * 100)}" aria-label="Scenery variety"><b id="o-scenery-v">${Math.round((s.scenery ?? 1) * 100)}%</b></span>`)
        + row('See-through trees', 'Tall scenery in front of you fades away', onOff('seeThru'))
        + row('Effects', 'Rich adds glow, soft contact shade, mist and colour. Full is the look before it', seg('fx', [['rich', 'Rich'], ['full', 'Full'], ['lite', 'Lite']]))
        + row('Wind', '', onOff('wind'))
        + row('Names', '', onOff('names'))
        + row('Chat', '', onOff('chat'))
        + mutedRows()
        + row('Sound', '', onOff('sound'))
        + row('Music', 'Soft plucked phrases over the ambience', onOff('music'))
        + row('Frame meter', 'Frame rate and slow frames in the corner, for playtests', onOff('meter'));
    }
    const blade = (k, n) => `<button class="${k === tab ? 'on' : ''}" data-m="ptab" data-k="${k}">${n}</button>`;
    this.modal(`<nav class="blades">${blade('game', 'Game')}${blade('login', 'Login')}${blade('options', 'Options')}</nav>
      <h2>${local ? 'Paused' : 'Menu'}</h2>
      <button class="btn resume" data-m="close">Resume</button>
      <div class="pane">${body}</div>
      <button class="btn ghost exit" data-m="exit">Exit</button>`, 'pause');
    // the scenery slider shows its value as it moves and rebuilds the world when let go
    const rg = /** @type {HTMLInputElement|null} */ (document.getElementById('o-scenery'));
    if (rg) {
      rg.addEventListener('input', () => { const v = $('o-scenery-v'); if (v) v.textContent = rg.value + '%'; });
      rg.addEventListener('change', () => this.app.setSetting('scenery', +rg.value / 100));
    }
  }

  installHelp() {
    const ios = /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
    this.modal(`<h2>Play full screen</h2>
      ${ios ? '<p class="lead">On iPhone, Safari only hides its bars for installed web apps.</p><p>Tap the Share button, choose <b>Add to Home Screen</b>, then open Something Wicked from your home screen.</p>' : '<p class="lead">Use the full screen button in the top right corner.</p><p>To install it like an app, open the browser menu and choose <b>Install app</b> or <b>Add to Home screen</b>.</p>'}
      <p class="note">Installed, it opens with no browser chrome, locked to portrait.</p>
      <div class="row-btns"><button class="btn" data-m="close" style="flex:1">Got it</button></div>`, 'install');
  }

  /**
   * Today's events and their rankings, opened from the unrolled standing
   * banner the way the map opens from its own. One board at a time, picked by
   * the tabs; each row is a first name and a portrait, never an account.
   * @param {number} [pick] which event's board @param {boolean} [same] keep the answer already read
   */
  async daily(pick, same = false) {
    let d = same ? this.modalData?.daily : null;
    if (!d) {
      if (this.modalOpen !== 'daily') this.modal('<h2>Today\u2019s events</h2><p class="note">Reading the boards…</p>', 'daily');
      d = await this.app.query('daily');
      if (this.modalOpen !== 'daily') return;
      if (!d || !Array.isArray(d.evs)) { this.modal('<h2>Today\u2019s events</h2><p class="note">The boards did not answer. Try again in a moment.</p><div class="row-btns"><button class="btn" data-m="close" style="flex:1">Close</button></div>', 'daily'); this.modalOpen = 'daily'; return; }
    }
    // open on the event you place best in, else the first
    if (pick == null || !d.evs[pick]) {
      const mine = d.evs.map((e, i) => [i, e.me ? e.me.p : 1e9]).sort((a, b) => a[1] - b[1]);
      pick = mine[0] && mine[0][1] < 1e9 ? mine[0][0] : 0;
    }
    const ev = d.evs[pick];
    const row = (r) => `<li class="dy-row${r.you ? ' you' : ''}${r.p <= 3 ? ' m' + r.p : ''}"><span class="pl">${r.p}</span><span class="pt">${portraitSVG(r.f, r.lk)}</span><span class="nm">${esc(r.n)}${r.you ? ' <small>you</small>' : ''}${ribbonChip(r.t)}</span><b>${r.s}</b></li>`;
    const tabs = d.evs.map((e, i) => `<button class="dy-tab${i === pick ? ' on' : ''}" data-m="dyev" data-i="${i}" aria-pressed="${i === pick}"><svg><use href="#i-${DAILY_ICON[e.cat] || 'star'}"/></svg><span>${esc(e.name)}</span><small>${e.me ? ordinal(e.me.p) : '—'}</small></button>`).join('');
    const top = ev.top.map((r) => row(ev.me && r.p === ev.me.p ? { ...r, you: true } : r)).join('');
    const mine = ev.me && ev.me.p > ev.top.length ? `<li class="dy-gap">…</li>${row(ev.me)}` : '';
    const board = ev.top.length
      ? `<ol class="dy-board">${top}${mine}</ol>`
      : '<p class="note dy-empty">No one has scored yet today. The first to try takes the top.</p>';
    const you = ev.me ? `You are <b>${ordinal(ev.me.p)}</b> of ${ev.of} with ${ev.me.s} ${esc(ev.unit)}.` : 'You are not on this board yet.';
    const prev = d.prev && Array.isArray(d.prev.evs) && d.prev.evs.some((e) => e.top?.length)
      ? `<div class="sec">Yesterday\u2019s winners</div><ul class="dy-prev">${d.prev.evs.filter((e) => e.top?.length).map((e) => `<li><span class="pt">${portraitSVG(e.top[0].f, e.top[0].lk)}</span><span><b>${esc(e.top[0].n)}</b> won ${esc(e.name)}</span><small>${e.top[0].s}</small></li>`).join('')}</ul>`
      : '';
    const ribs = ribbonWords(d.mine);
    const mineLine = ribs
      ? `<p class="dy-ribs">${ribbonChip(d.mine)}<span>Your ribbons: ${ribs}.</span></p>`
      : '<p class="dy-ribs none">Finish a day in the top three of any event to win a ribbon for your House.</p>';
    this.modal(`<h2>Today\u2019s events</h2><p class="note">New events in <b>${fmtLong((d.in || 0) / 1000)}</b>, at midnight.</p>
      ${mineLine}
      <div class="dy-tabs" role="tablist">${tabs}</div>
      <div class="dy-head"><h3>${esc(ev.name)}</h3><p>${esc(ev.blurb)}</p><p class="dy-you">${you}</p></div>
      ${board}${prev}
      <div class="row-btns" style="margin-top:12px"><button class="btn" data-m="close" style="flex:1">Close</button></div>`, 'daily');
    this.modalData = { daily: d };
  }

  async map() {
    this.app.tut?.note('map');
    const me = this.snap.me, inv = this.inv;
    const w = this.app.world;
    const known = new Set(inv?.ways || []);
    const atWay = me.way >= 0 && !me.dead;
    const ways = w.ways.filter((x) => x.faction === this.app.faction && known.has(x.id) && x.id !== me.way);
    const travel = atWay
      ? (ways.length ? `<div class="sec">Travel from ${esc(w.ways[me.way].name)}</div><div class="ways">${ways.map((x) => `<button class="btn ghost" data-m="travel" data-id="${x.id}">${esc(x.name)}</button>`).join('')}</div>` : '<p class="note">Find more waystones out in your country to travel between them.</p>')
      : `<p class="note">Waystones known: ${known.size}. Stand at one (or your hearth) to travel between them.</p>`;
    // what is open right now, and what it is near: tap one to see where
    const now = this.snap.time, sc = this.app.scene;
    const open = [...(sc?.delves || [])].map((d) => ({ ...d, near: this.nearPlace(d.x, d.z) })).sort((a, b) => Math.hypot(a.x - me.x, a.z - me.z) - Math.hypot(b.x - me.x, b.z - me.z));
    const opens = open.length ? `<div class="opens" aria-label="Open delves">${open.map((d) => `<button data-m="mapgo" data-k="delve:${d.id}" data-x="${d.x}" data-z="${d.z}">${esc(d.name)} · ${d.lvl}<small>${esc(d.near)} · ${fmtLong(Math.max(0, d.closes - now))} left</small></button>`).join('')}</div>` : '';
    this.modal(`<h2>The valley</h2>
      <div class="mapfull"><canvas id="mapc" aria-label="Map of the valley. Pinch or scroll to look closer, drag to move"></canvas>
        <div class="zoom"><button data-m="mapin" aria-label="Look closer">+</button><button data-m="mapout" aria-label="Look from further off">−</button></div><div class="zoom me"><button data-m="mapme" aria-label="Centre on me">${icon('map')}</button></div></div>
      ${opens}${travel}
      <details class="mapkey"><summary>What the marks mean</summary><p>Pinch or scroll to look closer, drag to move. Names appear as you go in; tap a mark for its name. Your side is at the bottom, as your camera sees it. White: you, with a wedge for where you look. Gold diamonds: your errands. Blue diamonds: waystones. Triangles: open delves. Rings: lairs, with their level. Squares: camps. ? marks places you have not found yet.</p></details>
      <div class="row-btns" style="margin-top:10px"><button class="btn" data-m="close" style="flex:1">Close</button></div>`, 'map');
    const c = /** @type {HTMLCanvasElement|null} */ ($('mapc'));
    if (!c) return;
    /** @type {any} */ let extra = null;
    /** @type {any[]} */ let hits = [];
    let queued = false;
    const v = (this.mapView = { zoom: 1, x: 0, y: 0, pick: '', draw: () => {} });
    const flip = this.app.faction === 'hunter' ? -1 : 1;
    const paint = () => { queued = false; if (c.isConnected) hits = this.app.hud.drawMap(c, this.snap, extra, this.inv, v); };
    /** keep the valley under the frame, and repaint at most once a frame */
    v.draw = () => {
      v.zoom = Math.max(1, Math.min(MAP_ZOOM, v.zoom));
      // as far as the valley's edge, and no further
      const k = v.zoom * mapScale(c.clientWidth, c.clientHeight);
      const mx = Math.max(0, VALLEY.mapX - (c.clientWidth / 2 - 20) / k), mz = Math.max(0, VALLEY.half - (c.clientHeight / 2 - 20) / k);
      v.x = Math.max(-mx, Math.min(mx, v.x)); v.y = Math.max(-mz, Math.min(mz, v.y));
      if (!queued) { queued = true; requestAnimationFrame(paint); }
    };
    /** zoom by f, holding the ground under (px, py) still */
    const zoomAt = (f, px, py) => {
      const k0 = v.zoom * mapScale(c.clientWidth, c.clientHeight), z1 = Math.max(1, Math.min(MAP_ZOOM, v.zoom * f)), k1 = k0 * (z1 / v.zoom);
      const ox = px - c.clientWidth / 2, oy = py - c.clientHeight / 2;
      v.x -= ox * flip * (1 / k0 - 1 / k1); v.y -= oy * flip * (1 / k0 - 1 / k1);
      v.zoom = z1; v.draw();
    };
    v.by = (f) => zoomAt(f, c.clientWidth / 2, c.clientHeight / 2);
    v.draw();
    const fingers = new Map();
    let moved = 0;
    const at = (e) => { const r = c.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
    c.onpointerdown = (e) => { if (!fingers.size) moved = 0; fingers.set(e.pointerId, at(e)); try { c.setPointerCapture(e.pointerId); } catch { /* gone already */ } };
    c.onpointermove = (e) => {
      const was = fingers.get(e.pointerId);
      if (!was) return;
      const p = at(e), k = v.zoom * mapScale(c.clientWidth, c.clientHeight);
      const other = [...fingers].find(([id]) => id !== e.pointerId)?.[1];
      moved += Math.hypot(p[0] - was[0], p[1] - was[1]);
      fingers.set(e.pointerId, p);
      if (moved < 6) return;
      // one finger drags; two drag by their middle and zoom by their spread
      const n = other ? 2 : 1;
      v.x += ((p[0] - was[0]) / n) * flip / k; v.y += ((p[1] - was[1]) / n) * flip / k;
      if (other) zoomAt(Math.hypot(p[0] - other[0], p[1] - other[1]) / Math.max(8, Math.hypot(was[0] - other[0], was[1] - other[1])), (p[0] + other[0]) / 2, (p[1] + other[1]) / 2);
      else v.draw();
    };
    c.onpointercancel = (e) => { fingers.delete(e.pointerId); moved = 99; };
    c.onpointerup = (e) => {
      if (!fingers.delete(e.pointerId) || fingers.size || moved >= 6) return;
      const [x, y] = at(e);
      // the nearest mark under the finger: a waystone travels if you stand at one, anything else gives its name
      const h = hits.map((t) => ({ t, d: Math.hypot(t.x - x, t.y - y) })).filter((o) => o.d < 20).sort((a, b) => a.d - b.d)[0]?.t;
      if (h && atWay && h.kind === 'way' && h.id !== me.way) { this.closeModal(); this.app.cmd({ c: 'travel', id: h.id }); return; }
      v.pick = h ? `${h.kind}:${h.id}` : '';
      v.draw();
    };
    c.addEventListener('wheel', (e) => { e.preventDefault(); const [x, y] = at(e); zoomAt(Math.exp(-e.deltaY * (e.deltaMode ? 0.05 : 0.0016)), x, y); }, { passive: false });
    extra = await this.app.query('map');
    v.draw();
  }

  /** Where (x, z) is in words: near the closest place this House has found, or the region it is in. */
  nearPlace(x, z) {
    const w = this.app.world, seen = new Set(this.inv?.ledger?.seen || []), known = new Set(this.inv?.ways || []);
    const spots = [...w.landmarks.filter((l) => seen.has(l.id)), ...w.ways.filter((l) => known.has(l.id)), ...w.camps.filter((l) => l.name), ...w.lairs];
    let best = '', bd = 60;
    for (const s of spots) { const d = Math.hypot(s.x - x, s.z - z); if (d < bd) { bd = d; best = s.name; } }
    const r = regionAt(x, z)?.name || '';
    return best ? `near ${best}${r && !best.includes(r) ? `, ${r}` : ''}` : `in ${r || 'the valley'}`;
  }

  /** Small menu after tapping a player. */
  ctxMenu(v, meta, sx, sy) {
    const el = $('ctx');
    const ally = v.extra === this.app.faction;
    const muted = !!meta?.h && !!this.app.chat?.mutes.has(meta.h);
    el.innerHTML = `<h5>${esc(meta?.n || '?')}</h5><small>House ${esc(meta?.h || '?')} · level ${v.level} · ${ally ? 'kin' : 'enemy'}</small>
      ${ally ? `<button data-c="invite">Invite to party</button>` : `<button data-c="attack">Attack</button>`}
      ${meta?.h ? `<button data-c="${muted ? 'unmute' : 'mute'}">${muted ? 'Unmute their chat' : 'Mute their chat'}</button>` : ''}
      <button data-c="close">Close</button>`;
    el.hidden = false;
    const w = 200, h = 200;
    el.style.left = Math.max(8, Math.min(window.innerWidth - w - 8, sx - w / 2)) + 'px';
    el.style.top = Math.max(60, Math.min(window.innerHeight - h - 140, sy - h - 20)) + 'px';
    el.onclick = (e) => {
      const b = /** @type {HTMLElement|null} */ (/** @type {HTMLElement} */ (e.target).closest('button'));
      if (!b) return;
      const c = b.dataset.c;
      if (c === 'invite') this.app.cmd({ c: 'invite', id: v.id });
      if (c === 'attack') this.app.send({ t: 'in', tgt: v.id, act: 1 });
      if (c === 'mute' && meta?.h) this.app.chat?.mute(meta.h);
      if (c === 'unmute' && meta?.h) this.app.chat?.unmute(meta.h);
      el.hidden = true;
    };
  }

  abilityHelp() {
    return ABILITIES[this.app.faction].map((a) => `${a.name}: ${a.desc}`).join('\n');
  }
}

/** The valley's year, said in full for the season sheet. */
function yearNote(cal, cm) {
  const [year, k, day, days, freeze, left, next] = cal;
  const cap = (w) => w.charAt(0).toUpperCase() + w.slice(1);
  const part = days > 1 ? `day ${day} of ${days} of ${k}` : `${k}, its only day`;
  const kind = freeze ? 'a long freeze year (a short spring and autumn, three days of winter)' : 'a plain year';
  return `Year ${year} of the valley, ${kind}: ${part}. ${cap(next)} comes in ${fmtLong(left)}. A year is one real week.${cm ? " Each season of it is one Season." : ""}`;
}
