// HUD preview: the real markup, styles and HUD code, fed by a small offline
// valley, so the top of the screen can be looked at without a server.
export {}; // a module, so the top-level awaits below are allowed
const err = (e) => { document.getElementById('previewerr').textContent += String(e?.stack || e) + '\n'; };
window.addEventListener('error', (e) => err(e.error || e.message));
window.addEventListener('unhandledrejection', (e) => err(e.reason));

const q = new URLSearchParams(location.search);
const faction = q.get('f') === 'hunter' ? 'hunter' : 'witch';
try { localStorage.clear(); } catch {}

const page = await (await fetch('../../web/index.html')).text();
const doc = new DOMParser().parseFromString(page, 'text/html');
doc.querySelectorAll('script').forEach((s) => s.remove());
document.body.insertAdjacentHTML('beforeend', doc.body.innerHTML);
document.body.className = faction;

const { Sim } = await import('../../shared/sim/sim.js');
const { buildSnapshot, invData, newSession } = await import('../../shared/protocol.js');
const { Hud } = await import('../../client/ui/hud.js');
const { Sheets } = await import('../../client/ui/sheets.js');

const sim = new Sim({ seed: 20261204, bots: 10, rngSeed: 4 });
const h = sim.createHouse({ name: faction === 'witch' ? 'Thorne' : 'Ashgrove', given: faction === 'witch' ? 'Morwen' : 'Osric', faction, human: true });
const p = sim.spawnHeir(h, { human: true });
for (let i = 0; i < 40; i++) { sim.step(); sim.takeEvents(); }
// a mid-pack heir, so someone is ahead and someone behind
const others = [...sim.players].filter((o) => o !== p);
others.forEach((o, i) => { o.ledger.peak = 3 + i * 2; });
p.level = 9; p.ledger.peak = 10; p.ledger.caps = 2; p.affinity = faction === 'witch' ? 'warlock' : 'templar';
p.hp = Math.round(p.maxHp * 0.62);
sim.season.score = { witch: 342, hunter: 287 };
if (q.get('raid') === '1') { sim.season.raid = true; sim.season.raidN = 1; sim.season.raidEnd = sim.time + 431; sim._st = null; const { board } = await import('../../shared/sim/standings.js'); board(sim); p.ledger.caps += 3; others.slice(0, 4).forEach((o, i) => { o.ledger.caps += i; }); sim.time += 3; }
else sim.season.nextRaid = sim.time + 754;
sim.season.start = sim.time - (sim.season.len - (2 * 86400 + 4 * 3600)) ;
const { dayOf } = await import('../../shared/sim/well.js');
const today = dayOf(Date.now());
// the fourth day of a run: ready to draw bucket four, or (well=0) already drawn
h.well = q.get('well') === '0' ? { day: today, step: 4, draws: 4 } : { day: today - 1, step: 3, draws: 3 };
p.quests = p.quests || { active: [], offers: [], done: 0 };
p.quests.active = [{ k: 1, title: 'Thin the gorblets', need: 6, have: 4 }, { k: 2, title: 'Find the Hollow Oak', need: 1, have: 0 }];

const snap = buildSnapshot(sim, p, newSession());
const inv = invData(sim, p);
inv.quests = { active: p.quests.active, offers: [], done: 0 };

const scene = { world: sim.world, yaw: faction === 'witch' ? 0 : Math.PI, delve: null, delves: [], nearNodes: () => [], nodesDown: new Set(), knownWays: new Set(inv.ways), views: new Map(), project: () => null, camT: { x: p.x, z: p.z } };
const hud = new Hud(scene, { names: true });
hud.setFaction(faction);
try { hud.update(snap, inv); } catch (e) { err(e); }
hud.setRoll('evb', q.get('ev') === '1');
hud.setRoll('locb', q.get('loc') === '1');
try { hud.drawMinimap(snap); } catch (e) { err(e); }
for (let i = 0; i < 90; i++) hud.vessel.frame(1 / 30);
if (q.get('qp') === '1') { document.getElementById('qp').hidden = false; hud.quickPanel(snap.me, inv); }
if (q.get('modal') === 'well') {
  const sh = Object.create(Sheets.prototype);
  sh.app = { setPaused() {} };
  sh.well(inv.house.well);
}
document.title = 'ready';
