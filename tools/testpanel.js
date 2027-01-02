// @ts-check
// The Test tab of a test page (tools/testpage.js): set the level and calling,
// call up foes, change clothes, look closer. Never part of the real build.
import { AFFINITIES } from '../shared/data/progression.js';
import { ITEMS } from '../shared/data/items.js';
import { DYES } from '../shared/data/looks.js';
import { MONSTERS } from '../shared/data/monsters.js';
import { makeItem } from '../shared/sim/economy.js';
import { recalc } from '../shared/sim/combat.js';

const app = /** @type {any} */ (window).__wh;
const LIVE = 'wh.', MINE = 'whtest.';
const sim = () => app.transport?.sim;
const me = () => app.transport?.p;
const say = (t) => app.hud?.toast(t, 'info');
const pick = (a) => a[Math.floor(Math.random() * a.length)];
let safe = false;

function setLevel(n) {
  const s = sim(), p = me();
  if (!s || !p || p.dead) return;
  if (n < p.level) { p.level = n; p.xp = 0; p.pendingBoons = 0; recalc(s, p); p.invDirty = true; } else while (p.level < n) { const l = p.level; s.grantXp(p, 1e6); if (p.level > n) { p.level = n; p.xp = 0; recalc(s, p); } if (p.level === l) break; }
  p.hp = p.maxHp; p.ap = 100;
  say(`Level ${p.level}`);
}
function calling(k) {
  const s = sim(), p = me();
  if (!s || !p) return;
  if (p.level < 3) setLevel(3);
  p.affinity = null;
  s.command(p, { c: 'affinity', key: k });
  p.invDirty = true;
}
/** @param {string[]} types @param {number} [n] */
function foes(types, n = 5) {
  const s = sim(), p = me();
  if (!s || !p) return;
  if (p.rel === 0) { say('No foes inside your town: walk out of the gate first'); return; }
  for (let i = 0; i < n; i++) {
    const a = p.rot + (i - (n - 1) / 2) * 0.4, type = pick(types);
    const m = s.spawnMonster({ type, x: p.x + Math.sin(a) * 7, z: p.z + Math.cos(a) * 7, lvl: p.level, n: 1 }, p.level, { spread: 0 });
    if (m) m.owners = null;
  }
}
function dress() {
  const s = sim(), p = me();
  if (!s || !p) return;
  for (const slot of ['weapon', 'armor', 'hat', 'boots']) {
    const ks = Object.keys(ITEMS).filter((k) => ITEMS[k].slot === slot && (!ITEMS[k].fac || ITEMS[k].fac === p.faction));
    if (ks.length) p.equip[slot] = makeItem(s, pick(ks), p.level, 1);
  }
  p.dye = Math.random() < 0.5 ? null : Math.floor(Math.random() * DYES.length);
  recalc(s, p); p.invDirty = true;
}

const el = document.createElement('div');
el.id = 'testtab';
el.innerHTML = `<style>
#testtab { position: fixed; left: 0; top: 46%; z-index: 60; font: 600 13px/1.25 system-ui, sans-serif; color: #f3ecd9; }
#testtab > button { background: #a3241f; color: #fff; border: 0; border-radius: 0 9px 9px 0; padding: 12px 7px; writing-mode: vertical-rl; font: inherit; }
#testbox { display: none; position: fixed; left: 8px; right: 8px; bottom: 8px; max-width: 430px; max-height: 74vh; overflow: auto; background: rgba(20,15,26,.97); border: 1px solid #a3241f; border-radius: 12px; padding: 10px 12px 14px; }
#testtab.open #testbox { display: block; } #testbox h4 { margin: 10px 0 5px; font-size: 12px; color: #d9b45c; } #testbox p { margin: 4px 0; font-weight: 400; color: #c9c0b0; }
#testbox .r { display: flex; flex-wrap: wrap; gap: 6px; } #testbox .r button { background: #35283f; color: inherit; border: 1px solid #59466a; border-radius: 8px; padding: 9px 11px; font: inherit; } #testbox .r button.on { background: #a3241f; }
</style><button>Test</button><div id="testbox"></div>`;
document.body.appendChild(el);
const box = /** @type {HTMLElement} */ (el.querySelector('#testbox'));
const other = () => (me()?.faction === 'hunter' ? 'witch' : 'hunter');
const liveSaves = () => { try { return Object.keys(localStorage).filter((k) => k.startsWith(LIVE) && /"house"/.test(localStorage.getItem(k) || '')); } catch { return []; } };

function draw() {
  const p = me();
  if (!p) { box.innerHTML = '<p>Found a House first, then come back here.</p><div class="r"><button data-t="shut">Close</button></div>'; return; }
  const b = (t, label, on = false) => `<button data-t="${t}"${on ? ' class="on"' : ''}>${label}</button>`;
  box.innerHTML = `<div class="r" style="justify-content:space-between"><b>Test build</b>${b('shut', 'Close')}</div>
    <p>Saves here are kept apart from the live game.</p>
    <h4>Level (now ${p.level})</h4><div class="r">${[3, 6, 11, 16, 20, 23, 25].map((n) => b('l' + n, String(n), p.level === n)).join('')}</div>
    <h4>Calling (its special comes at 16)</h4><div class="r">${Object.entries(AFFINITIES).filter(([, A]) => A.faction === p.faction).map(([k, A]) => b('c' + k, A.name, p.affinity === k)).join('')}</div>
    <h4>Foes, just ahead of you</h4><div class="r">${b('fgorb,gorblet', 'Gorbs')}${b('fashwolf', 'Wolves')}${b('fskeleton,barrow_wight,ghoul', 'The dead')}${b('gorb_brute', 'A brute')}${b('away', 'Send them off')}</div>
    <h4>You</h4><div class="r">${b('dress', 'Other clothes')}${b('fill', 'Full health and AP')}${b('safe', 'Cannot die', safe)}${b('near', 'Look closer', app.scene?.zoom < 0.7)}${b('gear', '3 gear to drop')}</div>
    <h4>House</h4><div class="r">${b('side', `Play a ${other()}`)}${liveSaves().length ? b('copy', 'Copy my live offline House here') : ''}</div>`;
}
el.addEventListener('pointerdown', (e) => e.stopPropagation());
el.addEventListener('click', (e) => {
  const t = /** @type {HTMLElement} */ (e.target).closest('button');
  if (!t) return;
  const k = t.dataset.t;
  if (!k) { el.classList.toggle('open'); draw(); return; }
  const s = sim(), p = me();
  if (k === 'shut') { el.classList.remove('open'); return; }
  if (/^l\d+$/.test(k)) setLevel(+k.slice(1));
  else if (k === 'dress') dress();
  else if (k === 'fill') { p.hp = p.maxHp; p.ap = 100; p.cds = p.cds.map(() => 0); p.spare = {}; }
  else if (k === 'safe') safe = !safe;
  else if (k === 'gear') {
    // three pieces of your side's gear in the bag, to try Drop on the ground with
    const pool = Object.keys(ITEMS).filter((x) => ITEMS[x].slot && (!ITEMS[x].fac || ITEMS[x].fac === p.faction));
    for (let i = 0; i < 3 && p.bag.items.length < 24; i++) p.bag.items.push(makeItem(s, pool[Math.floor(Math.random() * pool.length)], p.level, i));
    p.invDirty = true;
    say('Three pieces are in your bag');
  }
  else if (k === 'near') app.scene.zoom = app.scene.zoom < 0.7 ? app.settings.zoom : 0.4;
  else if (k === 'away') { for (const m of [...s.monsters]) if (Math.hypot(m.x - p.x, m.z - p.z) < 25) s.despawnMonster(m); }
  else if (k === 'side') {
    // the other side lives in another character slot; an empty one asks for its House
    const n = (app.slot % 3) + 1;
    say(`Slot ${n}: choose ${other()} there`);
    app.switchSlot(n);
  } else if (k === 'copy') {
    for (const f of liveSaves()) localStorage.setItem(MINE + f.slice(LIVE.length), localStorage.getItem(f) || '');
    const name = localStorage.getItem(LIVE + 'player');
    if (name) localStorage.setItem(MINE + 'player', name);
    app.transport.save = () => {};
    location.reload();
  } else if (k === 'gorb_brute') foes(['gorb_brute'], 1);
  else if (k[0] === 'c' && AFFINITIES[k.slice(1)]) calling(k.slice(1));
  else if (k[0] === 'f') foes(k.slice(1).split(',').filter((x) => MONSTERS[x]));
  draw();
});
setInterval(() => { const p = me(); if (safe && p && !p.dead) p.hp = Math.max(p.hp, p.maxHp * 0.5); }, 100);
