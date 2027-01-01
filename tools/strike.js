// @ts-check
// Server keeper's tool for strikes (server/strikes.js says what each one does).
// Works while the server runs: a mute holds from the next line, a season ban
// within ten seconds.
//   DATA_DIR=/var/lib/somethingwicked/data node tools/strike.js status [name]
//   DATA_DIR=... node tools/strike.js give <name> --by <who> --why "<what they did>" [--season-ok]
//   DATA_DIR=... node tools/strike.js undo <name>
// A third strike takes a player out of the valley, so it needs --season-ok.
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { openStore } from '../server/store.js';
import { Accounts } from '../server/auth.js';
import { Strikes, MUTES } from '../server/strikes.js';
import { playerKey } from '../shared/player.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const USAGE = 'Usage: node tools/strike.js status [name] | give <name> --by <who> --why "<reason>" [--season-ok] | undo <name>\n(set DATA_DIR as the server has it)';
const when = (ms) => new Date(ms).toLocaleString();
const line = (s, i) => `  ${i + 1}. ${when(s.at)} ${s.kind === 'mute' ? 'shadow mute' : 'off the valley'} until ${when(s.until)}, by ${s.by}: ${s.why}`;

/** @param {string[]} argv @param {string} dataDir @returns {Promise<{code:number, out:string}>} */
export async function run(argv, dataDir) {
  let a;
  try { a = parseArgs({ args: argv, allowPositionals: true, options: { by: { type: 'string' }, why: { type: 'string' }, 'season-ok': { type: 'boolean' } } }); } catch (e) { return { code: 2, out: `${/** @type {any} */ (e).message}\n${USAGE}` }; }
  const [cmd, ...rest] = a.positionals, name = playerKey(rest.join(' '));
  if (!['status', 'give', 'undo'].includes(cmd) || (cmd !== 'status' && !name)) return { code: 2, out: USAGE };
  const store = await openStore(dataDir);
  try {
    const st = new Strikes(store);
    if (cmd === 'status' && !name) {
      const l = Object.keys(st.all()).map((k) => k.slice(2)).filter((p) => st.of(p).length);
      return { code: 0, out: l.length ? l.map((p) => `${p}:\n${st.of(p).map(line).join('\n')}`).join('\n') : 'Nobody has a strike.' };
    }
    if (!new Accounts(store).get(name)) return { code: 1, out: `There is no player ${name}. Use the sign-in name, without a slot number.` };
    if (cmd === 'status') return { code: 0, out: st.of(name).length ? `${name}:\n${st.of(name).map(line).join('\n')}` : `${name} has no strikes.` };
    if (cmd === 'undo') { const s = st.undo(name); return s ? { code: 0, out: `Taken back from ${name}:\n${line(s, st.of(name).length)}` } : { code: 1, out: `${name} has no strikes.` }; }
    if (!a.values.by || !a.values.why) return { code: 2, out: 'A strike needs --by and --why.' };
    if (st.of(name).length >= MUTES.length && !a.values['season-ok']) return { code: 1, out: `This would be strike ${st.of(name).length + 1} for ${name}: off the valley for a season. Nothing done. Add --season-ok once the owner has agreed.` };
    const s = st.give(name, a.values.why, a.values.by);
    return { code: 0, out: `Strike ${s.n} for ${name}:\n${line(s, s.n - 1)}` };
  } finally { store.close(); }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const { code, out } = await run(process.argv.slice(2), path.resolve(ROOT, process.env.DATA_DIR || 'data'));
  process.stdout.write(out + '\n');
  process.exitCode = code;
}
