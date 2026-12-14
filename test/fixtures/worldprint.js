// @ts-check
// Fingerprint of everything buildWorld(seed) places, for checking that a map
// change left the old valley exactly where it was (rev10: flanks, passes and
// caves were added on their own random streams).
import { createHash } from 'node:crypto';

const r1 = (v) => Math.round(v * 10) / 10;
const h = (v) => createHash('sha256').update(JSON.stringify(v)).digest('hex').slice(0, 16);

/** Far enough from every cave mouth that rev12's clearing can't touch it. */
export const MOUTH_REACH = 60;
/** @param {any} w @param {{x:number,z:number}} p */
const farFromMouths = (w, p) => (w.caves || []).every((n) => n.mouths.every((m) => Math.hypot(p.x - m.x, p.z - m.z) > MOUTH_REACH));

/** @param {any} w world from buildWorld */
export function worldPrint(w) {
  return {
    towns: h(w.towns),
    ways: h(w.ways),
    camps: h(w.camps),
    lairs: h(w.lairs),
    landmarks: h(w.landmarks.slice(0, w.landmarksCore ?? w.landmarks.length)),
    // the valley's own lists (rev10 appends the caves', the flanks' and the passes' after these)
    nodes: h(w.nodes.slice(0, w.nodesCore ?? w.nodes.length)),
    spawns: h(w.spawns.slice(0, w.spawnsCore ?? w.spawns.length)),
    delveSites: h(w.delveSites.map((d) => [d.id, d.x, d.z, d.side])),
    blockers: h(w.blockers.slice(0, w.blockersCore ?? w.blockers.length)),
    // the valley's own props (rev10 appends new ones after these): where
    // each stands, and away from the cave mouths, its giant size too (rev12
    // cut back the giants that buried a mouth, and only those)
    props: h(w.props.slice(0, w.propsCore ?? w.props.length).map((p) => [p.k, r1(p.x), r1(p.z), r1(p.s)])),
    giants: h(w.props.slice(0, w.propsCore ?? w.props.length).filter((p) => farFromMouths(w, p)).map((p) => [p.k, r1(p.x), r1(p.z), p.g ?? 0, p.hid ?? 0])),
    trunks: h(w.trunks.slice(0, w.trunksCore ?? w.trunks.length).filter((t) => farFromMouths(w, t))),
    regions: h(w.regions.slice(0, w.regionsCore ?? w.regions.length)),
  };
}
