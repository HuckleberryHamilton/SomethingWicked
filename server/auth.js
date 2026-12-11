// @ts-check
// Player accounts: a password per player name, and a device key so a phone
// or PC stays signed in. No email and no third party: a small self-hosted
// shard has neither. Passwords are kept only as scrypt hashes; device keys
// only as SHA-256 hashes, so a copy of the save database signs nobody in.
//
// Stored in the store's meta table under "auth:<player key>":
//   { v, salt, hash, N, r, p, at, keys: [{ h, at }] }
import { scrypt, randomBytes, timingSafeEqual, createHash } from 'node:crypto';
import { PASS_MIN, PASS_MAX } from '../shared/player.js';

export { PASS_MIN, PASS_MAX };
/** Device keys kept per player; signing in on an 11th device drops the oldest. */
export const MAX_KEYS = 10;
/** A device key not used for this long stops working. */
export const KEY_TTL_MS = 180 * 24 * 3600 * 1000;
/** Production cost (about 50 ms per check on a small server). Tests pass a cheaper one. */
export const SCRYPT_COST = { N: 16384, r: 8, p: 1 };
const KEYLEN = 32;

const META = (player) => 'auth:' + player;
const sha = (s) => createHash('sha256').update(s).digest('hex');

/** @returns {Promise<Buffer>} */
function hashPass(pass, salt, c) {
  return new Promise((resolve, reject) => {
    scrypt(pass.normalize('NFC'), salt, KEYLEN, { N: c.N, r: c.r, p: c.p, maxmem: 128 * c.N * c.r * 2 + 1024 * 1024 }, (err, key) => (err ? reject(err) : resolve(key)));
  });
}

/**
 * Why a new password will not do, or '' when it is fine.
 * @param {unknown} pass @param {string} name the player name it is for
 */
export function passProblem(pass, name) {
  if (typeof pass !== 'string' || pass.length < PASS_MIN) return `Use at least ${PASS_MIN} characters.`;
  if (pass.length > PASS_MAX) return `Use at most ${PASS_MAX} characters.`;
  if (pass.trim().toLowerCase() === String(name).trim().toLowerCase()) return 'Your password cannot be your name.';
  return '';
}

export class Accounts {
  /** @param {{getMeta:(k:string)=>any, setMeta:(k:string,v:any)=>void}} store @param {{cost?:{N:number,r:number,p:number}, now?:()=>number}} [o] */
  constructor(store, o = {}) {
    this.store = store;
    this.cost = o.cost || SCRYPT_COST;
    this.now = o.now || Date.now;
  }

  /** The account record for a player key, or null when the name has no password yet. */
  get(player) {
    const r = player ? this.store.getMeta(META(player)) : null;
    return r && typeof r.hash === 'string' ? r : null;
  }

  /** Does this name already have a House on the shard (from before passwords)? */
  hasHouse(player) { return !!(player && this.store.getMeta('player:' + player)); }

  /**
   * Give a name its password. Resolves with a new device key, or null if the
   * name got a password meanwhile (two first sign-ins racing).
   */
  async create(player, pass) {
    const salt = randomBytes(16);
    const hash = await hashPass(pass, salt, this.cost);
    if (this.get(player)) return null;
    const rec = { v: 1, salt: salt.toString('hex'), hash: hash.toString('hex'), ...this.cost, at: this.now(), keys: [] };
    return this.addKey(player, rec);
  }

  /** Is this the name's password? */
  async check(player, pass) {
    const rec = this.get(player);
    if (!rec || typeof pass !== 'string' || pass.length > PASS_MAX) return false;
    const want = Buffer.from(rec.hash, 'hex');
    const got = await hashPass(pass, Buffer.from(rec.salt, 'hex'), { N: rec.N, r: rec.r, p: rec.p });
    return got.length === want.length && timingSafeEqual(got, want);
  }

  /** Sign in with a device key. Refreshes its last use. */
  useKey(player, key) {
    const rec = this.get(player);
    if (!rec || typeof key !== 'string' || !/^[a-f0-9]{64}$/.test(key)) return false;
    const h = sha(key), now = this.now();
    const k = rec.keys.find((x) => x.h === h);
    if (!k || now - k.at > KEY_TTL_MS) return false;
    // write the refresh at most once an hour: reconnects are frequent
    if (now - k.at > 3600 * 1000) { k.at = now; this.store.setMeta(META(player), rec); }
    return true;
  }

  /** A new device key for a player who just proved their password. */
  issueKey(player) {
    const rec = this.get(player);
    return rec ? this.addKey(player, rec) : null;
  }

  /** @returns {string} */
  addKey(player, rec) {
    const key = randomBytes(32).toString('hex'), now = this.now();
    rec.keys = [...(rec.keys || []).filter((k) => now - k.at <= KEY_TTL_MS), { h: sha(key), at: now }].slice(-MAX_KEYS);
    this.store.setMeta(META(player), rec);
    return key;
  }

  /** Sign one device out. */
  dropKey(player, key) {
    const rec = this.get(player);
    if (!rec || typeof key !== 'string') return;
    const h = sha(key);
    const keys = rec.keys.filter((k) => k.h !== h);
    if (keys.length !== rec.keys.length) this.store.setMeta(META(player), { ...rec, keys });
  }

  /**
   * New password: every device is signed out. Resolves with a key for the
   * device that changed it, or '' when `withKey` is false (the keeper's reset).
   */
  async setPassword(player, pass, withKey = true) {
    const salt = randomBytes(16);
    const hash = await hashPass(pass, salt, this.cost);
    const rec = { v: 1, salt: salt.toString('hex'), hash: hash.toString('hex'), ...this.cost, at: this.now(), keys: [] };
    if (withKey) return this.addKey(player, rec);
    this.store.setMeta(META(player), rec);
    return '';
  }
}

/** Failed tries per key (a name, an address) in a sliding window. */
export class Tries {
  constructor(max, windowMs, now = Date.now) {
    this.max = max;
    this.windowMs = windowMs;
    this.now = now;
    /** @type {Map<string, number[]>} */ this.m = new Map();
  }
  recent(k) {
    const t = this.now();
    const list = (this.m.get(k) || []).filter((x) => t - x < this.windowMs);
    if (list.length) this.m.set(k, list); else this.m.delete(k);
    return list;
  }
  blocked(k) { return this.recent(k).length >= this.max; }
  add(k) {
    const list = this.recent(k);
    list.push(this.now());
    this.m.set(k, list);
    if (this.m.size > 20000) this.m.clear();
  }
}
