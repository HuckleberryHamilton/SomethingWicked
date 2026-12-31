// @ts-check
// WebSocket transport to an authoritative shard server. Reconnects with
// backoff; the server keeps the heir "lingering" for a few seconds so a
// dropped phone connection is not a free kill or a free escape.
import { PROTOCOL } from '../../shared/protocol.js';
import { SnapDecoder, packMove, isMove } from '../../shared/wire.js';
import { SnapClock } from '../render/views.js';
import { store } from '../store.js';

/** Snapshots come ten a second. This many seconds without one and the line is dead, whatever the socket says. */
const SILENT_FOR = 6;

export class SocketTransport {
  /**
   * @param {string} url @param {{name:string, given:string, faction:string, look?:number}|null} founding
   * @param {string} player the name signed in with @param {number} slot character slot
   * @param {boolean} [fresh] start a new House in this slot @param {string} [pass] a password just typed
   */
  constructor(url, founding, player, slot, fresh = false, pass = '') {
    this.mode = 'server';
    this.url = url;
    this.founding = founding;
    this.player = player;
    this.slot = slot;
    this.fresh = fresh;
    /** a password typed for the next hello; forgotten once the server answers */
    this.pass = pass;
    this.create = false;
    /** @type {(m:any)=>void} */
    this.cb = () => {};
    this.ws = null;
    this.tries = 0;
    /** quick retries left after the server said it is restarting */
    this.restarting = 0;
    this.queue = [];
    this.snapInterval = 100;
    this.snapAge = 0;
    /** when the latest snapshot is due on screen */
    this.snapDue = 0;
    this.clock = new SnapClock();
    this.status = 'connecting';
    /** seconds since the last snapshot, counted only once they have started */
    this.quiet = -1;
    /** @type {any} */ this.retry = 0;
    this.timer = setInterval(() => this.watch(), 1000);
    this.connect();
  }

  /**
   * A phone that changes from wifi to mobile can keep a socket that looks open
   * and never speaks again. Counted in our own ticks, so a phone waking from
   * sleep gives the line time to catch up before it is judged.
   */
  watch() {
    if (this.quiet < 0 || ++this.quiet < SILENT_FOR) return;
    this.quiet = -1;
    const ws = this.ws;
    if (!ws) return;
    // close() on a dead line waits for an answer that never comes: let go now
    const gone = ws.onclose;
    ws.onclose = ws.onmessage = ws.onerror = ws.onopen = null;
    try { ws.close(); } catch { /* ignore */ }
    gone?.call(ws, /** @type {any} */ ({ code: 1006 }));
  }

  hello() {
    const auth = this.pass ? { pass: this.pass, create: this.create } : { key: store.get('key') };
    return JSON.stringify({ t: 'hello', v: PROTOCOL, player: this.player, slot: this.slot, ...auth, token: store.get('token'), found: this.founding, fresh: this.fresh });
  }

  /** Answer the server's ask for a password. `create` gives a name its first one. */
  signIn(pass, create = false) {
    this.pass = pass;
    this.create = create;
    if (this.ws && this.ws.readyState === 1) this.ws.send(this.hello());
  }

  /** Sign this device out on the server too, then forget its key. */
  signOut() {
    const key = store.get('key');
    if (key && this.ws && this.ws.readyState === 1) this.ws.send(JSON.stringify({ t: 'signout', key }));
    store.del('key');
  }

  /** The server knows no House for this name: send the one just founded. */
  found(founding) {
    this.founding = founding;
    if (this.ws && this.ws.readyState === 1) this.ws.send(this.hello());
  }

  connect() {
    const ws = new WebSocket(this.url);
    ws.binaryType = 'arraybuffer';
    this.ws = ws;
    this.quiet = -1;
    this.clock.reset();
    // what the server has told this connection so far; a new one starts blank
    const dec = new SnapDecoder();
    ws.onopen = () => {
      this.tries = 0;
      this.restarting = 0;
      this.status = 'online';
      ws.send(this.hello());
      for (const m of this.queue.splice(0)) ws.send(m);
    };
    ws.onmessage = (e) => {
      let msg;
      if (typeof e.data === 'string') { try { msg = JSON.parse(e.data); } catch { return; } }
      else {
        // each packed message builds on the ones before it, so after one that
        // makes no sense only a fresh connection can be trusted
        try { msg = dec.open(e.data); } catch (err) { console.warn('bad message, reconnecting', err); ws.onmessage = null; ws.close(); return; }
        if (msg.t === 'snap') {
          this.quiet = 0;
          const at = msg.time * 1000, gap = at - this.clock.last;
          this.snapDue = this.clock.due(at, performance.now());
          this.snapInterval = gap > 0 && gap < 1000 ? gap : 100;
        }
      }
      if (msg.t === 'auth') {
        // signed in with a password: this device stays signed in with the key
        store.set('key', msg.key);
        this.pass = '';
        this.create = false;
      } else if (msg.t === 'err' && msg.auth) {
        this.pass = '';
        this.create = false;
      } else if (msg.t === 'welcome') {
        this.fresh = false;
        store.del('fresh');
        // the name has claimed this device's old House token (if any), so it is spent
        store.del('token');
      }
      this.cb(msg);
    };
    ws.onclose = (e) => {
      this.quiet = -1;
      // signed in elsewhere: reconnecting would just throw the other one off
      if (e.code === 4002) { this.status = 'replaced'; this.cb({ t: 'net', status: 'replaced' }); return; }
      // the server runs a newer game than this page: only a reload can fix that
      if (e.code === 4001) { this.status = 'outdated'; this.cb({ t: 'net', status: 'outdated' }); return; }
      // 1012 = the server is restarting (an update): it is back in a second or
      // two, so retry at a steady pace instead of backing off
      const restart = e.code === 1012 || this.restarting > 0;
      if (e.code === 1012) this.restarting = 20;
      this.status = 'reconnecting';
      this.cb({ t: 'net', status: restart ? 'restarting' : 'reconnecting' });
      let wait;
      if (restart) { this.restarting--; wait = 1000; }
      else wait = Math.min(8000, 400 * 2 ** this.tries++);
      this.retry = setTimeout(() => this.connect(), wait);
    };
    ws.onerror = () => { try { ws.close(); } catch { /* ignore */ } };
  }

  onMessage(cb) { this.cb = cb; }

  send(msg) {
    if (isMove(msg)) {
      // the message sent most, so the smallest; a stick from before the line dropped is no use after it
      if (this.ws && this.ws.readyState === 1) this.ws.send(packMove(msg.mx, msg.mz));
      return;
    }
    const s = JSON.stringify(msg);
    if (this.ws && this.ws.readyState === 1) this.ws.send(s);
    else if (msg.t !== 'in') this.queue.push(s);
  }

  /** Hang up for good. */
  stop() {
    clearInterval(this.timer);
    clearTimeout(this.retry);
    if (this.ws) { this.ws.onclose = null; this.ws.close(); }
  }

  update() {}
  save() {}
}
