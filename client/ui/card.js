// @ts-check
// Epitaph cards: a heir's life drawn as a portrait image that can be shared
// (Web Share with files on phones) or saved. Everything is drawn on a canvas,
// so there is nothing to upload and nothing to fetch.
import { FACTION_INFO, ZONES } from '../../shared/constants.js';
import { monsterKills } from '../../shared/sim/lineage.js';

const W = 1080, H = 1350;
const PAL = {
  witch: { bg0: '#1b1230', bg1: '#3a2366', acc: '#b88cff', ink: '#f1e9ff' },
  hunter: { bg0: '#24140c', bg1: '#5a2e16', acc: '#ff9a52', ink: '#fff0e2' },
};

/** Greedy word wrap. @param {CanvasRenderingContext2D} g */
function wrap(g, text, maxW) {
  const words = String(text).split(/\s+/);
  const lines = [];
  let line = '';
  for (const w of words) {
    const t = line ? line + ' ' + w : w;
    if (g.measureText(t).width > maxW && line) { lines.push(line); line = w; } else line = t;
  }
  if (line) lines.push(line);
  return lines;
}

/** @param {any} rec a finished ledger record */
export function drawCard(rec) {
  const c = document.createElement('canvas');
  c.width = W; c.height = H;
  const g = /** @type {CanvasRenderingContext2D} */ (c.getContext('2d'));
  const P = PAL[rec.faction] || PAL.witch;
  const bg = g.createLinearGradient(0, 0, 0, H);
  bg.addColorStop(0, P.bg1); bg.addColorStop(1, P.bg0);
  g.fillStyle = bg; g.fillRect(0, 0, W, H);
  // a faint valley outline as texture
  g.globalAlpha = 0.08; g.strokeStyle = P.acc; g.lineWidth = 3;
  for (let i = 0; i < 9; i++) { g.beginPath(); g.ellipse(W / 2, H / 2 + 120, 260 + i * 70, 520 + i * 60, 0, 0, Math.PI * 2); g.stroke(); }
  g.globalAlpha = 1;
  g.strokeStyle = P.acc; g.lineWidth = 6; g.strokeRect(40, 40, W - 80, H - 80);
  g.lineWidth = 2; g.strokeRect(58, 58, W - 116, H - 116);

  const serif = '"Grenze Gotisch", "Alegreya Sans", Georgia, serif';
  const sans = '"Alegreya Sans", system-ui, sans-serif';
  g.textAlign = 'center';
  g.fillStyle = P.acc;
  g.font = `700 40px ${sans}`;
  const fate = rec.status === 'slain' ? 'Here fell' : rec.status === 'retired' ? 'Here rests' : 'Here walks';
  g.fillText(fate.toUpperCase(), W / 2, 170);
  g.fillStyle = P.ink;
  g.font = `700 118px ${serif}`;
  g.fillText(rec.heir, W / 2, 300);
  g.font = `500 40px ${sans}`;
  g.fillStyle = P.acc;
  const fac = FACTION_INFO[rec.faction]?.single || '';
  g.fillText(`${fac} of House ${rec.house} · Season ${rec.season}`, W / 2, 365);

  g.font = `500 44px ${sans}`;
  g.fillStyle = P.ink;
  const lines = wrap(g, rec.epitaph || '', W - 220).slice(0, 9);
  let y = 470;
  for (const l of lines) { g.fillText(l, W / 2, y); y += 58; }

  const stats = [
    ['Peak level', rec.peak],
    ['Monsters', monsterKills(rec)],
    [FACTION_INFO[rec.faction === 'witch' ? 'hunter' : 'witch'].name, rec.pk],
    ['Lairs', rec.lairs || 0],
    ['Errands', rec.quests || 0],
    ['Places', (rec.seen || []).length],
  ];
  const sy = Math.max(y + 50, 1010);
  const cw = (W - 160) / 3;
  stats.forEach(([k, v], i) => {
    const cx = 80 + cw * (i % 3) + cw / 2, cy = sy + Math.floor(i / 3) * 120;
    g.fillStyle = P.ink; g.font = `700 64px ${serif}`; g.fillText(String(v), cx, cy);
    g.fillStyle = P.acc; g.font = `600 30px ${sans}`; g.fillText(String(k), cx, cy + 40);
  });
  g.fillStyle = P.acc;
  g.font = `700 34px ${serif}`;
  const where = rec.zone != null && rec.status === 'slain' ? ` · ${ZONES[rec.zone].name}` : '';
  g.fillText(`Something Wicked${where}`, W / 2, H - 92);
  return c;
}

/**
 * Share the card if the device can, else download it.
 * @returns {Promise<'shared'|'saved'|'failed'>}
 */
export async function shareCard(rec) {
  try {
    if (document.fonts?.ready) await document.fonts.ready;
    const c = drawCard(rec);
    const blob = await new Promise((res) => c.toBlob(res, 'image/png'));
    if (!blob) return 'failed';
    const name = `${String(rec.heir).replace(/[^\p{L}\p{N} ]/gu, '').replace(/ +/g, '-')}.png`;
    const file = new File([blob], name, { type: 'image/png' });
    const nav = /** @type {any} */ (navigator);
    if (nav.canShare && nav.canShare({ files: [file] })) {
      try { await nav.share({ files: [file], title: rec.heir, text: rec.epitaph }); return 'shared'; } catch { /* cancelled: fall through to save */ }
    }
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = name;
    document.body.appendChild(a);
    a.click();
    setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
    return 'saved';
  } catch {
    return 'failed';
  }
}
