// Copy the saves to a dated, compressed file and keep the newest 14.
// Safe while the game runs: SQLite's VACUUM INTO makes a consistent copy.
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { layout, loadEnvFile } from './common.mjs';

process.removeAllListeners('warning');   // node:sqlite prints an "experimental" notice; keep the log clean
const { DatabaseSync } = await import('node:sqlite');

const L = layout();
const conf = { ...process.env, ...loadEnvFile(L.conf) };
const data = path.resolve(conf.DATA_DIR || L.data);
const keep = Number(process.env.KEEP || 14);
const dir = process.env.BACKUP_DIR || L.backups;
fs.mkdirSync(dir, { recursive: true });

const db = path.join(data, 'valley.db');
if (!fs.existsSync(db)) { console.log('nothing to back up yet in ' + data); process.exit(0); }

const d = new Date();
const p2 = (n) => String(n).padStart(2, '0');
const stamp = `${d.getFullYear()}${p2(d.getMonth() + 1)}${p2(d.getDate())}-${p2(d.getHours())}${p2(d.getMinutes())}${p2(d.getSeconds())}`;
const tmp = path.join(dir, `valley-${stamp}.db`);
const conn = new DatabaseSync(db);
conn.exec(`VACUUM INTO '${tmp.replace(/'/g, '')}'`);
conn.close();
fs.writeFileSync(tmp + '.gz', zlib.gzipSync(fs.readFileSync(tmp)));
fs.rmSync(tmp);
console.log('backup written: ' + tmp + '.gz');

const files = fs.readdirSync(dir).map((f) => ({ f, t: fs.statSync(path.join(dir, f)).mtimeMs })).sort((a, b) => b.t - a.t);
for (const old of files.slice(keep)) fs.rmSync(path.join(dir, old.f), { force: true });
