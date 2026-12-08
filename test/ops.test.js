// Windows kit helpers (plain Node, so they are testable anywhere).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, writeFileSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { gunzipSync } from 'node:zlib';
import { loadEnvFile } from '../WINDOWSSERV/ops/common.mjs';

test('wicked.env parses KEY=value lines and ignores comments', () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'wh-env-'));
  const f = path.join(dir, 'wicked.env');
  writeFileSync(f, '# note\r\nPORT=8080\r\n\r\nALLOWED_ORIGINS=https://a.example,https://b.example\r\nDATA_DIR=C:\\SomethingWicked\\data\r\nEMPTY=\r\n');
  const e = loadEnvFile(f);
  assert.equal(e.PORT, '8080');
  assert.equal(e.ALLOWED_ORIGINS, 'https://a.example,https://b.example');
  assert.equal(e.DATA_DIR, 'C:\\SomethingWicked\\data');
  assert.equal(e.EMPTY, '');
  assert.equal(Object.keys(e).length, 4);
  rmSync(dir, { recursive: true, force: true });
});

test('backup.mjs makes a restorable compressed copy and keeps only the newest', async (t) => {
  const sqlite = await import('node:sqlite').catch(() => null);
  if (!sqlite) return t.skip('needs node:sqlite (Node 22.13+)');
  const { DatabaseSync } = sqlite;
  const home = mkdtempSync(path.join(tmpdir(), 'wh-bk-'));
  t.after(() => rmSync(home, { recursive: true, force: true }));
  mkdirSync(path.join(home, 'data'));
  const db = new DatabaseSync(path.join(home, 'data', 'valley.db'));
  db.exec("CREATE TABLE t (v TEXT); INSERT INTO t VALUES ('hello');");
  db.close();
  const run = () => spawnSync(process.execPath, ['WINDOWSSERV/ops/backup.mjs'], { env: { ...process.env, WICKED_HOME: home, KEEP: '2' }, encoding: 'utf8' });
  for (let i = 0; i < 3; i++) { const r = run(); assert.equal(r.status, 0, r.stderr); await new Promise((res) => setTimeout(res, 1100)); }
  const files = readdirSync(path.join(home, 'backups')).sort();
  assert.equal(files.length, 2, 'only the newest 2 are kept');
  const out = path.join(home, 'restored.db');
  writeFileSync(out, gunzipSync(readFileSync(path.join(home, 'backups', files[1]))));
  const back = new DatabaseSync(out);
  assert.equal(back.prepare('SELECT v FROM t').get().v, 'hello');
  back.close();
});
