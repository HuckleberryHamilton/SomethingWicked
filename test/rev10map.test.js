// rev10 map: the wider middle (flanks), the two mountain passes and the four
// cave networks. The old valley must not move an inch: every House plot,
// town, road, camp, lair, node, spawn and giant stays where rev9 put it.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { buildWorld } from '../shared/world.js';
import { Sim } from '../shared/sim/sim.js';
import { VALLEY } from '../shared/constants.js';
import { FLANKS, PASSES, passAt, beckAt, onBeckBridge, outsideCore, outsideWide, flankOf } from '../shared/shape.js';
import { buildCaves, caveFloor, caveWalkable, CTILE } from '../shared/caves.js';
import { worldPrint } from './fixtures/worldprint.js';

const rev9 = JSON.parse(readFileSync(new URL('./fixtures/world-rev9.json', import.meta.url), 'utf8'));

test('the old valley is exactly where rev9 left it: Houses, towns, roads, camps, lairs, nodes, spawns, giants', () => {
  for (const seed of Object.keys(rev9)) {
    assert.deepEqual(worldPrint(buildWorld(Number(seed))), rev9[seed], `seed ${seed} moved`);
  }
});

test('the flanks widen only the contested middle, and fade out before either frontier', () => {
  const w = buildWorld(20261204);
  assert.equal(FLANKS.length, 2);
  assert.ok(w.flankSpots.length > 20);
  for (const s of w.flankSpots) {
    assert.ok(Math.abs(s.z) < VALLEY.frontierEdge, `flank spot at z ${s.z}`);
    assert.ok(outsideCore(s.x, s.z) > 0 && outsideWide(s.x, s.z) < 0, 'flank spot is new ground inside the new walls');
    assert.ok(flankOf(s.x, s.z));
  }
  for (let z = -400; z <= 400; z += 4) {
    if (Math.abs(z) >= VALLEY.frontierEdge) assert.equal(flankOf(0, z), null);
  }
});

test('each pass climbs from its own haven, out of reach of the other side', () => {
  for (const P of PASSES) {
    const own = P.faction === 'hunter' ? 1 : -1;
    for (const s of P.segs) for (const z of [s.az, s.bz]) assert.ok(own * z > VALLEY.havenEdge, `${P.id} leaves its haven at z ${z}`);
    const foot = P.named.foot, top = P.named.summit;
    assert.ok(outsideCore(foot.x, foot.z) < 0, `${P.id} foot opens off the valley floor`);
    assert.ok(passAt(top.x, top.z).h > 30, 'the summit stands high');
    assert.ok(passAt(foot.x, foot.z).h < 3, 'the foot starts at valley height');
  }
});

test('an heir can walk the whole pass trail, and the gorge walls hold them on it', () => {
  const sim = new Sim({ seed: 20261204, bots: 0, rngSeed: 1 });
  for (const P of PASSES) {
    const p = { faction: P.faction, x: P.named.foot.x, z: P.named.foot.z, r: 0.5 };
    for (const s of P.segs.filter((q) => !q.spur && !q.ledge)) {
      for (let n = 0; n < 2000; n++) {
        const dx = s.bx - p.x, dz = s.bz - p.z, d = Math.hypot(dx, dz);
        if (d < 0.6) break;
        const ox = p.x, oz = p.z;
        p.x += (dx / d) * 0.4; p.z += (dz / d) * 0.4;
        sim.clampPlayer(p, ox, oz);
      }
    }
    assert.ok(Math.hypot(p.x - P.named.summit.x, p.z - P.named.summit.z) < 2, `${P.id}: stuck at ${p.x.toFixed(1)},${p.z.toFixed(1)}`);
    // every side ledge can be walked out to its end from where it leaves
    for (const L of P.ledges) {
      const legs = P.segs.filter((q) => q.ledge === L.name);
      const q = { faction: P.faction, x: legs[0].ax, z: legs[0].az, r: 0.5 };
      for (const s of legs) {
        for (let n = 0; n < 600; n++) {
          const dx = s.bx - q.x, dz = s.bz - q.z, d = Math.hypot(dx, dz);
          if (d < 0.6) break;
          const ox = q.x, oz = q.z;
          q.x += (dx / d) * 0.4; q.z += (dz / d) * 0.4;
          sim.clampPlayer(q, ox, oz);
        }
      }
      assert.ok(Math.hypot(q.x - L.x, q.z - L.z) < 2, `${P.id}: could not reach the ${L.name}`);
      assert.equal(passAt(L.x, L.z).ledge, L.name);
    }
    // the beck crosses the main trail once, under a footbridge
    const B = P.beck.bridge;
    assert.ok(B && onBeckBridge(B.x, B.z) && beckAt(B.x + B.dz * 2, B.z - B.dx * 2) >= 0);
    assert.ok(beckAt(B.x, B.z) > 0.5 && passAt(B.x, B.z).d < 0, `${P.id}: beck crossing is on the trail`);
    assert.ok(sim.onBridge(B.x, B.z) && !sim.onBridge(B.x + B.dz * 3.5, B.z - B.dx * 3.5));
    // shove sideways off the trail at the first bend: the wall holds
    const b = P.named.bend1;
    for (const dir of [-1, 1]) {
      const q = { faction: P.faction, x: b.x, z: b.z, r: 0.5 };
      for (let n = 0; n < 60; n++) { const ox = q.x, oz = q.z; q.x += dir * 0.4; sim.clampPlayer(q, ox, oz); }
      const at = passAt(q.x, q.z);
      assert.ok(at && at.d <= 0, `${P.id}: walked off the trail to ${q.x.toFixed(1)}`);
    }
  }
});

test('an heir can walk out into a flank and is held by its new wall', () => {
  const sim = new Sim({ seed: 20261204, bots: 0, rngSeed: 1 });
  for (const F of FLANKS) {
    const p = { faction: 'hunter', x: 0, z: F.z, r: 0.5 };
    for (let n = 0; n < 900; n++) { const ox = p.x, oz = p.z; p.x += F.side * 0.4; sim.clampPlayer(p, ox, oz); }
    assert.ok(outsideCore(p.x, p.z) > 20, `${F.id}: only got to ${p.x.toFixed(1)}`);
    assert.ok(outsideWide(p.x, p.z) < 0, `${F.id}: through the wall`);
  }
});

/** Every tile one faction can reach from a point, walking tile to tile. */
function reach(net, from, faction) {
  const N = net.N, seen = new Uint8Array(N * net.Nz);
  const ti = (x, z) => [Math.floor((x - net.x0) / CTILE), Math.floor((z - net.z0) / CTILE)];
  const [i0, j0] = ti(from.x, from.z);
  const q = [j0 * N + i0];
  seen[q[0]] = 1;
  while (q.length) {
    const k = /** @type {number} */ (q.pop()), i = k % N, j = (k / N) | 0;
    for (const [a, b] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const ni = i + a, nj = j + b;
      if (ni < 0 || nj < 0 || ni >= N || nj >= net.Nz || seen[nj * N + ni]) continue;
      if (!caveWalkable(net, net.x0 + (ni + 0.5) * CTILE, net.z0 + (nj + 0.5) * CTILE, faction)) continue;
      seen[nj * N + ni] = 1;
      q.push(nj * N + ni);
    }
  }
  return (p) => { const [i, j] = ti(p.x, p.z); return !!seen[j * N + i]; };
}

test('each cave runs from its owners\' country to a deep hall; enemies from the middle reach the hall but never the home mouth', () => {
  for (const seed of [7, 20261204]) {
    const caves = buildCaves(seed);
    assert.equal(caves.length, 4);
    assert.equal(new Set(caves.map((n) => n.dx)).size, 4, 'each network has its own stretch of cave space');
    for (const n of caves) {
      const home = n.mouths.find((m) => m.kind === 'home'), mid = n.mouths.find((m) => m.kind === 'contested');
      assert.ok(home && mid);
      const own = n.owner === 'hunter' ? 1 : -1;
      assert.ok(own * home.z > VALLEY.frontierEdge, `${n.id}: home mouth in its owners' country`);
      assert.ok(Math.abs(mid.z) < VALLEY.frontierEdge, `${n.id}: second mouth in the contested middle`);
      assert.ok(caveFloor(n, home.x, home.z) && caveFloor(n, mid.x, mid.z) && caveFloor(n, n.hall.x, n.hall.z));
      const owners = reach(n, home, n.owner);
      assert.ok(owners(n.hall) && owners(mid), `${n.id}: owners reach the whole network`);
      const foes = reach(n, mid, n.owner === 'hunter' ? 'witch' : 'hunter');
      assert.ok(foes(n.hall), `${n.id}: raiders reach the deep hall`);
      assert.ok(!foes(home), `${n.id}: raiders walk through the seal to the home mouth`);
      // a web, not a line: more links than a tree needs, so the tunnels loop
      assert.ok(n.links.length >= n.chambers.length + 1, `${n.id}: only ${n.links.length} links for ${n.chambers.length} knots`);
      assert.ok(n.seal.gates.length >= 1 && n.seal.gates.length <= 2);
      // it stays under the mountain on its owners' side, within reach of the wall
      for (const c of n.chambers) {
        assert.ok(own * c.z > 0, `${n.id}: chamber ${c.id} crosses to the other side`);
        if (c.kind !== 'mouth') assert.ok(outsideWide(c.x, c.z) > 8, `${n.id}: chamber ${c.id} under the valley floor`);
      }
    }
  }
});
