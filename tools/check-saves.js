// @ts-check
// Can this checkout's server use the saves in DATA_DIR? Read-only: it never
// writes to the saves, so the updater can ask while the live game runs.
//   DATA_DIR=/var/lib/somethingwicked/data node tools/check-saves.js
// Exit 0: fine (or no saves yet). Exit 3: this version needs a full reset.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { saveFormatProblem } from '../server/store.js';
import { SAVE_FORMAT } from '../shared/constants.js';

/** @returns {Promise<{have:number|null, empty:boolean}>} */
export async function readSaveFormat(dir) {
  const db = path.join(dir, 'valley.db');
  if (fs.existsSync(db)) {
    const { DatabaseSync } = await import('node:sqlite');
    const d = new DatabaseSync(db, { readOnly: true });
    try {
      const has = (t) => !!d.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?").get(t);
      const row = has('meta') ? d.prepare("SELECT v FROM meta WHERE k = 'saveFormat'").get() : null;
      const anyHouse = has('houses') && !!d.prepare('SELECT 1 FROM houses LIMIT 1').get();
      const anyMeta = has('meta') && !!d.prepare('SELECT 1 FROM meta LIMIT 1').get();
      return { have: row ? JSON.parse(String(row.v)) : null, empty: !anyHouse && !anyMeta };
    } finally { d.close(); }
  }
  const read = (f) => { try { return JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8')); } catch { return {}; } };
  const houses = read('houses.json'), meta = read('meta.json');
  return { have: meta.saveFormat ?? null, empty: !Object.keys(houses).length && !Object.keys(meta).length };
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const dir = path.resolve(process.env.DATA_DIR || 'data');
  const { have, empty } = await readSaveFormat(dir);
  const problem = saveFormatProblem(have, empty, SAVE_FORMAT);
  if (problem) { console.log('check-saves: ' + problem); process.exit(3); }
  console.log(`check-saves: ok (saves format ${have ?? (empty ? 'none yet' : 1)}, this version ${SAVE_FORMAT})`);
}
