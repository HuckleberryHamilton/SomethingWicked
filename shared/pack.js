// @ts-check
// A small binary writer and reader for plain JSON-like values, made for one
// ordered, reliable stream (a WebSocket). Both ends remember what has already
// crossed: a short string is sent once and is a number from then on, and so is
// the list of keys an object has. Decimals with one or two places travel as
// whole numbers. Anything JSON can carry comes out the same on the other side.

/** Longest string worth remembering; chat lines and tales are sent as they are. */
const LEARN_LEN = 32;
/** How many strings and object shapes one stream remembers. Later ones are sent in full until forget(). */
const MAX_STRINGS = 4096, MAX_SHAPES = 1024;
const MAX_INT = 2 ** 30;

// one byte says what follows. 0-127 is that whole number, 128-191 the first 64
// strings, 192-223 the first 32 object shapes.
const STR0 = 128, SHAPE0 = 192;
const T = { NULL: 224, TRUE: 225, FALSE: 226, POS: 227, NEG: 228, DEC1: 229, DEC2: 230, F64: 231, NEW: 232, TEXT: 233, STR: 234, ARR: 235, SHAPE: 236, NEWSHAPE: 237, MAP: 238 };

const enc = new TextEncoder(), dec = new TextDecoder('utf-8', { ignoreBOM: true });

export class Writer {
  constructor() {
    this.b = new Uint8Array(4096);
    this.v = new DataView(this.b.buffer);
    this.n = 0;
    /** @type {Map<string, number>} */ this.strings = new Map();
    /** @type {Map<string, number>} */ this.shapes = new Map();
  }

  /** Getting near the most it can remember. */
  get full() { return this.strings.size > MAX_STRINGS * 0.75 || this.shapes.size > MAX_SHAPES * 0.75; }
  /** Start the lists over. The reader must do the same at the same place. */
  forget() { this.strings.clear(); this.shapes.clear(); }

  /** What was written since the last take, as its own copy. */
  take() { const out = this.b.slice(0, this.n); this.n = 0; return out; }

  room(k) {
    if (this.n + k <= this.b.length) return;
    const b = new Uint8Array(Math.max(this.b.length * 2, this.n + k));
    b.set(this.b.subarray(0, this.n));
    this.b = b;
    this.v = new DataView(b.buffer);
  }

  u8(x) { this.room(1); this.b[this.n++] = x; }
  i8(x) { this.u8(x & 255); }

  /** A whole number from 0 to 2^32-1, 7 bits to the byte. */
  uint(x) {
    this.room(5);
    while (x > 127) { this.b[this.n++] = (x & 127) | 128; x >>>= 7; }
    this.b[this.n++] = x;
  }

  /** A whole number of either sign (within 2^30), small ones short. */
  int(x) { this.uint(((x << 1) ^ (x >> 31)) >>> 0); }

  utf8(s) {
    // at most three bytes to a UTF-16 unit
    this.room(s.length * 3 + 5);
    const at = this.n, head = s.length < 43 ? 1 : 5;
    const len = enc.encodeInto(s, this.b.subarray(at + head)).written;
    if (head === 1) { this.b[at] = len; this.n = at + 1 + len; return; }
    this.uint(len);
    this.b.copyWithin(this.n, at + head, at + head + len);
    this.n += len;
  }

  /** @param {string} s */
  str(s) {
    const i = this.strings.get(s);
    if (i !== undefined) {
      if (i < 64) this.u8(STR0 + i);
      else { this.u8(T.STR); this.uint(i); }
      return;
    }
    const learn = s.length <= LEARN_LEN && this.strings.size < MAX_STRINGS;
    this.u8(learn ? T.NEW : T.TEXT);
    this.utf8(s);
    if (learn) this.strings.set(s, this.strings.size);
  }

  /** @param {number} x */
  num(x) {
    if (!Number.isFinite(x)) { this.u8(T.NULL); return; }
    if (Number.isInteger(x) && Math.abs(x) < MAX_INT) {
      if (x >= 0 && x < 128) this.u8(x);
      else if (x >= 0) { this.u8(T.POS); this.uint(x); }
      else { this.u8(T.NEG); this.uint(-x); }
      return;
    }
    if (Math.abs(x) < 1e7) {
      let n = Math.round(x * 10);
      if (n / 10 === x) { this.u8(T.DEC1); this.int(n); return; }
      n = Math.round(x * 100);
      if (n / 100 === x) { this.u8(T.DEC2); this.int(n); return; }
    }
    this.u8(T.F64);
    this.room(8);
    this.v.setFloat64(this.n, x);
    this.n += 8;
  }

  /** Any plain value, read the way JSON would: an undefined member is left out. */
  value(x) {
    switch (typeof x) {
      case 'number': this.num(x); return;
      case 'string': this.str(x); return;
      case 'boolean': this.u8(x ? T.TRUE : T.FALSE); return;
      case 'object': break;
      default: this.u8(T.NULL); return;
    }
    if (x === null) { this.u8(T.NULL); return; }
    if (Array.isArray(x)) {
      this.u8(T.ARR);
      this.uint(x.length);
      for (let i = 0; i < x.length; i++) this.value(x[i]);
      return;
    }
    const keys = [];
    for (const k in x) if (present(x[k])) keys.push(k);
    const sig = keys.join('\n');
    const i = this.shapes.get(sig);
    if (i !== undefined) {
      if (i < 32) this.u8(SHAPE0 + i);
      else { this.u8(T.SHAPE); this.uint(i); }
      for (const k of keys) this.value(x[k]);
      return;
    }
    const learn = this.shapes.size < MAX_SHAPES;
    if (learn) this.shapes.set(sig, this.shapes.size);
    this.u8(learn ? T.NEWSHAPE : T.MAP);
    this.uint(keys.length);
    for (const k of keys) this.str(k);
    for (const k of keys) this.value(x[k]);
  }
}

/** Would JSON keep this member of an object? */
export const present = (v) => v !== undefined && typeof v !== 'function';

export class Reader {
  constructor() {
    /** @type {Uint8Array} */ this.b = new Uint8Array(0);
    this.v = new DataView(this.b.buffer);
    this.n = 0;
    /** @type {string[]} */ this.strings = [];
    /** @type {string[][]} */ this.shapes = [];
  }

  /** @param {ArrayBuffer|Uint8Array} data */
  open(data) {
    this.b = data instanceof Uint8Array ? data : new Uint8Array(data);
    this.v = new DataView(this.b.buffer, this.b.byteOffset, this.b.byteLength);
    this.n = 0;
  }

  forget() { this.strings.length = 0; this.shapes.length = 0; }

  get done() { return this.n >= this.b.length; }

  u8() {
    if (this.n >= this.b.length) throw new RangeError('message cut short');
    return this.b[this.n++];
  }
  i8() { return (this.u8() << 24) >> 24; }

  uint() {
    let x = 0, k = 1;
    for (let i = 0; i < 5; i++) {
      const c = this.u8();
      x += (c & 127) * k;
      if (c < 128) return x;
      k *= 128;
    }
    throw new RangeError('number too long');
  }

  int() { const x = this.uint(); return (x >>> 1) ^ -(x & 1); }

  utf8() {
    const len = this.uint();
    if (this.n + len > this.b.length) throw new RangeError('message cut short');
    const s = dec.decode(this.b.subarray(this.n, this.n + len));
    this.n += len;
    return s;
  }

  /** @returns {any} */
  value() {
    const t = this.u8();
    if (t < STR0) return t;
    if (t < SHAPE0) return this.known(t - STR0);
    if (t < T.NULL) return this.members(this.shape(t - SHAPE0));
    switch (t) {
      case T.NULL: return null;
      case T.TRUE: return true;
      case T.FALSE: return false;
      case T.POS: return this.uint();
      case T.NEG: return -this.uint();
      case T.DEC1: return this.int() / 10;
      case T.DEC2: return this.int() / 100;
      case T.F64: { if (this.n + 8 > this.b.length) throw new RangeError('message cut short'); const x = this.v.getFloat64(this.n); this.n += 8; return x; }
      case T.NEW: { const s = this.utf8(); this.strings.push(s); return s; }
      case T.TEXT: return this.utf8();
      case T.STR: return this.known(this.uint());
      case T.ARR: { const n = this.uint(), a = []; for (let i = 0; i < n; i++) a.push(this.value()); return a; }
      case T.SHAPE: return this.members(this.shape(this.uint()));
      case T.NEWSHAPE: case T.MAP: {
        const n = this.uint(), keys = [];
        for (let i = 0; i < n; i++) keys.push(String(this.value()));
        if (t === T.NEWSHAPE) this.shapes.push(keys);
        return this.members(keys);
      }
    }
    throw new RangeError('unknown tag ' + t);
  }

  known(i) { if (i >= this.strings.length) throw new RangeError('unknown string'); return this.strings[i]; }
  shape(i) { if (i >= this.shapes.length) throw new RangeError('unknown shape'); return this.shapes[i]; }
  members(keys) { /** @type {Record<string, any>} */ const o = {}; for (const k of keys) o[k] = this.value(); return o; }
}
