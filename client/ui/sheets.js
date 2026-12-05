// @ts-check
// Bottom tabs open half-height sheets with sub-tabs, so the world stays
// visible behind them and every control stays in thumb reach.
import { ITEMS, QUALITY, RESOURCES, RECIPES, recipeAllowed, DECOR, HOME_TIERS, TIER_CAP, gearStats, salvageValue, warmthBonus, itemName } from '../../shared/data/items.js';
import { LAIR_KINDS } from '../../shared/data/lairs.js';
import { MONSTERS } from '../../shared/data/monsters.js';
import { shareCard } from './card.js';
import { BOONS, PERKS, ABILITIES } from '../../shared/data/progression.js';
import { FACTION_INFO, ZONES, enemyOf } from '../../shared/constants.js';
import { epitaph, monsterKills } from '../../shared/sim/lineage.js';
import { houseFootprint } from '../../shared/sim/economy.js';
import { GIVEN, HOUSES } from '../../shared/data/names.js';
import { esc, fmtTime } from './hud.js';
import { sfx } from '../audio.js';

const $ = (id) => /** @type {HTMLElement} */ (document.getElementById(id));
const icon = (name) => `<svg><use href="#i-${name}"/></svg>`;
const TITLES = { bag: 'Bag', craft: 'Craft', house: 'House', quests: 'Errands', party: 'Party', ledger: 'Ledger' };
const SUBS = {
  bag: [['carried', 'Carried'], ['stash', 'Stash']],
  craft: [['gear', 'Gear'], ['brew', 'Brews'], ['decor', 'Decor']],
  house: [['home', 'Home'], ['bloodline', 'Bloodline'], ['lineage', 'Lineage']],
  quests: [['active', 'Carried'], ['board', 'Board'], ['atlas', 'Atlas']],
  party: [['party', 'Party']],
  ledger: [['heir', 'This heir'], ['memorial', 'Memorial'], ['honors', 'Honors'], ['season', 'Season']],
};

function costHtml(cost, have) {
  return Object.entries(cost || {}).map(([k, n]) => {
    const h = have(k);
    const name = k === 'gold' ? 'gold' : RESOURCES[k]?.name.toLowerCase() || k;
    return `<span class="${h < n ? 'lack' : ''}">${n} ${esc(name)} <small>(${h})</small></span>`;
  }).join('');
}

function itemLine(it) {
  const d = ITEMS[it.k];
  const s = gearStats(it);
  const parts = [];
  if (s.pow) parts.push(`+${s.pow.toFixed(1)} power`);
  if (s.arm) parts.push(`+${s.arm.toFixed(1)} armor`);
  if (s.hp) parts.push(`+${s.hp} health`);
  if (s.crit) parts.push(`+${Math.round(s.crit * 100)}% crit`);
  if (d.kind) parts.push(d.kind === 'melee' ? 'melee' : 'ranged');
  return parts.join(' · ');
}

export class Sheets {
  constructor(app) {
    this.app = app;
    this.tab = null;
    this.sub = { bag: 'carried', craft: 'gear', house: 'home', quests: 'active', party: 'party', ledger: 'heir' };
    this.sel = null;
    this.decorPick = null;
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
      this.sel = null;
      this.render(true);
    });
    $('sheet-body').addEventListener('click', (e) => this.onClick(e));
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
  }

  // ── Bag ──
  bag(sub) {
    const inv = this.inv, me = this.snap.me;
    const home = me.rel === 0 || me.camp;
    if (sub === 'stash') {
      const s = inv.stash;
      const decor = Object.entries(s.decor || {}).filter(([, n]) => n > 0);
      return `<p class="note">${home ? 'Your stash is safe. Equip straight from it while you are home.' : 'The stash stays at home. Everything you carry beyond the Haven is at risk.'}</p>
        <div class="res"><div>${icon('coin')}Gold<b>${s.gold}</b></div>${Object.entries(s.res).filter(([, n]) => n > 0).map(([k, n]) => `<div>${icon(RESOURCES[k].icon)}${RESOURCES[k].name}<b>${n}</b></div>`).join('')}</div>
        <div class="sec">Gear in the stash (${s.items.length})</div>
        ${s.items.length ? `<div class="grid">${s.items.map((it) => this.slotHtml(it, 'stash')).join('')}</div>` : '<p class="note">Nothing stored yet. Crafted gear lands here.</p>'}
        ${this.detailHtml(home)}
        ${decor.length ? `<div class="sec">Decor waiting to be placed</div><div class="chips">${decor.map(([k, n]) => `<span class="chip">${esc(DECOR[k].name)} ×${n}</span>`).join('')}</div>` : ''}`;
    }
    const st = inv.stats;
    const eq = inv.equip;
    const slots = ['weapon', 'armor', 'trinket'].map((sl) => {
      const it = eq[sl];
      if (!it) return `<div class="slot empty">${icon(sl === 'trinket' ? 'ring' : sl === 'armor' ? 'robe' : 'wand')}<span>No ${sl}</span></div>`;
      return this.slotHtml(it, 'equip');
    }).join('');
    const res = Object.entries(inv.bag.res).filter(([, n]) => n > 0);
    const boons = Object.entries(inv.boons).filter(([, n]) => n > 0);
    return `<div class="equip">${slots}</div>
      <div class="stats">
        <div class="stat"><b>${st.power}</b>Power</div><div class="stat"><b>${st.armor}</b>Armor</div><div class="stat"><b>${Math.round(st.crit * 100)}%</b>Crit</div>
        <div class="stat"><b>${st.aps}/s</b>${st.kind === 'melee' ? 'Swings' : 'Shots'}</div><div class="stat"><b>${st.range}</b>Reach</div><div class="stat"><b>${me.dr}</b>Draughts</div>
      </div>
      ${this.detailHtml(true)}
      <div class="sec">Carried · ${inv.bag.items.length} gear · ${inv.bag.gold} gold</div>
      ${inv.bag.items.length ? `<div class="grid">${inv.bag.items.map((it) => this.slotHtml(it, 'bag')).join('')}</div>` : '<p class="note">Loot from kills lands here. Walk into your Haven to bank it.</p>'}
      ${res.length ? `<div class="res" style="margin-top:8px">${res.map(([k, n]) => `<div>${icon(RESOURCES[k].icon)}${RESOURCES[k].name}<b>${n}</b></div>`).join('')}</div>` : ''}
      <div class="sec">Boons of this heir</div>
      ${boons.length ? `<div class="chips">${boons.map(([k, n]) => `<span class="chip" title="${esc(BOONS[k].desc)}">${esc(BOONS[k].name)}${n > 1 ? ' ×' + n : ''}</span>`).join('')}</div>` : '<p class="note">Each level offers a choice of three boons. They die with the heir.</p>'}`;
  }

  slotHtml(it, where) {
    const d = ITEMS[it.k];
    const q = QUALITY[it.q];
    const sel = this.sel && this.sel.u === it.u ? ' sel' : '';
    return `<button class="slot${sel}" data-act="sel" data-u="${it.u}" data-w="${where}" style="--q:${q.color}">${icon(d.icon)}<span>${esc(itemName(it))}</span><span class="il">${it.il}</span>${it.hl ? '<span class="n" title="Heirloom">H</span>' : ''}</button>`;
  }

  detailHtml(canEquip) {
    const s = this.sel;
    if (!s) return '';
    const inv = this.inv;
    const all = [...inv.bag.items.map((it) => [it, 'bag']), ...inv.stash.items.map((it) => [it, 'stash']), ...Object.values(inv.equip).filter(Boolean).map((it) => [it, 'equip'])];
    const found = all.find(([it]) => it.u === s.u);
    if (!found) return '';
    const [it, where] = found;
    const d = ITEMS[it.k];
    const q = QUALITY[it.q];
    const wrongFac = d.fac && d.fac !== this.app.faction;
    const atHome = this.snap.me.rel === 0 || this.snap.me.camp;
    const can = canEquip && where !== 'equip' && !wrongFac && (where === 'bag' || atHome);
    const carriers = (it.hh || []).map((h) => `${esc(h.n)} (${h.f === 'slain' ? 'fell' : 'retired'} at ${h.l})`);
    return `<div class="detail" style="--q:${q.color}"><h3>${it.hn ? esc(it.hn) : `${q.name} ${esc(d.name)}`}</h3>
      <p>${it.hn ? `${q.name} ${esc(d.name)} · ` : ''}Item level ${it.il} · ${d.slot}${it.hl ? ` · heirloom, carried by ${it.hl + 1} heirs` : ''}<br>${itemLine(it)}</p>
      ${carriers.length ? `<p class="note">Carried before you by ${carriers.join(', ')}.</p>` : ''}
      <div class="row-btns">
        ${where === 'equip' ? (d.slot !== 'weapon' ? `<button class="btn ghost" data-act="unequip" data-slot="${d.slot}">Take off</button>` : '<span class="note">Your weapon stays in hand.</span>') : `<button class="btn" data-act="equip" data-u="${it.u}" ${can ? '' : 'disabled'}>Equip</button>`}
        ${where !== 'equip' ? `<button class="btn ghost" data-act="salvage" data-u="${it.u}" ${where === 'stash' && !atHome ? 'disabled' : ''}>Salvage for ${salvageValue(it)} gold</button>` : ''}
      </div></div>`;
  }

  // ── Craft ──
  craft(sub) {
    const me = this.snap.me, inv = this.inv;
    const home = me.rel === 0 || me.camp;
    const list = RECIPES.filter((r) => r.cat === sub && recipeAllowed(r, this.app.faction));
    const lvl = me.l;
    const rows = list.map((r) => {
      const ok = Object.entries(r.cost).every(([k, n]) => this.have(k) >= n);
      let name = r.name, desc = '', ic = 'flask';
      if (r.out.item) {
        const d = ITEMS[r.out.item];
        name = d.name;
        ic = d.icon;
        desc = `Tier ${d.tier} · crafts at item level ${Math.min(lvl, TIER_CAP[d.tier])}`;
      } else if (r.out.decor) {
        const d = DECOR[r.out.decor];
        ic = 'house';
        desc = `Comfort +${d.comfort}`;
      } else desc = 'Heals 42% over 4 seconds';
      return `<div class="item">${icon(ic)}<div><h4>${esc(name)}</h4><p>${desc}</p><div class="cost">${costHtml(r.cost, (k) => this.have(k))}</div></div>
        <button class="btn" data-act="craft" data-id="${r.id}" ${ok && home ? '' : 'disabled'}>Craft</button></div>`;
    }).join('');
    void inv;
    return `${home ? `<p class="note">${me.camp ? 'At the camp bench.' : 'At the workbench.'} Gear goes to your stash; brews go in your bag.</p>` : '<p class="note">Crafting happens in your Haven or at your hinterland camp. Recall home, or walk back.</p>'}<div class="list">${rows}</div>`;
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
        <div class="list" style="margin-top:10px">${rows}</div>`;
    }
    if (sub === 'lineage') {
      const L = inv.ledger;
      const cur = `<div class="epi ${h.faction}"><h4>${esc(inv.name)}<small>living · level ${me.l}</small></h4><p>${esc(epitaph({ ...L, status: 'alive' }, this.snap.time))}</p></div>`;
      const past = [...h.heirs].reverse().map((r) => `<div class="epi ${h.faction} ${r.status}"><h4>${esc(r.heir)}<small>season ${r.season} · level ${r.level} · ${r.status === 'slain' ? 'slain' : 'retired'} · +${r.renown} renown</small></h4><p>${esc(r.epitaph)}</p></div>`).join('');
      return `<p class="note">The line of ${esc(h.given)}, House ${esc(h.name)}. Every heir is a chapter.</p>${cur}${past || '<p class="note">No heir has fallen yet. Long may it last.</p>'}`;
    }
    // home
    const tier = h.home.tier;
    const T = HOME_TIERS[tier], next = HOME_TIERS[tier + 1];
    const foot = houseFootprint(tier);
    const decorStash = Object.entries(inv.stash.decor || {}).filter(([, n]) => n > 0);
    if (this.decorPick && !(inv.stash.decor[this.decorPick] > 0)) this.decorPick = null;
    let cells = '';
    let labeled = false;
    for (let cz = 5; cz >= 0; cz--) {
      for (let cx = 0; cx < 6; cx++) {
        const key = cx + ',' + cz;
        const di = h.home.decor.findIndex((d) => d.cx === cx && d.cz === cz);
        if (foot.has(key)) { cells += `<div class="cell house">${labeled ? '' : T.name}</div>`; labeled = true; }
        else if (di >= 0) cells += `<button class="cell has" data-act="unplace" data-i="${di}">${esc(DECOR[h.home.decor[di].k].name)}</button>`;
        else cells += `<button class="cell" data-act="place" data-cx="${cx}" data-cz="${cz}"></button>`;
      }
    }
    cells += '<div class="cell road">the road</div>';
    const warm = Math.round(warmthBonus(h.comfort) * 100);
    return `<div class="kv"><div><b>${T.name}</b>${h.home.decor.length}/${T.slots} decor slots</div><div><b>+${warm}% XP</b>Hearth warmth from ${h.comfort} comfort</div></div>
      ${next ? `<div class="item" style="margin-top:8px">${icon('house')}<div><h4>Build a ${next.name}</h4><p>${next.slots} decor slots and a grander home in town</p><div class="cost">${costHtml(next.cost, (k) => this.have(k))}</div></div><button class="btn" data-act="upgrade" ${home && Object.entries(next.cost).every(([k, n]) => this.have(k) >= n) ? '' : 'disabled'}>Build</button></div>` : ''}
      <div class="sec">Decorate</div>
      ${home ? '' : '<p class="note">Decorating happens at home.</p>'}
      ${decorStash.length ? `<div class="chips">${decorStash.map(([k, n]) => `<button class="chip${this.decorPick === k ? ' on' : ''}" data-act="pick" data-k="${k}">${esc(DECOR[k].name)} ×${n}</button>`).join('')}</div><p class="note">${this.decorPick ? 'Tap an empty square to place it.' : 'Pick a piece, then tap a square.'} Tap a placed piece to put it back in the stash.</p>` : '<p class="note">Craft decor under Craft → Decor, then place it here. Comfort warms every future heir.</p>'}
      <div class="plot">${cells}</div>`;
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
      return `<div class="item quest">${icon('quest')}<div><h4>${esc(q.title)}</h4><p>${esc(q.desc)}${where}</p>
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
    const members = snap.party.map((m) => `<div class="item">${icon('party')}<div><h4>${esc(m.n)}</h4><p>Level ${m.l} · ${m.dead ? 'fallen' : `${m.hp}/${m.mh} health`}</p></div><span></span></div>`).join('');
    const inv = me.inv ? `<div class="item">${icon('party')}<div><h4>${esc(me.inv.n)} invites you</h4><p>Join their party?</p></div><div class="row-btns"><button class="btn" data-act="accept">Join</button><button class="btn ghost" data-act="decline">No</button></div></div>` : '';
    const list = (nearby || []).map((o) => `<div class="item">${icon('party')}<div><h4>${esc(o.n)}</h4><p>House ${esc(o.h)} · level ${o.l} · ${o.d}m away${o.same ? ' · in your party' : o.party ? ' · in a party' : ''}</p></div>
      <button class="btn" data-act="invite" data-id="${o.id}" ${o.same || o.party ? 'disabled' : ''}>Invite</button></div>`).join('');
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
        <div style="margin-top:10px">${recs.length ? recs.map((r) => `<div class="epi ${r.faction} ${r.status}"><h4>${esc(r.heir)}<small>House ${esc(r.house)} · lvl ${r.peak} · S${r.season}</small></h4><p>${esc(r.epitaph)}</p></div>`).join('') : '<p class="note">No names carved yet.</p>'}</div>`;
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
      <p class="note">Season ${se.n}: ${esc(se.name)} · ends in ${fmtTime(se.left)} · ${se.raid ? `Raid Night, ${fmtTime(se.rl)} left` : `next Raid Night in ${fmtTime(se.rl)}`}</p>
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
      case 'sel': this.sel = { u: +(/** @type {string} */ (b.dataset.u)), w: b.dataset.w }; this.render(false); break;
      case 'equip': await C({ c: 'equip', u: +(/** @type {string} */ (b.dataset.u)) }); this.sel = null; break;
      case 'unequip': await C({ c: 'unequip', slot: b.dataset.slot }); this.sel = null; break;
      case 'salvage': await C({ c: 'salvage', u: +(/** @type {string} */ (b.dataset.u)) }); this.sel = null; break;
      case 'craft': await C({ c: 'craft', id: b.dataset.id }); break;
      case 'upgrade': await C({ c: 'upgrade' }); break;
      case 'pick': this.decorPick = this.decorPick === b.dataset.k ? null : b.dataset.k; this.render(false); return;
      case 'place': if (this.decorPick) await C({ c: 'place', k: this.decorPick, cx: +(/** @type {string} */ (b.dataset.cx)), cz: +(/** @type {string} */ (b.dataset.cz)) }); break;
      case 'unplace': await C({ c: 'unplace', i: +(/** @type {string} */ (b.dataset.i)) }); break;
      case 'perk': await C({ c: 'perk', key: b.dataset.key }); break;
      case 'invite': await C({ c: 'invite', id: +(/** @type {string} */ (b.dataset.id)) }); this.cache.nearbyAt = 0; break;
      case 'accept': await C({ c: 'accept' }); break;
      case 'decline': await C({ c: 'decline' }); break;
      case 'leave': await C({ c: 'leave' }); break;
      case 'memf': this.memFilter = b.dataset.k || 'all'; break;
      case 'qtake': await C({ c: 'qtake', id: +(/** @type {string} */ (b.dataset.id)) }); break;
      case 'qdrop': await C({ c: 'qdrop', id: +(/** @type {string} */ (b.dataset.id)) }); break;
      case 'board': this.sub.quests = 'board'; this.render(true); return;
      case 'map': this.close(); this.map(); return;
    }
    this.renderAt = 0;
    this.render(false);
  }

  // ── modals ──
  modal(html, cls = '') {
    const m = $('modal');
    $('modal-card').className = 'card ' + cls;
    $('modal-card').innerHTML = html;
    m.hidden = false;
    this.modalOpen = cls || 'modal';
  }

  closeModal() {
    $('modal').hidden = true;
    this.modalOpen = null;
    this.modalData = null;
  }

  async onModalClick(e) {
    const t = /** @type {HTMLElement} */ (e.target);
    if (t.id === 'modal' && this.modalOpen !== 'founding' && this.modalOpen !== 'death') { this.closeModal(); return; }
    const b = /** @type {HTMLElement|null} */ (t.closest('[data-m]'));
    if (!b) return;
    const a = b.dataset.m;
    sfx('ui');
    switch (a) {
      case 'close': this.closeModal(); break;
      case 'boon': this.closeModal(); await this.app.cmd({ c: 'boon', key: b.dataset.k }); break;
      case 'raise': this.closeModal(); await this.app.cmd({ c: 'raise' }); break;
      case 'fac':
        document.querySelectorAll('.fac').forEach((x) => x.classList.toggle('on', x === b));
        if (!b.dataset.f) break;
        this.modalData.faction = b.dataset.f;
        document.body.classList.toggle('hunter', b.dataset.f === 'hunter');
        /** @type {HTMLInputElement} */ ($('f-given')).value = this.randomGiven(b.dataset.f);
        /** @type {HTMLInputElement} */ ($('f-house')).value = this.randomHouse(b.dataset.f);
        break;
      case 'found': {
        const given = /** @type {HTMLInputElement} */ ($('f-given')).value.trim().replace(/[^\p{L} '-]/gu, '').slice(0, 14) || 'Aric';
        const name = /** @type {HTMLInputElement} */ ($('f-house')).value.trim().replace(/[^\p{L} '-]/gu, '').slice(0, 16) || 'Vane';
        const cb = this.modalData.cb;
        const faction = this.modalData.faction;
        this.closeModal();
        cb({ given, name, faction });
        break;
      }
      case 'set': this.app.setSetting(b.dataset.k, b.dataset.v === 'true' ? true : b.dataset.v === 'false' ? false : isNaN(+(/** @type {string} */ (b.dataset.v))) ? b.dataset.v : +(/** @type {string} */ (b.dataset.v))); this.settings(); break;
      case 'install': this.installHelp(); break;
      case 'reset1': b.outerHTML = '<button class="btn warn" data-m="reset2">Yes, burn it all down</button>'; break;
      case 'reset2': this.app.resetHouse(); break;
      case 'map': this.map(); break;
      case 'card': if (this.cardRec) { b.textContent = 'Drawing…'; const r = await shareCard(this.cardRec); b.textContent = r === 'shared' ? 'Shared' : r === 'saved' ? 'Saved to your device' : 'Could not share'; } break;
      case 'travel': this.closeModal(); await this.app.cmd({ c: 'travel', id: +(/** @type {string} */ (b.dataset.id)) }); break;
    }
  }

  randomGiven(f) { return GIVEN[f][Math.floor(Math.random() * GIVEN[f].length)]; }
  randomHouse(f) { return HOUSES[f][Math.floor(Math.random() * HOUSES[f].length)]; }

  founding(cb) {
    this.modal(`<h2>Found your House</h2>
      <p class="lead">Each heir is one life. When one falls, the next of the line takes up the name: ${esc('Aric I, Aric II, Aric III…')}</p>
      <div class="facs">
        <button class="fac w on" data-m="fac" data-f="witch"><b>Witch</b><span>Manakind. Hexfire, bramble snares and wards. A home that grows stranger.</span></button>
        <button class="fac h" data-m="fac" data-f="hunter"><b>Hunter</b><span>The Helsings. Silver bolts, iron traps and tonics. A lodge of trophies.</span></button>
      </div>
      <label class="field">Given name, carried by every heir<input id="f-given" maxlength="14" autocomplete="off" value="${esc(this.randomGiven('witch'))}"></label>
      <label class="field">House name<input id="f-house" maxlength="16" autocomplete="off" value="${esc(this.randomHouse('witch'))}"></label>
      <div class="row-btns" style="margin-top:10px"><button class="btn" data-m="found" style="flex:1">Found the House</button></div>
      <p class="note">Your Haven is safe. Your Frontier costs you your bag. The Contested middle is where heirs truly die.</p>`, 'founding');
    this.modalData = { cb, faction: 'witch' };
    document.body.classList.remove('hunter');
  }

  boons(offer) {
    if (!offer) return;
    this.modal(`<h2>Choose a boon</h2><p>It lasts as long as this heir does.</p>
      <div class="boons">${offer.map((k) => `<button class="boon" data-m="boon" data-k="${k}"><b>${esc(BOONS[k].name)}</b><span>${esc(BOONS[k].desc)}</span>${BOONS[k].fac ? `<i>${FACTION_INFO[BOONS[k].fac].single} only</i>` : ''}</button>`).join('')}</div>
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

  settings() {
    const s = this.app.settings;
    const seg = (k, opts) => `<div class="seg">${opts.map(([v, n]) => `<button class="${String(s[k]) === String(v) ? 'on' : ''}" data-m="set" data-k="${k}" data-v="${v}">${n}</button>`).join('')}</div>`;
    this.modal(`<h2>Settings</h2>
      <div class="toggle"><span>Thumb<small>Mirror the controls for your hand</small></span>${seg('hand', [['left', 'Left'], ['right', 'Right']])}</div>
      <div class="toggle"><span>Autobattle<small>Engage monsters in sight, answer attackers</small></span>${seg('auto', [[true, 'On'], [false, 'Off']])}</div>
      <div class="toggle"><span>Frame rate<small>30 saves battery</small></span>${seg('fps', [[30, '30'], [60, '60']])}</div>
      <div class="toggle"><span>Sharpness<small>Lower is faster on older phones</small></span>${seg('res', [[0.75, 'Low'], [1, 'High']])}</div>
      <div class="toggle"><span>Shadows<small>Sun shadows. Off saves battery</small></span>${seg('shadows', [[true, 'On'], [false, 'Off']])}</div>
      <div class="toggle"><span>Camera<small>How much of the valley you see</small></span>${seg('zoom', [[0.8, 'Near'], [1, 'Mid'], [1.25, 'Far']])}</div>
      <div class="toggle"><span>Names over heads</span>${seg('names', [[true, 'On'], [false, 'Off']])}</div>
      <div class="toggle"><span>Sound</span>${seg('sound', [[true, 'On'], [false, 'Off']])}</div>
      <div class="row-btns" style="margin-top:12px"><button class="btn ghost" data-m="map">Valley map</button><button class="btn ghost" data-m="install">Play full screen</button></div>
      <p class="note">${this.app.transport.mode === 'local' ? 'Offline valley: your House lives on this device, with bot Houses for company. Run the server for real multiplayer.' : 'Connected to a shard server.'}</p>
      <div class="row-btns"><button class="btn ghost" data-m="reset1">Start a new House…</button><button class="btn" data-m="close" style="margin-left:auto">Done</button></div>`, 'settings');
  }

  installHelp() {
    const ios = /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
    this.modal(`<h2>Play full screen</h2>
      ${ios ? '<p class="lead">On iPhone, Safari only hides its bars for installed web apps.</p><p>Tap the Share button, choose <b>Add to Home Screen</b>, then open SomethingWicked from your home screen.</p>' : '<p class="lead">Use the full screen button in the top right corner.</p><p>To install it like an app, open the browser menu and choose <b>Install app</b> or <b>Add to Home screen</b>.</p>'}
      <p class="note">Installed, it opens with no browser chrome, locked to portrait.</p>
      <div class="row-btns"><button class="btn" data-m="close" style="flex:1">Got it</button></div>`, 'install');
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
    this.modal(`<h2>The valley</h2><p class="note">Your side is at the bottom. White: you. Gold diamonds: your errands. Blue diamonds: waystones. Rings: lairs, with their level. Squares: towns and camps. ? marks places you have not found yet.</p>
      <div class="mapfull"><canvas id="mapc"></canvas></div>${travel}<div class="row-btns" style="margin-top:10px"><button class="btn" data-m="close" style="flex:1">Close</button></div>`, 'map');
    const extra = await this.app.query('map');
    const c = /** @type {HTMLCanvasElement} */ ($('mapc'));
    if (!c) return;
    const hits = this.app.hud.drawMap(c, this.snap, extra, inv);
    c.onclick = (e) => {
      if (!atWay) return;
      const r = c.getBoundingClientRect();
      const x = e.clientX - r.left, y = e.clientY - r.top;
      const h = hits.find((t) => Math.hypot(t.x - x, t.y - y) < 14 && t.id !== me.way);
      if (h) { this.closeModal(); this.app.cmd({ c: 'travel', id: h.id }); }
    };
  }

  /** Small menu after tapping a player. */
  ctxMenu(v, meta, sx, sy) {
    const el = $('ctx');
    const ally = v.extra === this.app.faction;
    el.innerHTML = `<h5>${esc(meta?.n || '?')}</h5><small>House ${esc(meta?.h || '?')} · level ${v.level} · ${ally ? 'kin' : 'enemy'}</small>
      ${ally ? `<button data-c="invite">Invite to party</button>` : `<button data-c="attack">Attack</button>`}
      <button data-c="close">Close</button>`;
    el.hidden = false;
    const w = 200, h = 150;
    el.style.left = Math.max(8, Math.min(window.innerWidth - w - 8, sx - w / 2)) + 'px';
    el.style.top = Math.max(60, Math.min(window.innerHeight - h - 140, sy - h - 20)) + 'px';
    el.onclick = (e) => {
      const b = /** @type {HTMLElement|null} */ (/** @type {HTMLElement} */ (e.target).closest('button'));
      if (!b) return;
      const c = b.dataset.c;
      if (c === 'invite') this.app.cmd({ c: 'invite', id: v.id });
      if (c === 'attack') this.app.send({ t: 'in', tgt: v.id, act: 1 });
      el.hidden = true;
    };
  }

  abilityHelp() {
    return ABILITIES[this.app.faction].map((a) => `${a.name}: ${a.desc}`).join('\n');
  }
}
