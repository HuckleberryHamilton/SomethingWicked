// @ts-check
// Persistence. Uses Node's built-in SQLite when available (zero deps), and
// falls back to atomic JSON files otherwise. Houses are small documents;
// the memorial is append-only, as epitaphs should be.
import fs from 'node:fs';
import path from 'node:path';

/**
 * Can a server that writes format `want` use saves stamped `have`? Saves from
 * before the format was tracked (no stamp) are format 1; an empty store can
 * take any format.
 * @param {number|null} have @param {boolean} empty @param {number} want
 * @returns {string|null} why not, or null when all is well
 */
export function saveFormatProblem(have, empty, want) {
  const h = have ?? (empty ? want : 1);
  if (h === want) return null;
  if (h > want) return `these saves are format ${h}, from a newer version of the game than this one (format ${want})`;
  return `these saves are format ${h} and this version needs format ${want}: run a full reset (LINUXSERV/reset-valley.sh, or "wicked reset" on Windows) or add a migration`;
}

/**
 * Check an open store before the server uses it, and stamp the format on
 * saves that do not carry one yet.
 * @returns {string|null} why the server must not start, or null
 */
export function checkSaveFormat(store, want) {
  const have = store.getMeta('saveFormat');
  const problem = saveFormatProblem(have, store.isEmpty(), want);
  if (!problem && have !== want) store.setMeta('saveFormat', want);
  return problem;
}

export async function openStore(dir) {
  fs.mkdirSync(dir, { recursive: true });
  try {
    const { DatabaseSync } = await import('node:sqlite');
    return new SqliteStore(new DatabaseSync(path.join(dir, 'valley.db')));
  } catch {
    return new JsonStore(dir);
  }
}

class SqliteStore {
  constructor(db) {
    this.kind = 'sqlite';
    this.db = db;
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
  close() { try { this.db.close(); } catch { /* ignore */ } }
}

class JsonStore {
  constructor(dir) {
    this.kind = 'json';
    this.dir = dir;
    this.file = path.join(dir, 'houses.json');
    this.memFile = path.join(dir, 'memorial.jsonl');
    this.metaFile = path.join(dir, 'meta.json');
    this.houses = fs.existsSync(this.file) ? JSON.parse(fs.readFileSync(this.file, 'utf8')) : {};
    this.meta = fs.existsSync(this.metaFile) ? JSON.parse(fs.readFileSync(this.metaFile, 'utf8')) : {};
  }
  write(file, data) {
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
    this.write(this.file, JSON.stringify(this.houses));
  }
  appendMemorial(rec) { fs.appendFileSync(this.memFile, JSON.stringify(rec) + '\n'); }
  recentMemorial(n = 120) {
    if (!fs.existsSync(this.memFile)) return [];
    return fs.readFileSync(this.memFile, 'utf8').trim().split('\n').filter(Boolean).slice(-n).map((l) => JSON.parse(l));
  }
  isEmpty() { return !Object.keys(this.houses).length && !Object.keys(this.meta).length; }
  getMeta(k) { return this.meta[k] ?? null; }
  setMeta(k, v) { this.meta[k] = v; this.write(this.metaFile, JSON.stringify(this.meta)); }
  close() {}
}
