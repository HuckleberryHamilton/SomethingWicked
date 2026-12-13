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
 * @property {number} level
 * @property {string} [house]     House name, without "House"
 * @property {string|null} [calling] affinity key
 * @property {boolean} [lead]     leads their party
 * @property {'alive'|'fallen'|'slain'|'retired'} [state]
 * @property {number} [hp] @property {number} [mh] health, for a bar
 * @property {string[]} [tags]    small grey facts, already plain text
 * @property {string} [note]      a line under the card (an epitaph)
 * @property {string} [action]    markup for the button on the right
 */

/** A small coloured chip naming the calling, or the side before one is chosen. */
export function callingChip(faction, calling) {
  const A = calling ? AFFINITIES[calling] : null;
  if (A) return `<span class="hc-call" style="--c:${A.color}">${icon(A.icon)}${esc(A.name)}</span>`;
  const F = FACTION_INFO[faction];
  return F ? `<span class="hc-call side">${esc(F.single)}</span>` : '';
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
  const label = `${d.name}, level ${lvl}${d.house ? `, House ${d.house}` : ''}${d.calling && AFFINITIES[d.calling] ? `, ${AFFINITIES[d.calling].name}` : ''}`;
  return `<div class="hc ${d.faction === 'hunter' ? 'hunter' : 'witch'} ${st}${d.lead ? ' lead' : ''}" aria-label="${esc(label)}">
    <div class="hc-pic">${portraitSVG(d.faction, d.look || 0)}<b class="hc-lvl" aria-hidden="true"><small>Lv</small>${lvl}</b></div>
    <div class="hc-body">
      <div class="hc-name"><b>${esc(d.name)}</b>${d.lead ? `<span class="hc-lead" title="Leads the party">${icon('crown')}</span>` : ''}${mark}</div>
      ${d.house ? `<div class="hc-house">House ${esc(d.house)}</div>` : ''}
      <div class="hc-tags">${callingChip(d.faction, d.calling)}${tags}</div>
      ${bar}
    </div>
    ${d.action ? `<div class="hc-act">${d.action}</div>` : ''}
    ${d.note ? `<p class="hc-note">${esc(d.note)}</p>` : ''}
  </div>`;
}
