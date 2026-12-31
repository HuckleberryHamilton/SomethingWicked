// @ts-check
// What the shard's snapshots look like on the wire. buildSnapshot (protocol.js)
// still describes everything a client may know; here each one is cut down to
// what changed since the last one this client was sent, packed small, and put
// back together on the other side. The game on both ends sees whole snapshots.
//
// The socket is ordered and loses nothing, so "what this client has" is simply
// what was last sent. A snapshot the shard decides not to send (a slow line)
// is never encoded, and the next one carries its changes too.
import { Writer, Reader, present } from './pack.js';
import { DT } from './constants.js';
import { S } from './protocol.js';

/** First byte of a packed message, server to client. */
export const W = { SNAP: 1, TOWN: 2, MSG: 3, FORGET: 4 };
/** First byte of a packed message, client to server. */
export const MOVE = 1;

const r1 = (v) => Math.round(v * 10) / 10;
const r2 = (v) => Math.round(v * 100) / 100;

// ── what changed in a tree ─────────────────────────────────────────

const D = { SAME: 0, SET: 1, OBJ: 2, ARR: 3, DEL: 4 };
const isObj = (v) => v !== null && typeof v === 'object';

/** The value as JSON would carry it, copied, so later changes in the sim don't reach it. */
function keep(v) {
  if (typeof v === 'number') return Number.isFinite(v) ? v + 0 : null; // + 0: JSON has no -0
  if (!isObj(v)) return present(v) ? v : null;
  if (Array.isArray(v)) return v.map(keep);
  /** @type {Record<string, any>} */ const o = {};
  for (const k in v) if (present(v[k])) o[k] = keep(v[k]);
  return o;
}

/**
 * How `next` differs from `was` (which is always something keep() made), or
 * null when it does not. A new part is kept whole; an object or list that only
 * changed inside names what changed.
 * @returns {null | {d:number, v?:any, len?:number, at?:any[], sub?:any[]}}
 */
function diff(was, next) {
  if (was === next) return null;
  if (!isObj(was) || !isObj(next)) {
    if (!isObj(next) && was === keep(next)) return null;
    return { d: D.SET, v: keep(next) };
  }
  const list = Array.isArray(next);
  if (Array.isArray(was) !== list) return { d: D.SET, v: keep(next) };
  /** @type {any[]} */ const ch = [];
  /** @type {any[]} */ const sub = [];
  if (list) {
    for (let i = 0; i < next.length; i++) {
      const c = i < was.length ? diff(was[i], next[i]) : { d: D.SET, v: keep(next[i]) };
      if (c) { ch.push(i); sub.push(c); }
    }
    if (!ch.length && was.length === next.length) return null;
    // mostly new: cheaper whole
    if (ch.length > 2 && ch.length * 2 > next.length) return { d: D.SET, v: keep(next) };
    return { d: D.ARR, len: next.length, at: ch, sub };
  }
  for (const k in was) if (!present(next[k])) { ch.push(k); sub.push(GONE); }
  for (const k in next) {
    const v = next[k];
    if (!present(v)) continue;
    const c = k in was ? diff(was[k], v) : { d: D.SET, v: keep(v) };
    if (c) { ch.push(k); sub.push(c); }
  }
  return ch.length ? { d: D.OBJ, at: ch, sub } : null;
}
const GONE = { d: D.DEL };

/** Write one change and return what the other side then has. */
function writeChange(w, was, c) {
  w.u8(c.d);
  if (c.d === D.SET) { w.value(c.v); return c.v; }
  const n = c.at.length;
  if (c.d === D.ARR) {
    w.uint(c.len); w.uint(n);
    const out = was.slice(0, c.len);
    for (let i = 0, last = 0; i < n; i++) { const j = c.at[i]; w.uint(j - last); last = j; out[j] = writeChange(w, was[j], c.sub[i]); }
    return out;
  }
  w.uint(n);
  /** @type {Record<string, any>} */ const out = { ...was };
  for (let i = 0; i < n; i++) {
    const k = c.at[i];
    w.str(k);
    if (c.sub[i] === GONE) { w.u8(D.DEL); delete out[k]; } else out[k] = writeChange(w, was[k], c.sub[i]);
  }
  return out;
}

/**
 * Write how `next` differs from `was` and return what the other side now has
 * (parts that did not change are the same objects as before).
 * @param {Writer} w @param {any} was @param {any} next
 */
export function writeDelta(w, was, next) {
  const c = diff(was, next);
  if (!c) { w.u8(D.SAME); return was; }
  return writeChange(w, was, c);
}

/** Read what writeDelta wrote. @param {Reader} r @param {any} was */
export function readDelta(r, was) {
  switch (r.u8()) {
    case D.SAME: return was;
    case D.SET: return r.value();
    case D.OBJ: {
      if (!isObj(was)) throw new RangeError('no such part');
      const out = { ...was };
      for (let n = r.uint(); n > 0; n--) {
        const k = String(r.value());
        if (r.b[r.n] === D.DEL) { r.n++; delete out[k]; } else out[k] = readDelta(r, was[k]);
      }
      return out;
    }
    case D.ARR: {
      if (!Array.isArray(was)) throw new RangeError('no such part');
      const len = r.uint(), out = was.slice(0, len);
      let at = 0;
      for (let n = r.uint(); n > 0; n--) { at += r.uint(); out[at] = readDelta(r, was[at]); }
      return out;
    }
  }
  throw new RangeError('unknown change');
}

// ── clocks ─────────────────────────────────────────────────────────

/** What a clock may be off by before it is sent again: rounding, never more than one step. By decimal places. */
const SLACK = [1.01, 0.11, 0.06];
const ROUND = [Math.round, r1, r2];
const DOWN = 1, UP = -1;
/** A count-up began in the past, maybe before the valley's clock did: keep its moment above zero. */
const BEGAN = 1000;
/** Your own seconds left, to a tenth. */
const TENTHS = ['bg', 'vl', 'aim', 'ws', 'oa', 'emp', 'mn', 'ir', 'qk', 'lc', 'bk', 'se', 'dg', 'rec', 'drc', 'fut'];

/** The list with one member changed; the list itself when it would be the same. */
const put = (list, i, v) => { if (list[i] === v) return list; const c = list.slice(); c[i] = v; return c; };

/**
 * Numbers that only follow the clock: seconds left on a cooldown, a channel
 * filling. Each is sent as the moment it runs out (or began), once, and the
 * client reads its own clock. A zero stays a zero, so "ready" is exact.
 * Copies the tree with f(value, what was there, direction, places) in place of each.
 */
function clocks(tree, was, f) {
  const me = { ...tree.me }, m = was?.me, se = { ...tree.obj.se }, q = was?.obj.se;
  for (const k of TENTHS) if (me[k]) me[k] = f(me[k], m?.[k], DOWN, 1);
  if (me.gat) me.gat = f(me.gat, m?.gat, UP, 2);
  if (me.wnd) me.wnd = f(me.wnd, m?.wnd, DOWN, 0);
  if (me.bcl) me.bcl = f(me.bcl, m?.bcl, DOWN, 0);
  me.cds = me.cds.map((v, i) => f(v, m?.cds[i], DOWN, 1));
  const inside = (list, old, i, places) => list?.map((e, j) => (e[i] ? put(e, i, f(e[i], old?.[j]?.[i], DOWN, places)) : e));
  me.sp = inside(me.sp, m?.sp, 1, 1);
  if (me.gu) me.gu = inside(me.gu, m?.gu, 5, 1);
  if (me.fi) me.fi = inside(me.fi, m?.fi, 3, 0);
  se.left = f(se.left, q?.left, DOWN, 0);
  se.rl = f(se.rl, q?.rl, DOWN, 0);
  if (se.cal) se.cal = put(se.cal, 5, f(se.cal[5], q?.cal?.[5], DOWN, 0));
  if (se.rn) se.rn = se.rn.map((v, i) => f(v, q?.rn?.[i], DOWN, 0));
  const lr = inside(inside(tree.obj.lr, was?.obj.lr, 4, 0), was?.obj.lr, 6, 0);
  return { ...tree, me, obj: { ...tree.obj, lr, se } };
}

const read = (end, now, dir, places) => (end > 0 ? Math.max(0, ROUND[places](dir > 0 ? end - now : now - (end - BEGAN))) : end);

/** Seconds to moments, keeping the moment already sent while it still tells the time. */
const stopClocks = (tree, was, now) => clocks(tree, was, (v, old, dir, places) => {
  if (!(v > 0)) return v;
  if (old > 0) {
    const shown = read(old, now, dir, places);
    if (shown > 0 && Math.abs(shown - v) <= SLACK[places]) return old;
  }
  return r2(dir > 0 ? now + v : now - v + BEGAN);
});

/** Moments back to seconds. */
const readClocks = (tree, now) => clocks(tree, null, (end, _, dir, places) => read(end, now, dir, places));

// ── bodies ─────────────────────────────────────────────────────────

/** Facing in 256 steps of a circle: 1.4 degrees each, eased on screen. */
const TURN = Math.PI * 2 / 256;
const packRot = (a) => Math.round(a / TURN) & 255;
const openRot = (q) => (q > 128 ? q - 256 : q) * TURN;
const cm = (v) => Math.round(v * 100);

/** What changed about one body, in the low four bits of its header; the rest is how far its slot is from the last one's. */
const B = { POS: 1, ROT: 2, STATE: 4, LOOK: 8 };
/** Everything about a body that rarely changes: kind, level and what the kind keeps in the last places. */
const lookOf = (e) => [e[1], e[7], e[8], e[9], e[10]];

function sameLook(l, e) {
  if (l[1] !== e[7] || l[2] !== e[8] || l[3] !== (e[9] ?? null)) return false;
  const a = l[4], b = e[10];
  if (!a || !b) return !a && !b;
  for (let i = 0; i < b.length; i++) if (a[i] !== b[i]) return false;
  return true;
}

/** One axis of a step: a byte, or -128 and the whole of it. */
function writeStep(w, d) {
  if (d > -128 && d < 128) w.i8(d);
  else { w.i8(-128); w.int(d); }
}
function readStep(r) { const d = r.i8(); return d === -128 ? r.int() : d; }

// ── events ─────────────────────────────────────────────────────────

/** Events nobody's screen uses. */
const UNUSED = new Set(['rested', 'daily_day']);

/**
 * An event as this client needs it: without the routing, with places to the
 * decimetre, and null when the client would only throw it away.
 * @param {any} ev @param {number} you
 */
export function trimEvent(ev, you) {
  if (UNUSED.has(ev.e)) return null;
  // only your own misses, heals and casts are shown
  if ((ev.e === 'miss' || ev.e === 'cast') && ev.id !== you) return null;
  if (ev.e === 'heal' && (ev.id !== you || ev.amt < 5)) return null;
  // someone's life was written down: the ledger is asked for when it is opened
  if (ev.e === 'memorial') return { e: 'memorial' };
  /** @type {Record<string, any>} */ const o = {};
  for (const k in ev) {
    if (k === 'to' || k === 'all' || k === 'only') continue;
    const v = ev[k];
    if (v === undefined || v === false) continue;
    o[k] = typeof v !== 'number' || Number.isInteger(v) ? v : k === 'x' || k === 'z' || k === 'sx' || k === 'sz' ? r1(v) : r2(v);
  }
  return o;
}

// ── the two ends ───────────────────────────────────────────────────

/** What a snapshot may carry besides bodies. */
const P = { TREE: 1, EV: 2, NODES: 4, META: 8, DVS: 16, DY: 32, INV: 64, CLOCK: 128 };

/** The shard's end of one connection. */
export class SnapEncoder {
  constructor() {
    this.w = new Writer();
    this.tick = 0; this.time = -1;
    /** @type {any} */ this.tree = null;
    /** @type {any} */ this.inv = null;
    /** @type {any} */ this.town = {};
    this.townText = '';
    /** @type {Set<number>} */ this.nodes = new Set();
    /** bodies the client has, by slot @type {(null | {id:number, x:number, z:number, rot:number, hp:any, fl:number, look:any[], seen:number})[]} */
    this.slots = [];
    /** @type {Map<number, number>} */ this.byId = new Map();
    this.n = 0;
    // where new bodies are measured from: your own heir, as last sent
    this.ox = 0; this.oz = 0;
  }

  /** Start a message. A long session meets a lot of names: now and then both ends start their lists over. */
  begin(kind) {
    const w = this.w;
    if (w.full) { w.u8(W.FORGET); w.forget(); }
    w.u8(kind);
    return w;
  }

  /** @param {any} snap from buildSnapshot @returns {Uint8Array} */
  snap(snap) {
    this.n++;
    const own = snap.ents.find((e) => e[0] === snap.you);
    let me = snap.me;
    // your own place is in the list of bodies already
    if (own && own[2] === me.x && own[3] === me.z) { const { x, z, ...rest } = me; void x; void z; me = rest; }
    const now = snap.time;
    const tree = stopClocks({ you: snap.you, me, party: snap.party, obj: snap.obj }, this.tree, now);
    const ev = [];
    for (const e of snap.ev) { const t = trimEvent(e, snap.you); if (t) ev.push(t); }
    const down = [], up = [];
    const nodes = new Set(snap.nodes);
    for (const id of nodes) if (!this.nodes.has(id)) down.push(id);
    for (const id of this.nodes) if (!nodes.has(id)) up.push(id);
    let has = 0;
    const treeCh = diff(this.tree, tree), invCh = snap.inv ? diff(this.inv, snap.inv) : null;
    if (treeCh) has |= P.TREE;
    if (ev.length) has |= P.EV;
    if (down.length || up.length) has |= P.NODES;
    for (const k in snap.meta) { void k; has |= P.META; break; }
    if (snap.dvs) has |= P.DVS;
    if (snap.dy) has |= P.DY;
    if (invCh) has |= P.INV;
    const dt = snap.tick - this.tick;
    if (r2(this.time + dt * DT) !== now) has |= P.CLOCK;

    const w = this.begin(W.SNAP);
    w.u8(has);
    w.uint(dt);
    if (has & P.CLOCK) w.value(now);
    this.tick = snap.tick; this.time = now;
    if (treeCh) this.tree = writeChange(w, this.tree, treeCh);
    this.bodies(snap.ents);
    if (own) { this.ox = cm(own[2]); this.oz = cm(own[3]); }
    if (has & P.META) w.value(snap.meta);
    if (has & P.NODES) {
      for (const list of [down, up]) { w.uint(list.length); for (const id of list) w.uint(id); }
      this.nodes = nodes;
    }
    if (has & P.DVS) w.value(snap.dvs);
    if (has & P.DY) w.value(snap.dy);
    if (invCh) this.inv = writeChange(w, this.inv, invCh);
    if (has & P.EV) { w.uint(ev.length); for (const e of ev) w.value(e); }
    return w.take();
  }

  /** Who left, who changed, who came. */
  bodies(ents) {
    const w = this.w, slots = this.slots;
    const fresh = [];
    for (const e of ents) {
      const i = this.byId.get(e[0]);
      if (i === undefined) fresh.push(e);
      else { const s = /** @type {any} */ (slots[i]); s.seen = this.n; s.e = e; }
    }
    const left = [];
    for (let i = 0; i < slots.length; i++) { const s = slots[i]; if (s && s.seen !== this.n) left.push(i); }
    w.uint(left.length);
    let last = -1;
    for (const i of left) { w.uint(i - last - 1); last = i; this.byId.delete(/** @type {any} */ (slots[i]).id); slots[i] = null; }

    last = -1;
    for (let i = 0; i < slots.length; i++) {
      const s = /** @type {any} */ (slots[i]);
      if (!s) continue;
      const e = s.e;
      s.e = null;
      const x = cm(e[2]), z = cm(e[3]), rot = packRot(e[4]);
      let m = 0;
      if (x !== s.x || z !== s.z) m |= B.POS;
      if (rot !== s.rot) m |= B.ROT;
      if (e[5] !== s.hp || e[6] !== s.fl) m |= B.STATE;
      if (!sameLook(s.look, e)) m |= B.LOOK;
      if (!m) continue;
      const gap = i - last - 1;
      last = i;
      // 0 closes the list, so a header is never 0 (m is not)
      if (gap < 15) w.u8(m | gap << 4);
      else { w.u8(m | 240); w.uint(gap - 15); }
      if (m & B.POS) { writeStep(w, x - s.x); writeStep(w, z - s.z); s.x = x; s.z = z; }
      if (m & B.ROT) { w.u8(rot); s.rot = rot; }
      if (m & B.STATE) { w.value(e[5]); w.uint((e[6] ^ s.fl) >>> 0); s.hp = e[5]; s.fl = e[6]; }
      if (m & B.LOOK) { const look = lookOf(e); w.value(look); s.look = keep(look); }
    }
    w.u8(0);

    w.uint(fresh.length);
    let at = 0;
    for (const e of fresh) {
      const x = cm(e[2]), z = cm(e[3]), rot = packRot(e[4]), look = lookOf(e);
      w.uint(e[0]);
      w.int(x - this.ox); w.int(z - this.oz);
      w.u8(rot);
      w.value(e[5]); w.uint(e[6]);
      w.value(look);
      while (slots[at]) at++;
      slots[at] = { id: e[0], x, z, rot, hp: e[5], fl: e[6], look: keep(look), seen: this.n };
      this.byId.set(e[0], at);
    }
  }

  /**
   * Everyone's homes, or null when this client already has them just so.
   * @param {any} msg from townData @param {string} text the same as JSON, to compare cheaply
   */
  towns(msg, text) {
    if (text === this.townText) return null;
    this.townText = text;
    const w = this.begin(W.TOWN);
    this.town = writeDelta(w, this.town, Object.fromEntries(msg.homes.map((h) => [h.id, h])));
    return w.take();
  }

  /** Any other message, whole. */
  msg(m) { const w = this.begin(W.MSG); w.value(m); return w.take(); }
}

/**
 * The client's end of one connection. Throws on bytes that make no sense. Parts
 * of a snapshot that did not change are the same objects in the next one: read
 * them, never change them.
 */
export class SnapDecoder {
  constructor() {
    this.r = new Reader();
    this.tick = 0; this.time = -1;
    /** @type {any} */ this.tree = null;
    /** @type {any} */ this.inv = null;
    /** @type {any} */ this.town = {};
    /** @type {Set<number>} */ this.nodes = new Set();
    /** @type {any[]} */ this.slots = [];
    this.ox = 0; this.oz = 0;
  }

  /** @param {ArrayBuffer|Uint8Array} data @returns {any} a message shaped as buildSnapshot, townData or the server made it */
  open(data) {
    const r = this.r;
    r.open(data);
    let t = r.u8(), m;
    if (t === W.FORGET) { r.forget(); t = r.u8(); }
    if (t === W.SNAP) m = this.snap();
    else if (t === W.TOWN) { this.town = readDelta(r, this.town); m = { t: S.TOWN, homes: Object.values(this.town) }; }
    else if (t === W.MSG) m = r.value();
    else throw new RangeError('unknown message');
    if (!r.done) throw new RangeError('bytes left over');
    return m;
  }

  snap() {
    const r = this.r, has = r.u8();
    const dt = r.uint();
    this.tick += dt;
    this.time = has & P.CLOCK ? r.value() : r2(this.time + dt * DT);
    if (has & P.TREE) this.tree = readDelta(r, this.tree);
    const now = this.time;
    const { you, me, party, obj } = readClocks(this.tree, now);
    /** @type {Record<string, any>} */
    const snap = { t: S.SNAP, tick: this.tick, time: now, you, me: { ...me }, ents: this.bodies(), meta: {}, party, obj, nodes: null, ev: [] };
    const own = snap.ents.find((e) => e[0] === you);
    if (own) {
      this.ox = cm(own[2]); this.oz = cm(own[3]);
      if (me.x === undefined) { snap.me.x = own[2]; snap.me.z = own[3]; }
    }
    if (has & P.META) snap.meta = r.value();
    if (has & P.NODES) {
      for (let n = r.uint(); n > 0; n--) this.nodes.add(r.uint());
      for (let n = r.uint(); n > 0; n--) this.nodes.delete(r.uint());
    }
    snap.nodes = [...this.nodes];
    if (has & P.DVS) snap.dvs = r.value();
    if (has & P.DY) snap.dy = r.value();
    if (has & P.INV) snap.inv = this.inv = readDelta(r, this.inv);
    if (has & P.EV) for (let n = r.uint(); n > 0; n--) snap.ev.push(r.value());
    return snap;
  }

  bodies() {
    const r = this.r, slots = this.slots;
    let last = -1;
    for (let n = r.uint(); n > 0; n--) { last += r.uint() + 1; slots[last] = null; }
    last = -1;
    for (let h = r.u8(); h; h = r.u8()) {
      const gap = h >> 4;
      last += 1 + (gap < 15 ? gap : 15 + r.uint());
      const s = slots[last];
      if (!s) throw new RangeError('no such body');
      if (h & B.POS) { s.x += readStep(r); s.z += readStep(r); }
      if (h & B.ROT) s.rot = r.u8();
      if (h & B.STATE) { s.hp = r.value(); s.fl ^= r.uint(); }
      if (h & B.LOOK) s.look = r.value();
    }
    let at = 0;
    for (let n = r.uint(); n > 0; n--) {
      const s = { id: r.uint(), x: this.ox + r.int(), z: this.oz + r.int(), rot: r.u8(), hp: r.value(), fl: r.uint(), look: r.value() };
      while (slots[at]) at++;
      slots[at] = s;
    }
    const ents = [];
    for (const s of slots) {
      if (!s) continue;
      const [kind, level, extra, wk, gl] = s.look;
      ents.push([s.id, kind, s.x / 100, s.z / 100, openRot(s.rot), s.hp, s.fl, level, extra, wk ?? undefined, gl ?? undefined]);
    }
    return ents;
  }
}

/** Is this 'in' message only a stick, saying nothing its three bytes would not? @param {any} m */
export function isMove(m) {
  let n = 0;
  for (const k in m) { void k; n++; }
  return m.t === 'in' && n === 4 && typeof m.mx === 'number' && typeof m.mz === 'number' && m.act === (m.mx || m.mz ? 1 : 0);
}

/** A stick held (mx, mz each -1 to 1), as three bytes. */
export function packMove(mx, mz) {
  return new Uint8Array([MOVE, Math.round(mx * 100) & 255, Math.round(mz * 100) & 255]);
}
/** The stick a packed move holds, as the 'in' message it stands for, or null. @param {Uint8Array} b */
export function openMove(b) {
  if (b.length !== 3 || b[0] !== MOVE) return null;
  const mx = ((b[1] << 24) >> 24) / 100, mz = ((b[2] << 24) >> 24) / 100;
  return { t: 'in', mx, mz, act: mx || mz ? 1 : 0 };
}
