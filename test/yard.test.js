// rev26: what the Home grid shows is what stands in the yard. The house stays
// inside the squares the grid marks as the house, and every piece of decor
// has a shape of its own to draw.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Geo, STRIDE } from '../client/render/geo.js';
import * as M from '../client/render/models.js';
import { houseFootprint } from '../shared/sim/economy.js';
import { DECOR } from '../shared/data/items.js';
import { DECOR_ICON } from '../client/ui/hud.js';

/** Local x, z of a grid square's centre, as scene.js lays decor. */
const cellXZ = (cx, cz) => [cx - 2.5, 2.5 - cz];

test('each house stands inside the squares the Home grid marks as the house', () => {
  for (const f of ['witch', 'hunter']) for (const tier of [1, 2, 3]) {
    const g = new Geo();
    g.seed = 3;
    M.home(g, f, tier, 0, 0, 0, 0);
    const v = g.data();
    const foot = [...houseFootprint(tier)].map((k) => k.split(',').map(Number));
    const xs = foot.map(([cx]) => cx - 2.5), zs = foot.map(([, cz]) => 2.5 - cz);
    // the squares' edges, with room for eaves and a door step
    const x0 = Math.min(...xs) - 0.5 - 0.35, x1 = Math.max(...xs) + 0.5 + 0.35;
    const z0 = Math.min(...zs) - 0.5 - 0.35, z1 = Math.max(...zs) + 0.5 + 0.35;
    for (let o = 0; o < v.length; o += STRIDE) {
      const x = v[o], z = v[o + 2];
      assert.ok(x >= x0 && x <= x1 && z >= z0 && z <= z1, `${f} tier ${tier}: a corner at ${x.toFixed(2)}, ${z.toFixed(2)} is outside the house's squares`);
    }
    // and no open square next to the house is mostly inside its walls
    for (let cx = 0; cx < 6; cx++) for (let cz = 0; cz < 6; cz++) {
      if (houseFootprint(tier).has(cx + ',' + cz)) continue;
      const [lx, lz] = cellXZ(cx, cz);
      let inside = 0;
      for (let o = 0; o < v.length; o += STRIDE) if (v[o + 1] > 0.5 && Math.abs(v[o] - lx) < 0.3 && Math.abs(v[o + 2] - lz) < 0.3) inside++;
      assert.equal(inside, 0, `${f} tier ${tier}: square ${cx},${cz} has the house's walls in it`);
    }
  }
});

test('every piece of decor has a shape and an icon', () => {
  for (const k of Object.keys(DECOR)) {
    const g = new Geo();
    M.decor(g, k, 0, 0, 0, 0, 0);
    assert.ok(g.count > 12, `${k} draws nothing in the yard`);
    assert.ok(DECOR_ICON[k], `${k} has no icon on the Home grid`);
  }
});
