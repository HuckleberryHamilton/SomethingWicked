// @ts-check
// rev10: meshes for the mountain passes (the PASS half): its creatures, its
// nodes and the props shared/passworld.js puts on the trail. models.js hands
// anything it doesn't know to these, so this half never edits its switches.
import { hex, shade, mix } from './geo.js';

const P = {
  goat: hex('#d8d0c0'), goatDark: hex('#8a7e6e'), horn: hex('#5a4a3a'),
  frost: hex('#c8d8e8'), frostDark: hex('#7890a8'), ice: hex('#bfe4f2'), iceDeep: hex('#7cc0dc'),
  snow: hex('#f2f6fa'), eye: hex('#8fe8ff'), ember: hex('#ff8a3a'), coal: hex('#2a2420'),
  stone: hex('#8c8a86'), stoneDark: hex('#5e5c5a'), moss: hex('#6c7a58'), wood: hex('#6a4a30'), plank: hex('#8a6a48'),
  rag: hex('#a03030'), rag2: hex('#d8c070'), cloth: hex('#4a5a6a'), hide: hex('#7a5a3a'),
  water: hex('#4f86a8'), foam: hex('#e4f0f6'), mist: hex('#b4bcc4'), crone: hex('#6a7480'), black: hex('#141414'),
  herbLeaf: hex('#9ab8c8'), herbFlower: hex('#f4f8ff'), skyiron: hex('#5a6f9a'), skyGlint: hex('#c8dcff'),
};

/** Body sizes (see client/render/bodies.js), at scale 1. */
export const BODIES_PASS = {
  crag_goat: { top: 1.8, foot: 0.7, ring: 0.8, tall: 1.3 },
  frost_wolf: { top: 1.8, foot: 0.85, ring: 0.85, tall: 1.2 },
  frostling: { top: 1.5, foot: 0.45, ring: 0.7, tall: 1.1 },
  cailleach: { top: 3.4, foot: 1.2, ring: 1.4, tall: 3.0 },
  grey_man: { top: 3.8, foot: 1.3, ring: 1.5, tall: 3.4 },
};

/**
 * A pass creature's mesh into g.
 * @param {any} g @param {string} type @returns {boolean} true when it was one of ours
 */
export function passMonster(g, type) {
  switch (type) {
    case 'crag_goat':
      g.box(0, 0.75, 0, 0.55, 0.55, 1.05, P.goat);
      g.box(0, 1.05, 0.62, 0.32, 0.36, 0.4, P.goat);
      g.box(0, 0.88, 0.84, 0.2, 0.18, 0.22, P.goatDark);
      g.box(0, 0.7, 0.8, 0.1, 0.25, 0.08, P.goat); // beard
      g.cyl(-0.12, 1.2, 0.55, 0.06, 0.02, 0.4, 4, P.horn, { tipZ: -0.3, tipX: -0.1 });
      g.cyl(0.12, 1.2, 0.55, 0.06, 0.02, 0.4, 4, P.horn, { tipZ: -0.3, tipX: 0.1 });
      for (const [x, z] of [[-0.18, 0.35], [0.18, 0.35], [-0.18, -0.35], [0.18, -0.35]]) g.box(x, 0.24, z, 0.12, 0.5, 0.12, P.goatDark);
      g.box(0, 0.95, -0.55, 0.12, 0.14, 0.12, P.goat);
      return true;
    case 'frostling':
      g.cyl(0, 0, 0, 0.28, 0.4, 0.7, 6, P.ice, { tipX: 0 });
      g.ball(0, 0.85, 0, 0.3, P.frost, { detail: 1, jitter: 0.15 });
      for (let i = 0; i < 6; i++) { const a = i * 1.05; g.cyl(Math.cos(a) * 0.18, 0.95, Math.sin(a) * 0.18, 0.07, 0, 0.35, 3, P.iceDeep, { tipX: Math.cos(a) * 0.25, tipZ: Math.sin(a) * 0.25 }); }
      g.box(-0.1, 0.88, 0.26, 0.06, 0.06, 0.03, P.eye);
      g.box(0.1, 0.88, 0.26, 0.06, 0.06, 0.03, P.eye);
      g.box(-0.34, 0.5, 0.05, 0.1, 0.32, 0.1, P.ice, 0.5);
      g.box(0.34, 0.5, 0.05, 0.1, 0.32, 0.1, P.ice, -0.5);
      g.ball(0.42, 0.72, 0.12, 0.1, P.snow, { detail: 0 }); // a hailstone in hand
      return true;
    case 'cailleach': {
      // the old woman of winter: a cloaked, bent crone with a blue face and a staff
      g.cyl(0, 0, 0, 0.9, 0.35, 2.3, 9, P.crone, { top: false });
      g.cyl(0, 0.05, 0, 1.0, 0.85, 0.35, 9, shade(P.crone, 0.8), { top: false });
      g.ball(0, 2.35, 0.25, 0.42, P.frostDark, { detail: 1 });
      g.cyl(0, 2.1, -0.05, 0.62, 0.08, 1.0, 8, shade(P.crone, 1.15), { tipZ: 0.25 });
      g.box(-0.13, 2.38, 0.6, 0.09, 0.07, 0.03, P.eye);
      g.box(0.13, 2.38, 0.6, 0.09, 0.07, 0.03, P.eye);
      g.cyl(0, 2.0, 0.55, 0.22, 0.05, 0.5, 5, P.snow, { tipZ: 0.1 }); // her long white hair
      g.cyl(0.85, 0, 0.45, 0.07, 0.05, 3.0, 5, P.wood, { tipX: 0.1 });
      g.cyl(0.95, 2.9, 0.45, 0.2, 0, 0.5, 5, P.ice, { tipX: 0.05 });
      g.box(0.6, 1.6, 0.4, 0.14, 0.7, 0.14, P.crone, -0.5);
      g.box(-0.62, 1.5, 0.3, 0.14, 0.7, 0.14, P.crone, 0.4);
      return true;
    }
    case 'grey_man': {
      // Am Fear Liath: a tall grey shape in the mist, too long in the arm
      g.cyl(0, 0, 0, 0.75, 0.55, 2.6, 8, P.mist, { top: false });
      g.ball(0, 2.0, 0, 0.9, shade(P.mist, 0.9), { detail: 1, jitter: 0.25, sy: 1.1 });
      g.ball(0, 3.15, 0.1, 0.45, shade(P.mist, 1.08), { detail: 1, jitter: 0.2 });
      g.box(-0.15, 3.2, 0.48, 0.1, 0.06, 0.03, P.black);
      g.box(0.15, 3.2, 0.48, 0.1, 0.06, 0.03, P.black);
      g.box(-1.0, 1.4, 0.2, 0.24, 1.9, 0.24, shade(P.mist, 0.8), 0.18);
      g.box(1.0, 1.4, 0.2, 0.24, 1.9, 0.24, shade(P.mist, 0.8), -0.18);
      for (let i = 0; i < 5; i++) { const a = i * 1.26; g.ball(Math.cos(a) * 0.9, 0.25, Math.sin(a) * 0.9, 0.5, mix(P.mist, P.snow, 0.4), { detail: 0, jitter: 0.3, sy: 0.5 }); }
      return true;
    }
  }
  return false;
}

/**
 * A pass node's mesh into g.
 * @param {any} g @param {string} k @returns {boolean}
 */
export function passNode(g, k) {
  switch (k) {
    case 'frostwort':
      for (let i = 0; i < 7; i++) { const a = i * 0.9; g.cyl(Math.cos(a) * 0.18, 0, Math.sin(a) * 0.18, 0.07, 0, 0.5, 3, P.herbLeaf, { tipX: Math.cos(a) * 0.14, tipZ: Math.sin(a) * 0.14 }); }
      g.ball(0, 0.46, 0, 0.11, P.herbFlower, { detail: 0 });
      g.ball(0.14, 0.38, 0.08, 0.08, P.herbFlower, { detail: 0 });
      g.ball(0, 0.05, 0, 0.42, P.snow, { detail: 0, sy: 0.2 });
      return true;
    case 'skyiron':
      g.ball(0, 0.4, 0, 0.62, P.stoneDark, { detail: 0, jitter: 0.4, sy: 0.75 });
      g.cyl(0.15, 0.5, 0.2, 0.18, 0, 0.6, 5, P.skyiron, { tipX: 0.1 });
      g.cyl(-0.2, 0.45, 0.1, 0.14, 0, 0.5, 5, P.skyGlint, { tipX: -0.1 });
      g.box(0.05, 0.85, -0.1, 0.14, 0.14, 0.14, P.skyGlint, 0.7);
      return true;
  }
  return false;
}

/**
 * A pass prop into g at (x, y, z); y is the ground's height there.
 * @param {any} g @param {string} k @returns {boolean}
 */
export function passProp(g, k, x, y, z, s, r) {
  switch (k) {
    case 'brazier': // a fire stop: an iron basket of coals on a stone ring
      g.at(x, y, z, r, s);
      for (let i = 0; i < 7; i++) { const a = i * 0.9; g.ball(Math.cos(a) * 0.8, 0.12, Math.sin(a) * 0.8, 0.25, P.stone, { detail: 0, jitter: 0.3 }); }
      g.cyl(0, 0, 0, 0.12, 0.1, 0.7, 5, P.coal);
      g.cyl(0, 0.7, 0, 0.25, 0.5, 0.35, 7, P.coal, { top: false });
      // cold charcoal: the scene lays the coals' glow and the flame on top while it burns
      g.ball(0, 0.95, 0, 0.34, P.coal, { detail: 0, sy: 0.4, jitter: 0.3 });
      g.box(0.05, 1.05, 0, 0.6, 0.09, 0.09, P.wood, 0.6);
      g.box(-0.05, 1.1, 0.03, 0.55, 0.09, 0.09, shade(P.wood, 0.7), -0.7);
      break;
    case 'beaconpyre': // the summit beacon: a stack of logs on a cairn base
      g.at(x, y, z, r, s);
      g.cyl(0, 0, 0, 1.2, 1.0, 0.6, 8, P.stone);
      for (let i = 0; i < 6; i++) { const a = i * 0.52; g.box(0, 0.9 + i * 0.22, 0, 1.6, 0.18, 0.18, P.wood, a); }
      g.cyl(0, 2.1, 0, 0.5, 0, 0.6, 5, shade(P.wood, 0.8));
      break;
    case 'cairn':
      g.at(x, y, z, r, s);
      g.ball(0, 0.25, 0, 0.6, P.stone, { detail: 0, jitter: 0.3, sy: 0.6 });
      g.ball(0.05, 0.65, 0, 0.42, shade(P.stone, 1.08), { detail: 0, jitter: 0.3, sy: 0.65 });
      g.ball(-0.04, 0.95, 0.02, 0.28, shade(P.stone, 0.92), { detail: 0, jitter: 0.3, sy: 0.7 });
      g.ball(0, 1.15, 0, 0.16, P.stoneDark, { detail: 0 });
      break;
    case 'leestone': // a big flat stone to shelter behind from the wind
      g.at(x, y - 0.2, z, r, s);
      g.box(0, 0.8, 0, 1.6, 1.7, 0.55, P.stoneDark);
      g.box(0, 1.68, 0, 1.4, 0.12, 0.5, P.snow);
      g.ball(0.5, 0.1, 0.3, 0.4, P.moss, { detail: 0, sy: 0.3 });
      break;
    case 'ragstake': // rags on a stake: shows which way the wind blows
      g.at(x, y, z, r, s);
      g.cyl(0, 0, 0, 0.06, 0.05, 2.2, 4, P.wood);
      g.wind(0.9, 1.6);
      g.box(0.35, 1.95, 0, 0.6, 0.18, 0.03, P.rag);
      g.box(0.3, 1.7, 0, 0.5, 0.14, 0.03, P.rag2);
      g.wind(0);
      break;
    case 'bothy': // a stone hut with a turf roof
      g.at(x, y, z, r, s);
      g.box(0, 0.9, 0, 3.2, 1.8, 2.4, P.stone);
      for (const [bx, by, bz] of [[-1.5, 0.3, 1.1], [1.5, 0.35, 1.1], [-1.5, 0.3, -1.1], [1.5, 0.3, -1.1], [-1.55, 1.1, 1.05], [1.55, 1.15, 1.05]]) g.ball(bx, by, bz, 0.34, P.stoneDark, { detail: 0, jitter: 0.25 });
      g.roof(0, 1.8, 0, 3.7, 3.0, 1.15, P.moss);
      // snow lying along the ridge, not through it
      g.box(0, 2.96, 0, 3.5, 0.14, 0.5, P.snow);
      // the chimney (the scene sends smoke up it), the door standing open on firelight, a lit window
      g.box(1.15, 2.7, -0.45, 0.55, 1.5, 0.55, P.stoneDark);
      g.box(-0.45, 0.72, 1.21, 0.95, 1.44, 0.08, P.wood);
      g.glow(1).box(-0.45, 0.66, 1.24, 0.7, 1.26, 0.06, shade(P.ember, 0.85)).glow(0);
      g.box(-1.1, 0.68, 1.5, 0.08, 1.24, 0.62, P.plank, 0.5);
      g.box(0.85, 1.05, 1.21, 0.7, 0.62, 0.08, P.wood);
      g.glow(1).box(0.85, 1.05, 1.24, 0.5, 0.42, 0.06, P.rag2).glow(0);
      // split logs by the door
      for (let i = 0; i < 5; i++) g.cyl(1.95, 0.02 + (i % 2) * 0.24, 0.7 - i * 0.24, 0.13, 0.13, 0.26, 5, i % 2 ? P.plank : P.wood);
      break;
    case 'scree': // rubble from the last fall: a few broken stones
      g.at(x, y, z, r, s);
      for (let i = 0; i < 5; i++) {
        const a = i * 2.4, d = 0.25 + i * 0.16, q = 0.13 + ((i * 7) % 5) * 0.045;
        g.ball(Math.cos(a) * d, q * 0.3, Math.sin(a) * d, q, i % 3 ? P.stone : P.stoneDark, { detail: 0, jitter: 0.3, sy: 0.7 });
      }
      break;
    case 'rocksign': // a board on a stake: stones falling
      g.at(x, y, z, r, s);
      g.cyl(0, 0, 0, 0.08, 0.07, 1.9, 5, P.wood);
      g.box(0, 1.75, 0.08, 1.15, 0.95, 0.08, P.rag2);
      g.box(0, 2.25, 0.08, 1.25, 0.1, 0.12, P.wood);
      g.box(0, 1.27, 0.08, 1.25, 0.1, 0.12, P.wood);
      g.ball(-0.25, 1.98, 0.15, 0.13, P.coal, { detail: 0 });
      g.ball(0.1, 1.8, 0.15, 0.16, P.coal, { detail: 0 });
      g.ball(0.33, 1.52, 0.15, 0.12, P.coal, { detail: 0 });
      break;
    case 'climber': // a climber who never came down, frozen where they sat
      g.at(x, y, z, r, s);
      g.box(0, 0.35, 0, 0.55, 0.7, 0.45, P.cloth);
      g.ball(0, 0.85, 0.05, 0.2, P.frost, { detail: 0 });
      g.box(0, 0.12, 0.45, 0.4, 0.2, 0.6, shade(P.cloth, 0.8));
      g.ball(0, 0.6, 0, 0.55, P.snow, { detail: 0, jitter: 0.3, sy: 0.6 });
      g.cyl(0.4, 0, 0.1, 0.04, 0.04, 1.3, 4, P.wood, { tipX: -0.2 });
      break;
    case 'nest': // the raven's nest on the Eyrie
      g.at(x, y, z, r, s);
      g.ball(0, 0.4, 0, 0.6, P.stoneDark, { detail: 0, jitter: 0.3, sy: 0.7 });
      g.cyl(0, 0.75, 0, 0.55, 0.45, 0.25, 8, P.wood, { top: false });
      g.ball(0.15, 0.9, 0.1, 0.12, P.black, { detail: 0 });
      break;
    case 'footbridge': { // planks over the beck, s = length, r = heading
      g.at(x, y, z, r, 1);
      const L = s;
      g.box(0, 0.35, 0, 1.6, 0.12, L, P.plank);
      g.box(-0.8, 0.7, 0, 0.08, 0.08, L, P.wood);
      g.box(0.8, 0.7, 0, 0.08, 0.08, L, P.wood);
      for (const zz of [-L / 2, 0, L / 2]) { g.box(-0.8, 0.35, zz, 0.1, 0.7, 0.1, P.wood); g.box(0.8, 0.35, zz, 0.1, 0.7, 0.1, P.wood); }
      break;
    }
    case 'waterfall': // the Hag's Fall: white water down a rock face
      g.at(x, y, z, r, s);
      g.box(0, 2.5, -0.3, 3.2, 5, 0.8, P.stoneDark);
      g.box(0, 2.4, 0.15, 1.4, 4.8, 0.08, P.foam);
      g.ball(0, 0.2, 0.8, 1.1, P.foam, { detail: 0, jitter: 0.3, sy: 0.3 });
      break;
    case 'beckwater': // a 4 m stretch of the beck, s = half-width, r = heading
      g.at(x, y + 0.05, z, r, 1);
      g.box(0, 0, 0, s * 2, 0.04, 4.3, P.water, 0, 0.02);
      break;
    case 'tarnwater':
      g.at(x, y + 0.04, z, 0, 1).cyl(0, 0, 0, s, s, 0.04, 14, P.water);
      break;
    case 'tarnice':
      g.at(x, y + 0.05, z, 0, 1).cyl(0, 0, 0, s, s, 0.06, 14, P.ice);
      break;
    default:
      return false;
  }
  g.at();
  return true;
}
