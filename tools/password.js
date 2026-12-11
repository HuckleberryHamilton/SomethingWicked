// @ts-check
// Server keeper's tool for player passwords. There is no email reset, so a
// player who forgets theirs asks the keeper, who gives the name a temporary
// password and passes it on; the player signs in with it and changes it in
// Menu > Login. Their House is kept; every device they had is signed out.
//
//   DATA_DIR=/var/lib/somethingwicked/data node tools/password.js reset Huck
//   DATA_DIR=... node tools/password.js status Huck
//
// With SQLite (Node 22.13+) this works while the server runs. With the JSON
// fallback store, stop the server first or it will write the old password back.
import path from 'node:path';
import { randomInt } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { openStore } from '../server/store.js';
import { Accounts } from '../server/auth.js';
import { playerKey } from '../shared/player.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

/** Ten letters and digits with no look-alikes (0/O, 1/l/I). */
export function tempPassword() {
  const abc = 'abcdefghjkmnpqrstuvwxyz23456789';
  return Array.from({ length: 10 }, () => abc[randomInt(abc.length)]).join('');
}

/** @param {string[]} argv @param {string} dataDir @returns {Promise<{code:number, out:string}>} */
export async function run(argv, dataDir) {
  const [cmd, ...rest] = argv;
  const name = playerKey(rest.join(' '));
  if (!['reset', 'status'].includes(cmd) || !name) {
    return { code: 2, out: 'Usage: node tools/password.js reset|status <player name>\n(set DATA_DIR as the server has it)' };
  }
  const store = await openStore(dataDir);
  try {
    const acc = new Accounts(store);
    const rec = acc.get(name);
    if (cmd === 'status') {
      if (rec) return { code: 0, out: `${name}: has a password, ${rec.keys.length} signed-in device(s).` };
      return { code: 0, out: `${name}: no password${acc.hasHouse(name) ? ' (has a House waiting to be claimed)' : ''}.` };
    }
    if (!rec) return { code: 1, out: `${name} has no password yet: they set one on their next sign-in.` };
    const temp = tempPassword();
    await acc.setPassword(name, temp, false);
    const warn = store.kind === 'json' ? '\nJSON store: if the server was running, stop it, run this again, then start it.' : '';
    return { code: 0, out: `Temporary password for ${name}: ${temp}\nPass it on privately. All their devices are signed out; they should change it in Menu > Login.${warn}` };
  } finally { store.close(); }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const { code, out } = await run(process.argv.slice(2), path.resolve(ROOT, process.env.DATA_DIR || 'data'));
  process.stdout.write(out + '\n');
  process.exitCode = code;
}
