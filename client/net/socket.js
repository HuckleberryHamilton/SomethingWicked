// @ts-check
// WebSocket transport to an authoritative shard server. Reconnects with
// backoff; the server keeps the heir "lingering" for a few seconds so a
// dropped phone connection is not a free kill or a free escape.
import { PROTOCOL } from '../../shared/protocol.js';
import { store } from '../store.js';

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
    this.status = 'connecting';
    this.connect();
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
    this.ws = ws;
    ws.onopen = () => {
      this.tries = 0;
      this.restarting = 0;
      this.status = 'online';
      ws.send(this.hello());
      for (const m of this.queue.splice(0)) ws.send(m);
    };
    ws.onmessage = (e) => {
      let msg;
      try { msg = JSON.parse(e.data); } catch { return; }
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
      setTimeout(() => this.connect(), wait);
    };
    ws.onerror = () => { try { ws.close(); } catch { /* ignore */ } };
  }

  onMessage(cb) { this.cb = cb; }

  send(msg) {
    const s = JSON.stringify(msg);
    if (this.ws && this.ws.readyState === 1) this.ws.send(s);
    else if (msg.t !== 'in') this.queue.push(s);
  }

  update() {}
  save() {}
}
