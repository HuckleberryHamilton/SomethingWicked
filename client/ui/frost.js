// @ts-check
// rev10: the pass's cold shows on the HP/AP vial itself: frost creeps in on
// the glass from its rim as the chill meter fills, white all over when you
// are frostbitten. Drawn by Vessel.draw over the brew, under the ribbon.

/**
 * @param {CanvasRenderingContext2D} g
 * @param {{w:number, h:number, cx:number}} G the vessel's geometry
 * @param {(g: CanvasRenderingContext2D) => void} outline traces the glass's outline
 * @param {number} chill 0..1
 * @param {number} t seconds, for the glint
 */
export function drawFrost(g, G, outline, chill, t) {
  if (!(chill > 0.01)) return;
  const c = Math.min(1, chill);
  g.save();
  outline(g);
  g.clip();
  // the rim frosts first: wide soft strokes of the outline, thicker as it fills
  const reach = G.w * 0.55 * c;
  for (let i = 3; i >= 1; i--) {
    outline(g);
    g.lineWidth = reach * (i / 3) * 2;
    g.strokeStyle = `rgba(226, 240, 252, ${(0.16 + 0.22 * c) / i})`;
    g.stroke();
  }
  // feathers of ice growing in from the edges
  g.strokeStyle = `rgba(250, 253, 255, ${0.35 + 0.4 * c})`;
  g.lineWidth = 0.8;
  const n = Math.round(4 + 10 * c);
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2 + 0.4, rx = G.w * 0.46, ry = G.h * 0.42;
    const x0 = G.cx + Math.cos(a) * rx, y0 = G.h * 0.55 + Math.sin(a) * ry;
    const len = reach * (0.6 + 0.4 * Math.sin(i * 2.3));
    const x1 = x0 - Math.cos(a) * len, y1 = y0 - Math.sin(a) * len;
    g.beginPath(); g.moveTo(x0, y0); g.lineTo(x1, y1);
    for (const s of [0.35, 0.65]) {
      const mx = x0 + (x1 - x0) * s, my = y0 + (y1 - y0) * s, b = len * 0.18;
      g.moveTo(mx, my); g.lineTo(mx + Math.cos(a + 2.4) * b, my + Math.sin(a + 2.4) * b);
      g.moveTo(mx, my); g.lineTo(mx + Math.cos(a - 2.4) * b, my + Math.sin(a - 2.4) * b);
    }
    g.stroke();
  }
  // frostbitten: the whole glass goes white, with a slow cold glint
  if (c >= 1) {
    g.fillStyle = `rgba(236, 246, 255, ${0.42 + 0.08 * Math.sin(t * 2)})`;
    g.fillRect(0, 0, G.w, G.h);
  }
  g.restore();
}
