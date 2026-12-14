// @ts-check
// Roster cards: other heirs drawn the same way everywhere they are listed
// (your party, kin nearby, the memorial, your House's lineage). One glance
// should give the face, the name, the level and the calling; the rest is
// smaller and further down.
import { portraitSVG } from './portrait.js';
import { AFFINITIES } from '../../shared/data/progression.js';
import { FACTION_INFO } from '../../shared/constants.js';

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c] || c);
const icon = (name) => `<svg aria-hidden="true"><use href="#i-${name}"/></svg>`;

/**
 * @typedef {object} HeirCardData
 * @property {string} name        the heir's name, as players see it
 * @property {string} faction     'witch' or 'hunter'
 * @property {number} [look]      the House's look (portrait)
 * @property {number|null} level  null hides the level badge
 * @property {string} [house]     House name, without "House"
 * @property {string|null} [calling] affinity key
 * @property {boolean} [lead]     leads their party
 * @property {'alive'|'fallen'|'slain'|'retired'} [state]
 * @property {number} [hp] @property {number} [mh] health, for a bar
 * @property {string[]} [tags]    small grey facts, already plain text
 * @property {string} [note]      a line under the card (an epitaph)
 * @property {string} [action]    markup for the button on the right
 * @property {boolean} [button]   draw the card as a button
 * @property {string} [cls]       extra classes
 * @property {string} [attrs]     extra attributes, already escaped
 * @property {string|number} [badge] a small number on the portrait (slot number)
 * @property {string} [label]     what a screen reader says for the card
 * @property {number[]|null} [ribbons] daily event ribbons: [firsts, seconds, thirds]
 */

/** A small coloured chip naming the calling, or the side before one is chosen. */
export function callingChip(faction, calling) {
  const A = calling ? AFFINITIES[calling] : null;
  if (A) return `<span class="hc-call" style="--c:${A.color}">${icon(A.icon)}${esc(A.name)}</span>`;
  const F = FACTION_INFO[faction];
  return F ? `<span class="hc-call side">${esc(F.single)}</span>` : '';
}

const PLACE_WORD = [['first', 'firsts'], ['second', 'seconds'], ['third', 'thirds']];

/** In plain words: "2 firsts, 1 third". Empty when there are none. */
export function ribbonWords(r) {
  if (!Array.isArray(r)) return '';
  return r.slice(0, 3).map((n, i) => (n > 0 ? `${n} ${PLACE_WORD[i][n === 1 ? 0 : 1]}` : '')).filter(Boolean).join(', ');
}

/**
 * The daily event ribbons chip: a rosette and a gold, silver and bronze count
 * (only the places won). Nothing when the House has never placed.
 * @param {number[]|null|undefined} r [firsts, seconds, thirds]
 */
export function ribbonChip(r) {
  const words = ribbonWords(r);
  if (!words || !r) return '';
  const cls = ['g', 's', 'b'];
  const nums = r.slice(0, 3).map((n, i) => (n > 0 ? `<b class="${cls[i]}">${Math.min(n, 999)}</b>` : '')).join('');
  return `<span class="hc-rib" title="Daily event ribbons: ${words}" aria-label="Daily event ribbons: ${words}">${icon('ribbon')}${nums}</span>`;
}

/** @param {HeirCardData} d */
export function heirCard(d) {
  const st = d.state || 'alive';
  const lvl = Math.max(1, Math.round(d.level || 1));
  const tags = (d.tags || []).filter(Boolean).map((t) => `<span class="hc-tag">${esc(t)}</span>`).join('');
  const pct = d.mh ? Math.max(0, Math.min(100, Math.round(((d.hp || 0) / d.mh) * 100))) : -1;
  const bar = pct >= 0 && st === 'alive'
    ? `<div class="hc-hp${pct < 30 ? ' low' : ''}" role="meter" aria-label="Health" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${pct}"><i style="width:${pct}%"></i></div>`
    : '';
  const mark = st === 'slain' ? '<span class="hc-st bad">Slain</span>'
    : st === 'retired' ? '<span class="hc-st gold">Retired</span>'
    : st === 'fallen' ? '<span class="hc-st bad">Fallen</span>' : '';
  const label = d.label || `${d.name}, level ${lvl}${d.house ? `, House ${d.house}` : ''}${d.calling && AFFINITIES[d.calling] ? `, ${AFFINITIES[d.calling].name}` : ''}`;
  // a card can also be a button (the Login tab's character slots)
  const el = d.button ? 'button' : 'div';
  return `<${el} class="hc ${d.faction === 'hunter' ? 'hunter' : 'witch'} ${st}${d.lead ? ' lead' : ''}${d.cls ? ' ' + d.cls : ''}" aria-label="${esc(label)}"${d.attrs ? ' ' + d.attrs : ''}>
    <div class="hc-pic">${portraitSVG(d.faction, d.look || 0)}${d.level == null ? '' : `<b class="hc-lvl" aria-hidden="true"><small>Lv</small>${lvl}</b>`}${d.badge != null ? `<i class="hc-badge" aria-hidden="true">${esc(d.badge)}</i>` : ''}</div>
    <div class="hc-body">
      <div class="hc-name"><b>${esc(d.name)}</b>${d.lead ? `<span class="hc-lead" title="Leads the party">${icon('crown')}</span>` : ''}${mark}</div>
      ${d.house ? `<div class="hc-house">House ${esc(d.house)}</div>` : ''}
      <div class="hc-tags">${callingChip(d.faction, d.calling)}${ribbonChip(d.ribbons)}${tags}</div>
      ${bar}
    </div>
    ${d.action ? `<div class="hc-act">${d.action}</div>` : ''}
    ${d.note ? `<p class="hc-note">${esc(d.note)}</p>` : ''}
  </${el}>`;
}

/** "just now", "12 minutes ago", "3 hours ago", "2 days ago". */
export function agoText(ms, now = Date.now()) {
  const s = Math.max(0, (now - ms) / 1000);
  if (s < 90) return 'just now';
  const m = Math.round(s / 60);
  if (m < 60) return `${m} minutes ago`;
  const h = Math.round(m / 60);
  if (h < 36) return h === 1 ? 'an hour ago' : `${h} hours ago`;
  const days = Math.round(h / 24);
  return days === 1 ? 'a day ago' : `${days} days ago`;
}

/**
 * A character slot on the Login tab. `info` is a slot summary from the
 * server or this device (shared/protocol.js slotSummary); without a House it
 * is an empty slot.
 * @param {number} n @param {any} info @param {{ current?: boolean, loading?: boolean, local?: boolean }} o
 */
export function slotCard(n, info, o = {}) {
  const attrs = `data-m="slot" data-k="${n}"${o.current ? ' aria-current="true"' : ''}`;
  if (!info || !info.house) {
    const what = o.loading ? 'Reading the ledger…' : o.current ? 'Playing now' : 'Tap to found a new House here';
    return `<button class="cslot empty${o.current ? ' on' : ''}" ${attrs} aria-label="Character ${n}. ${esc(what)}">
      <i class="cs-n" aria-hidden="true">${n}</i><span class="cs-plus" aria-hidden="true">+</span>
      <span class="cs-txt"><b>${o.loading ? `Character ${n}` : 'Empty slot'}</b><small>${esc(what)}</small></span></button>`;
  }
  const tags = [o.current ? '' : info.seen ? `Played ${agoText(info.seen)}` : '', info.gen > 1 ? `Generation ${info.gen}` : ''];
  return heirCard({
    name: info.heir || `House ${info.house}`, faction: info.f, look: info.lk, level: info.l, house: info.house, calling: info.a,
    tags, ribbons: info.dt, button: true, cls: 'cslot' + (o.current ? ' on' : ''), attrs, badge: n,
    label: `Character ${n}: ${info.heir || ''}${info.l ? `, level ${info.l}` : ''}, House ${info.house}${o.current ? ', playing now' : ''}`,
    action: o.current ? '<em class="cs-playing">Playing</em>' : '',
  });
}
