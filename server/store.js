// @ts-check
// Persistence. Uses Node's built-in SQLite when available (zero deps), and
// falls back to atomic JSON files otherwise. Houses are small documents;
// the memorial is append-only, as epitaphs should be.
import fs from 'node:fs';
import path from 'node:path';

/**
 * Save-format upgrades. MIGRATIONS[n] turns format n-1 saves into format n,
 * given the open store (see eachHouse). Most content changes never need one:
 * shared/save.js upgrades each House as it loads. Add one only with a
 * SAVE_FORMAT bump, and a test that loads a real older save through it.
 * @type {Record<number, (store: any) => void>}
 */
export const MIGRATIONS = {};

/** Is there a migration for every step from `have` up to `want`? */
const canMigrate = (have, want, migrations) => {
  for (let n = have + 1; n <= want; n++) if (typeof migrations[n] !== 'function') return false;
  return true;
};

/**
 * Can a server that writes format `want` use saves stamped `have`? Saves from
 * before the format was tracked (no stamp) are format 1; an empty store can
 * take any format; older saves are fine when migrations cover every step.
 * @param {number|null} have @param {boolean} empty @param {number} want
 * @returns {string|null} why not, or null when all is well
 */
export function saveFormatProblem(have, empty, want, migrations = MIGRATIONS) {
  const h = have ?? (empty ? want : 1);
  if (h === want) return null;
  if (h > want) return `these saves are format ${h}, from a newer version of the game than this one (format ${want})`;
  if (canMigrate(h, want, migrations)) return null;
  return `these saves are format ${h} and this version needs format ${want}: run a full reset (LINUXSERV/reset-valley.sh, or "wicked reset" on Windows) or add a migration`;
}

/**
 * Check an open store before the server uses it, upgrade older saves through
 * MIGRATIONS (after copying them aside), and stamp the format on saves that
 * do not carry one yet.
 * @returns {string|null} why the server must not start, or null
 */
export function checkSaveFormat(store, want, migrations = MIGRATIONS) {
  const have = store.getMeta('saveFormat');
  const problem = saveFormatProblem(have, store.isEmpty(), want, migrations);
  if (problem) return problem;
  const h = have ?? (store.isEmpty() ? want : 1);
  if (h < want) {
    store.copyAside?.(`before-format-${want}`);
    for (let n = h + 1; n <= want; n++) {
      migrations[n](store);
      store.setMeta('saveFormat', n);
    }
  }
  if (store.getMeta('saveFormat') !== want) store.setMeta('saveFormat', want);
  return null;
}

/**
 * Open the saves in `dir`. Uses Node's built-in SQLite (valley.db); a folder
 * whose saves are JSON files (from a Node without SQLite) stays on them.
 * Never quietly starts an empty store beside saves it cannot open: that would
 * look like a wiped valley, and new progress would land in the wrong place.
 */
export async function openStore(dir) {
  fs.mkdirSync(dir, { recursive: true });
  const dbFile = path.join(dir, 'valley.db');
  const hasDb = fs.existsSync(dbFile);
  const hasJson = fs.existsSync(path.join(dir, 'houses.json')) || fs.existsSync(path.join(dir, 'meta.json'));
  if (hasJson && !hasDb) return new JsonStore(dir);
  let DatabaseSync = null;
  try { ({ DatabaseSync } = await import('node:sqlite')); } catch { /* a Node without SQLite */ }
  if (!DatabaseSync) {
    if (hasDb) throw new Error(`the saves are in ${dbFile}, but this Node (${process.version}) has no SQLite: install Node 22.13 or newer`);
    return new JsonStore(dir);
  }
  return new SqliteStore(new DatabaseSync(dbFile), dbFile);
}

class SqliteStore {
  constructor(db, file) {
    this.kind = 'sqlite';
    this.db = db;
    this.file = file;
    db.exec(`PRAGMA journal_mode = WAL;
      CREATE TABLE IF NOT EXISTS houses (id TEXT PRIMARY KEY, token TEXT UNIQUE NOT NULL, data TEXT NOT NULL, heir TEXT, updated INTEGER NOT NULL);
      CREATE TABLE IF NOT EXISTS memorial (n INTEGER PRIMARY KEY AUTOINCREMENT, season INTEGER, house_id TEXT, faction TEXT, data TEXT NOT NULL, at INTEGER NOT NULL);
      CREATE TABLE IF NOT EXISTS meta (k TEXT PRIMARY KEY, v TEXT NOT NULL);`);
    this.q = {
      byToken: db.prepare('SELECT data, heir FROM houses WHERE token = ?'),
      put: db.prepare('INSERT INTO houses (id, token, data, heir, updated) VALUES (?, ?, ?, ?, ?) ON CONFLICT(id) DO UPDATE SET data = excluded.data, heir = excluded.heir, updated = excluded.updated'),
      mem: db.prepare('INSERT INTO memorial (season, house_id, faction, data, at) VALUES (?, ?, ?, ?, ?)'),
      recent: db.prepare('SELECT data FROM memorial ORDER BY n DESC LIMIT ?'),
      getMeta: db.prepare('SELECT v FROM meta WHERE k = ?'),
      setMeta: db.prepare('INSERT INTO meta (k, v) VALUES (?, ?) ON CONFLICT(k) DO UPDATE SET v = excluded.v'),
    };
  }
  loadHouse(token) {
    const r = this.q.byToken.get(token);
    return r ? { house: JSON.parse(r.data), heir: r.heir ? JSON.parse(r.heir) : null } : null;
  }
  saveHouse(house, heir) {
    this.q.put.run(house.id, house.token, JSON.stringify(house), heir ? JSON.stringify(heir) : null, Date.now());
  }
  appendMemorial(rec) { this.q.mem.run(rec.season, rec.houseId, rec.faction, JSON.stringify(rec), Date.now()); }
  recentMemorial(n = 120) { return this.q.recent.all(n).map((r) => JSON.parse(r.data)).reverse(); }
  isEmpty() { return !this.db.prepare('SELECT 1 FROM houses LIMIT 1').get() && !this.db.prepare('SELECT 1 FROM meta LIMIT 1').get(); }
  getMeta(k) { const r = this.q.getMeta.get(k); return r ? JSON.parse(r.v) : null; }
  setMeta(k, v) { this.q.setMeta.run(k, JSON.stringify(v)); }
  /**
   * Everything fn saves goes to the disk together: one wait for the drive
   * instead of one for each House, and never half of a save. What was saved
   * before something in fn went wrong is kept.
   */
  batch(fn) {
    this.db.exec('BEGIN');
    try { fn(); } finally { this.db.exec('COMMIT'); }
  }
  /**
   * Rewrite every saved House in one go (for migrations): fn gets
   * {house, heir} and returns the new pair, or null to leave it.
   */
  eachHouse(fn) {
    const rows = this.db.prepare('SELECT id, data, heir FROM houses').all();
    const put = this.db.prepare('UPDATE houses SET data = ?, heir = ? WHERE id = ?');
    this.db.exec('BEGIN');
    try {
      for (const r of rows) {
        const out = fn({ house: JSON.parse(String(r.data)), heir: r.heir ? JSON.parse(String(r.heir)) : null });
        if (out) put.run(JSON.stringify(out.house), out.heir ? JSON.stringify(out.heir) : null, r.id);
      }
      this.db.exec('COMMIT');
    } catch (e) { this.db.exec('ROLLBACK'); throw e; }
  }
  /** A consistent copy of the saves beside them (valley-<tag>.db). */
  copyAside(tag) {
    const out = path.join(path.dirname(this.file), `valley-${tag}.db`);
    fs.rmSync(out, { force: true });
    this.db.exec(`VACUUM INTO '${out.replace(/'/g, "''")}'`);
    return out;
  }
  close() { try { this.db.close(); } catch { /* ignore */ } }
}

export class JsonStore {
  constructor(dir) {
    this.kind = 'json';
    this.dir = dir;
    this.file = path.join(dir, 'houses.json');
    this.memFile = path.join(dir, 'memorial.jsonl');
    this.metaFile = path.join(dir, 'meta.json');
    /** @type {Map<string, () => string>|null} files waiting for the end of a batch */
    this.held = null;
    this.houses = fs.existsSync(this.file) ? JSON.parse(fs.readFileSync(this.file, 'utf8')) : {};
    this.meta = fs.existsSync(this.metaFile) ? JSON.parse(fs.readFileSync(this.metaFile, 'utf8')) : {};
  }
  /** Hold the files back while fn saves, then write each once. */
  batch(fn) {
    const held = this.held = new Map();
    try { fn(); } finally { this.held = null; for (const [file, make] of held) this.write(file, make); }
  }
  /** @param {string} file @param {() => string} make its new text, asked for only when it is written */
  write(file, make) {
    if (this.held) { this.held.set(file, make); return; }
    const data = make();
    const tmp = file + '.tmp';
    fs.writeFileSync(tmp, data);
    fs.renameSync(tmp, file);
  }
  loadHouse(token) {
    const h = Object.values(this.houses).find((x) => x.house.token === token);
    return h ? structuredClone(h) : null;
  }
  saveHouse(house, heir) {
    this.houses[house.id] = { house, heir };
    this.write(this.file, () => JSON.stringify(this.houses));
  }
  appendMemorial(rec) { fs.appendFileSync(this.memFile, JSON.stringify(rec) + '\n'); }
  recentMemorial(n = 120) {
    if (!fs.existsSync(this.memFile)) return [];
    return fs.readFileSync(this.memFile, 'utf8').trim().split('\n').filter(Boolean).slice(-n).map((l) => JSON.parse(l));
  }
  isEmpty() { return !Object.keys(this.houses).length && !Object.keys(this.meta).length; }
  getMeta(k) { return this.meta[k] ?? null; }
  setMeta(k, v) { this.meta[k] = v; this.write(this.metaFile, () => JSON.stringify(this.meta)); }
  eachHouse(fn) {
    for (const [id, row] of Object.entries(this.houses)) {
      const out = fn(structuredClone(row));
      if (out) this.houses[id] = { house: out.house, heir: out.heir };
    }
    this.write(this.file, () => JSON.stringify(this.houses));
  }
  copyAside(tag) {
    const out = path.join(this.dir, `saves-${tag}`);
    fs.mkdirSync(out, { recursive: true });
    for (const f of [this.file, this.memFile, this.metaFile]) if (fs.existsSync(f)) fs.copyFileSync(f, path.join(out, path.basename(f)));
    return out;
  }
  close() {}
}
